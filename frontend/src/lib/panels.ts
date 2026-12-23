import { projectRows } from "./data"
import { currentUserId } from "./auth"
import { addToOutbox, dateTimeForDb, getDirectories, getProjectObject, newId } from "./data"
import { db, type OutboxRequest } from "./db"
import { NotFoundError } from "./format"
import { devicesInRow, num, template } from "./panelCalc"
import { requestSync } from "./sync"
import type { AutoResult } from "./panelAuto"
import type { CableLine, DeviceKind, Panel, PanelDevice, PanelLoad, PanelSnapshot, PriceItem } from "../types"

// Данные щитов. Как и всё остальное, пишутся на устройство и уходят на сервер очередью.

export async function getPanels() {
  const [panels, devices, directories, object] = await Promise.all([
    projectRows(db.panels.toArray()),
    db.panel_devices.toArray(),
    getDirectories(),
    getProjectObject(),
  ])
  return {
    panels: panels.sort((a, b) => a.name.localeCompare(b.name, "ru", { numeric: true })),
    devices,
    directories,
    object,
  }
}

export async function getPanelData(id: string) {
  const [panel, devices, loads, snapshots, prices, cableLines, directories, object] = await Promise.all([
    db.panels.get(id),
    db.panel_devices.where("panel").equals(id).toArray(),
    db.panel_loads.where("panel").equals(id).toArray(),
    db.panel_snapshots.where("panel").equals(id).toArray(),
    db.price_list.toArray(),
    projectRows(db.cable_lines.toArray()),
    getDirectories(),
    getProjectObject(),
  ])
  if (!panel) throw new NotFoundError()
  return {
    panel,
    devices,
    loads: loads.sort((a, b) => num(a.sort) - num(b.sort)),
    snapshots: snapshots.sort((a, b) => b.created.localeCompare(a.created)),
    prices: prices.sort((a, b) => num(a.sort) - num(b.sort)),
    cableLines: cableLines.sort((a, b) => a.sort - b.sort),
    directories,
    object,
  }
}

export type PanelFields = Pick<
  Panel,
  | "name"
  | "floor"
  | "room"
  | "phases"
  | "rail_rows"
  | "rail_modules"
  | "demand_factor"
  | "comment"
  | "voltage"
  | "input_rating"
  | "options"
>

export async function createPanel(objectId: string, fields: PanelFields): Promise<Panel> {
  const now = dateTimeForDb(new Date())
  const body = { ...fields, object: objectId, created_by: currentUserId() }
  const panel: Panel = { ...body, id: newId(), created: now, updated: now }
  await db.transaction("rw", db.panels, db.outbox, async () => {
    await db.panels.add(panel)
    await addToOutbox({
      label: `Новый щит: ${panel.name}`,
      requests: [{ method: "create", collection: "panels", id: panel.id, body }],
    })
  })
  void requestSync()
  return panel
}

export async function updatePanel(panel: Panel, fields: Partial<PanelFields>): Promise<void> {
  const body = changedFields(panel, fields)
  if (Object.keys(body).length === 0) return
  const now = dateTimeForDb(new Date())
  await db.transaction("rw", db.panels, db.outbox, async () => {
    await db.panels.update(panel.id, { ...body, updated: now })
    await addToOutbox({
      label: `Щит ${fields.name ?? panel.name}: настройки`,
      requests: [{ method: "update", collection: "panels", id: panel.id, body }],
    })
  })
  void requestSync()
}

// --- Аппараты ---

export type DeviceFields = Omit<PanelDevice, "id" | "created" | "updated" | "panel">

// Новый аппарат из библиотеки встаёт в конец ряда и питается от вводного, если он есть.
// under: «Добавить автомат под это УЗО» — новый встаёт сразу за последним аппаратом группы.
export async function addDevice(
  panel: Panel,
  devices: PanelDevice[],
  kind: DeviceKind,
  row: number,
  under?: PanelDevice,
): Promise<PanelDevice> {
  const t = template(kind)
  const inRow = devicesInRow(devices, row)
  // Первый аппарат щита обычно и есть ввод. Остальные по умолчанию питаются от первого
  // аппарата верхнего ряда: так дерево сразу похоже на правду, а поправить его легко.
  const first = devicesInRow(devices, 0)[0]
  const fields: DeviceFields = {
    parent: under ? under.id : kind === "blank" ? "" : (first?.id ?? ""),
    kind,
    label: "",
    name: "",
    model: "",
    poles: kind === "breaker" && num(panel.phases) === 3 && devices.length === 0 ? 3 : t.poles,
    width: kind === "breaker" && num(panel.phases) === 3 && devices.length === 0 ? 3 : t.width,
    rating: t.rating ?? 0,
    curve: t.curve ?? "",
    leak_ma: t.leak_ma ?? 0,
    power_kw: 0,
    load_phases: 1,
    load_kind: t.load_kind ?? "",
    phase: "",
    length_m: 0,
    cable_line: "",
    rail_row: row,
    sort: inRow.length > 0 ? num(inRow[inRow.length - 1].sort) + 1 : 0,
    assembled_at: "",
    assembled_by: "",
  }
  // Нумерация: следующий свободный номер с той же буквой.
  if (t.prefix) {
    const taken = new Set(devices.map((device) => device.label))
    let n = 1
    while (taken.has(`${t.prefix}${n}`)) n++
    fields.label = `${t.prefix}${n}`
  }
  if (devices.length === 0) fields.name = "Ввод"
  // Под УЗО: на ту же фазу и сразу за его группой в том же ряду (если там есть место —
  // иначе в конец ряда, а проверка покажет переполнение).
  const shifts: { device: PanelDevice; sort: number }[] = []
  if (under) {
    fields.phase = under.phase
    fields.rail_row = num(under.rail_row)
    const sameRow = devicesInRow(devices, fields.rail_row)
    const group = sameRow.filter((item) => item.id === under.id || item.parent === under.id)
    const after = num(group[group.length - 1]?.sort ?? under.sort)
    fields.sort = after + 0.5
    // Пересчитываем порядок, чтобы между аппаратами не копились дроби.
    const ordered = [...sameRow, { id: "__new__", sort: fields.sort } as PanelDevice].sort(
      (a, b) => num(a.sort) - num(b.sort),
    )
    ordered.forEach((item, index) => {
      if (item.id === "__new__") fields.sort = index
      else if (num(item.sort) !== index) shifts.push({ device: item, sort: index })
    })
  }

  const now = dateTimeForDb(new Date())
  const body = { ...fields, panel: panel.id }
  const device: PanelDevice = { ...body, id: newId(), created: now, updated: now }
  await db.transaction("rw", db.panel_devices, db.outbox, async () => {
    await db.panel_devices.add(device)
    for (const shift of shifts) await db.panel_devices.update(shift.device.id, { sort: shift.sort, updated: now })
    await addToOutbox({
      label: `Щит ${panel.name}: добавлен ${t.title.toLowerCase()} ${fields.label}`.trim(),
      requests: [
        ...shifts.map((shift) => ({
          method: "update" as const,
          collection: "panel_devices",
          id: shift.device.id,
          body: { sort: shift.sort },
        })),
        { method: "create", collection: "panel_devices", id: device.id, body },
      ],
    })
  })
  void requestSync()
  return device
}

// Правка нескольких аппаратов одним действием (подбор, фазы, нумерация, перестановка).
export async function updateDevices(
  panel: Panel,
  label: string,
  changes: { device: PanelDevice; fields: Partial<DeviceFields> }[],
  extra: OutboxRequest[] = [],
): Promise<void> {
  const requests: OutboxRequest[] = [...extra]
  const updates: { id: string; body: Record<string, unknown> }[] = []
  for (const { device, fields } of changes) {
    const body = changedFields(device, fields)
    if (Object.keys(body).length === 0) continue
    updates.push({ id: device.id, body })
    requests.push({ method: "update", collection: "panel_devices", id: device.id, body })
  }
  if (requests.length === 0) return
  const now = dateTimeForDb(new Date())
  await db.transaction("rw", db.panel_devices, db.outbox, async () => {
    for (const { id, body } of updates) await db.panel_devices.update(id, { ...body, updated: now })
    await addToOutbox({ label: `Щит ${panel.name}: ${label}`, requests })
  })
  void requestSync()
}

export function updateDevice(panel: Panel, device: PanelDevice, fields: Partial<DeviceFields>): Promise<void> {
  return updateDevices(panel, `${device.label || template(device.kind).title}`, [{ device, fields }])
}

// Удаление: аппараты, которые питались от удалённого, переходят к его «родителю».
export async function deleteDevice(panel: Panel, device: PanelDevice, devices: PanelDevice[]): Promise<void> {
  const children = devices.filter((other) => other.parent === device.id)
  const now = dateTimeForDb(new Date())
  // Потребители удалённого автомата остаются в списке, но становятся неподключёнными.
  const attached = await db.panel_loads
    .where("panel")
    .equals(panel.id)
    .filter((load) => load.device === device.id)
    .toArray()
  await db.transaction("rw", db.panel_devices, db.panel_loads, db.outbox, async () => {
    for (const child of children) await db.panel_devices.update(child.id, { parent: device.parent, updated: now })
    for (const load of attached) await db.panel_loads.update(load.id, { device: "", updated: now })
    await db.panel_devices.delete(device.id)
    await addToOutbox({
      label: `Щит ${panel.name}: удалён ${device.label || template(device.kind).title}`,
      requests: [
        ...children.map((child) => ({
          method: "update" as const,
          collection: "panel_devices",
          id: child.id,
          body: { parent: device.parent },
        })),
        ...attached.map((load) => ({
          method: "update" as const,
          collection: "panel_loads",
          id: load.id,
          body: { device: "" },
        })),
        { method: "delete", collection: "panel_devices", id: device.id, body: {} },
      ],
    })
  })
  void requestSync()
}

// Перестановка: влево и вправо внутри ряда, вверх и вниз в конец соседнего ряда.
// Порядок в затронутых рядах пересчитывается подряд: 0, 1, 2…
export async function moveDevice(
  panel: Panel,
  device: PanelDevice,
  devices: PanelDevice[],
  direction: "left" | "right" | "up" | "down",
): Promise<void> {
  const row = num(device.rail_row)
  const changes: { device: PanelDevice; fields: Partial<DeviceFields> }[] = []
  if (direction === "left" || direction === "right") {
    const inRow = devicesInRow(devices, row)
    const index = inRow.findIndex((item) => item.id === device.id)
    const target = direction === "left" ? index - 1 : index + 1
    if (target < 0 || target >= inRow.length) return
    ;[inRow[index], inRow[target]] = [inRow[target], inRow[index]]
    inRow.forEach((item, i) => changes.push({ device: item, fields: { sort: i } }))
  } else {
    const targetRow = direction === "up" ? row - 1 : row + 1
    if (targetRow < 0 || targetRow >= num(panel.rail_rows)) return
    const rest = devicesInRow(devices, row).filter((item) => item.id !== device.id)
    rest.forEach((item, i) => changes.push({ device: item, fields: { sort: i } }))
    const target = devicesInRow(devices, targetRow)
    changes.push({ device, fields: { rail_row: targetRow, sort: target.length } })
  }
  await updateDevices(panel, `перестановка ${device.label || template(device.kind).title}`, changes)
}

// Перетаскивание: аппарат встаёт в ряд row на место index (среди остальных аппаратов ряда).
export async function moveDeviceTo(
  panel: Panel,
  device: PanelDevice,
  devices: PanelDevice[],
  row: number,
  index: number,
): Promise<void> {
  const fromRow = num(device.rail_row)
  const target = devicesInRow(devices, row).filter((item) => item.id !== device.id)
  target.splice(Math.max(0, Math.min(index, target.length)), 0, device)
  const changes: { device: PanelDevice; fields: Partial<DeviceFields> }[] = target.map((item, i) => ({
    device: item,
    fields: item.id === device.id ? { rail_row: row, sort: i } : { sort: i },
  }))
  if (fromRow !== row) {
    devicesInRow(devices, fromRow)
      .filter((item) => item.id !== device.id)
      .forEach((item, i) => changes.push({ device: item, fields: { sort: i } }))
  }
  await updateDevices(panel, `перестановка ${device.label || template(device.kind).title}`, changes)
}

export async function setAssembled(panel: Panel, device: PanelDevice, done: boolean): Promise<void> {
  const fields = done
    ? { assembled_at: dateTimeForDb(new Date()), assembled_by: currentUserId() }
    : { assembled_at: "", assembled_by: "" }
  await updateDevices(panel, `${device.label}: ${done ? "собрано и подключено" : "снята отметка о сборке"}`, [
    { device, fields },
  ])
}

// --- Кабель от аппарата ---

export type NewCableFields = Pick<
  CableLine,
  "marking" | "to_point" | "floor" | "room" | "cable_brand" | "cores" | "design_length"
>

// Новая линия кабельного журнала и привязка её к аппарату одним действием.
export async function createDeviceCable(panel: Panel, device: PanelDevice, fields: NewCableFields): Promise<void> {
  const lines = await projectRows(db.cable_lines.toArray())
  if (lines.some((line) => line.marking.trim().toLowerCase() === fields.marking.trim().toLowerCase())) {
    throw new Error(`Линия с маркировкой «${fields.marking}» уже есть в кабельном журнале.`)
  }
  const now = dateTimeForDb(new Date())
  const body = {
    ...fields,
    object: panel.object,
    system: "electric",
    from_point: panel.name,
    sort: Math.max(0, ...lines.map((line) => num(line.sort))) + 1,
  }
  const id = newId()
  const line: CableLine = {
    ...body,
    system: "electric",
    id,
    laid_brand: "",
    laid_at: "",
    laid_by: "",
    box_at: "",
    box_by: "",
    marked_at: "",
    marked_by: "",
    terminated_at: "",
    terminated_by: "",
    tested_at: "",
    tested_by: "",
    created: now,
    updated: now,
  }
  await db.transaction("rw", db.cable_lines, db.panel_devices, db.outbox, async () => {
    await db.cable_lines.add(line)
    await db.panel_devices.update(device.id, { cable_line: id, updated: now })
    await addToOutbox({
      label: `Щит ${panel.name}: кабель ${fields.marking} от ${device.label}`,
      requests: [
        { method: "create", collection: "cable_lines", id, body },
        { method: "update", collection: "panel_devices", id: device.id, body: { cable_line: id } },
      ],
    })
  })
  void requestSync()
}

// --- Вспомогательное ---

// Только поля, которые правда поменялись: меньше конфликтов при правке с двух устройств.
function changedFields<T extends object>(record: T, fields: Partial<T>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(fields).filter(([key, value]) => {
      const before = (record as Record<string, unknown>)[key]
      // Объекты (настройки щита) сравниваем по содержимому.
      if (typeof value === "object" && value !== null) return JSON.stringify(before ?? null) !== JSON.stringify(value)
      return String(before ?? "") !== String(value ?? "")
    }),
  )
}

// --- Потребители ---

export type LoadFields = Pick<
  PanelLoad,
  | "device"
  | "room"
  | "kind"
  | "name"
  | "power_kw"
  | "phases"
  | "wet"
  | "length_m"
  | "own_rcd"
  | "rating"
  | "leak_ma"
  | "essential"
  | "contactor"
>

export async function createLoad(panel: Panel, loads: PanelLoad[], fields: LoadFields): Promise<void> {
  const now = dateTimeForDb(new Date())
  const body = { ...fields, panel: panel.id, sort: Math.max(0, ...loads.map((load) => num(load.sort))) + 1 }
  const load: PanelLoad = { ...body, id: newId(), created: now, updated: now }
  await db.transaction("rw", db.panel_loads, db.outbox, async () => {
    await db.panel_loads.add(load)
    await addToOutbox({
      label: `Щит ${panel.name}: потребитель ${fields.name}`,
      requests: [{ method: "create", collection: "panel_loads", id: load.id, body }],
    })
  })
  void requestSync()
}

// Правка одного или нескольких потребителей одним действием (например, подключить к автомату).
export async function updateLoads(
  panel: Panel,
  label: string,
  changes: { load: PanelLoad; fields: Partial<LoadFields> }[],
): Promise<void> {
  const updates = changes
    .map(({ load, fields }) => ({ id: load.id, body: changedFields(load, fields) }))
    .filter((item) => Object.keys(item.body).length > 0)
  if (updates.length === 0) return
  const now = dateTimeForDb(new Date())
  await db.transaction("rw", db.panel_loads, db.outbox, async () => {
    for (const { id, body } of updates) await db.panel_loads.update(id, { ...body, updated: now })
    await addToOutbox({
      label: `Щит ${panel.name}: ${label}`,
      requests: updates.map(({ id, body }) => ({ method: "update" as const, collection: "panel_loads", id, body })),
    })
  })
  void requestSync()
}

export async function deleteLoad(panel: Panel, load: PanelLoad): Promise<void> {
  await db.transaction("rw", db.panel_loads, db.outbox, async () => {
    await db.panel_loads.delete(load.id)
    await addToOutbox({
      label: `Щит ${panel.name}: удалён потребитель ${load.name}`,
      requests: [{ method: "delete", collection: "panel_loads", id: load.id, body: {} }],
    })
  })
  void requestSync()
}

// Автосборка: старые аппараты щита удаляются, новые создаются, потребители подключаются
// к своим автоматам. Всё одним действием: на сервер уйдёт целиком или не уйдёт вовсе.
export async function applyAutoBuild(
  panel: Panel,
  oldDevices: PanelDevice[],
  loads: PanelLoad[],
  result: AutoResult,
): Promise<void> {
  const now = dateTimeForDb(new Date())
  // Родитель должен появиться раньше аппаратов, которые от него питаются.
  const ids = new Set(result.devices.map((device) => device.id))
  const created: string[] = []
  const ordered: typeof result.devices = []
  while (ordered.length < result.devices.length) {
    const before = ordered.length
    for (const device of result.devices) {
      if (created.includes(device.id)) continue
      if (!device.parent || !ids.has(device.parent) || created.includes(device.parent)) {
        ordered.push(device)
        created.push(device.id)
      }
    }
    if (ordered.length === before) break
  }
  const rows = Math.max(num(panel.rail_rows), result.rows)
  const loadChanges = loads
    .map((load) => ({ load, device: result.loadDevice.get(load.id) ?? "" }))
    .filter(({ load, device }) => load.device !== device)

  await db.transaction("rw", [db.panels, db.panel_devices, db.panel_loads, db.outbox], async () => {
    await db.panel_devices.bulkDelete(oldDevices.map((device) => device.id))
    await db.panel_devices.bulkAdd(ordered.map(({ id, ...fields }) => ({ ...fields, id, created: now, updated: now })))
    for (const { load, device } of loadChanges) await db.panel_loads.update(load.id, { device, updated: now })
    if (rows !== num(panel.rail_rows)) await db.panels.update(panel.id, { rail_rows: rows, updated: now })
    await addToOutbox({
      label: `Щит ${panel.name}: собран автоматически (${result.devices.length} аппаратов)`,
      requests: [
        ...(rows !== num(panel.rail_rows)
          ? [{ method: "update" as const, collection: "panels", id: panel.id, body: { rail_rows: rows } }]
          : []),
        ...oldDevices.map((device) => ({
          method: "delete" as const,
          collection: "panel_devices",
          id: device.id,
          body: {},
        })),
        ...ordered.map(({ id, ...fields }) => ({
          method: "create" as const,
          collection: "panel_devices",
          id,
          body: fields,
        })),
        ...loadChanges.map(({ load, device }) => ({
          method: "update" as const,
          collection: "panel_loads",
          id: load.id,
          body: { device },
        })),
      ],
    })
  })
  void requestSync()
}

// --- Снимки щита ---

export async function createSnapshot(
  panel: Panel,
  devices: PanelDevice[],
  loads: PanelLoad[],
  name: string,
): Promise<void> {
  const now = dateTimeForDb(new Date())
  const settings = {
    phases: panel.phases,
    rail_rows: panel.rail_rows,
    rail_modules: panel.rail_modules,
    demand_factor: panel.demand_factor,
    voltage: panel.voltage,
    input_rating: panel.input_rating,
    options: panel.options ?? null,
  }
  const body = { panel: panel.id, name, data: { panel: settings, devices, loads }, created_by: currentUserId() }
  const snapshot: PanelSnapshot = { ...body, id: newId(), created: now, updated: now }
  await db.transaction("rw", db.panel_snapshots, db.outbox, async () => {
    await db.panel_snapshots.add(snapshot)
    await addToOutbox({
      label: `Щит ${panel.name}: снимок «${name}»`,
      requests: [{ method: "create", collection: "panel_snapshots", id: snapshot.id, body }],
    })
  })
  void requestSync()
}

export async function deleteSnapshot(panel: Panel, snapshot: PanelSnapshot): Promise<void> {
  await db.transaction("rw", db.panel_snapshots, db.outbox, async () => {
    await db.panel_snapshots.delete(snapshot.id)
    await addToOutbox({
      label: `Щит ${panel.name}: удалён снимок «${snapshot.name}»`,
      requests: [{ method: "delete", collection: "panel_snapshots", id: snapshot.id, body: {} }],
    })
  })
  void requestSync()
}

export async function getSnapshot(id: string) {
  const snapshot = await db.panel_snapshots.get(id)
  if (!snapshot || !snapshot.data) throw new NotFoundError()
  const panel = await db.panels.get(snapshot.panel)
  if (!panel) throw new NotFoundError()
  const [cableLines, directories] = await Promise.all([projectRows(db.cable_lines.toArray()), getDirectories()])
  return {
    snapshot,
    panel: { ...panel, ...snapshot.data.panel } as Panel,
    devices: snapshot.data.devices,
    loads: snapshot.data.loads,
    cableLines,
    directories,
  }
}

// Вернуть щит к снимку: аппараты и потребители заменяются сохранёнными, настройки щита тоже.
// Кабели, которых уже нет в журнале, отвязываются.
export async function restoreSnapshot(
  panel: Panel,
  devices: PanelDevice[],
  loads: PanelLoad[],
  snapshot: PanelSnapshot,
): Promise<void> {
  if (!snapshot.data) return
  const now = dateTimeForDb(new Date())
  const lineIds = new Set(await db.cable_lines.toCollection().primaryKeys())
  const newDevices = snapshot.data.devices.map((device) => ({
    ...device,
    cable_line: lineIds.has(device.cable_line) ? device.cable_line : "",
  }))
  const deviceIds = new Set(newDevices.map((device) => device.id))
  // Родители раньше детей: иначе сервер не примет ссылку на ещё не созданный аппарат.
  const ordered: PanelDevice[] = []
  const placed = new Set<string>()
  while (ordered.length < newDevices.length) {
    const before = ordered.length
    for (const device of newDevices) {
      if (placed.has(device.id)) continue
      if (!device.parent || !deviceIds.has(device.parent) || placed.has(device.parent)) {
        ordered.push(device)
        placed.add(device.id)
      }
    }
    if (ordered.length === before) break
  }
  const newLoads = snapshot.data.loads.map((load) => ({
    ...load,
    device: deviceIds.has(load.device) ? load.device : "",
  }))
  const strip = <T extends { created: string; updated: string; id: string }>(record: T) => {
    const { created: _created, updated: _updated, id: _id, ...fields } = record
    return fields
  }
  const settings = snapshot.data.panel

  await db.transaction("rw", [db.panels, db.panel_devices, db.panel_loads, db.outbox], async () => {
    await db.panel_loads.bulkDelete(loads.map((load) => load.id))
    await db.panel_devices.bulkDelete(devices.map((device) => device.id))
    await db.panel_devices.bulkAdd(ordered.map((device) => ({ ...device, created: now, updated: now })))
    await db.panel_loads.bulkAdd(newLoads.map((load) => ({ ...load, created: now, updated: now })))
    await db.panels.update(panel.id, { ...settings, updated: now })
    await addToOutbox({
      label: `Щит ${panel.name}: возврат к снимку «${snapshot.name}»`,
      requests: [
        { method: "update", collection: "panels", id: panel.id, body: settings as Record<string, unknown> },
        ...loads.map((load) => ({ method: "delete" as const, collection: "panel_loads", id: load.id, body: {} })),
        ...devices.map((device) => ({
          method: "delete" as const,
          collection: "panel_devices",
          id: device.id,
          body: {},
        })),
        ...ordered.map((device) => ({
          method: "create" as const,
          collection: "panel_devices",
          id: device.id,
          body: strip(device),
        })),
        ...newLoads.map((load) => ({
          method: "create" as const,
          collection: "panel_loads",
          id: load.id,
          body: strip(load),
        })),
      ],
    })
  })
  void requestSync()
}

// --- Цены ---

export async function updatePrice(item: PriceItem, fields: Pick<PriceItem, "price_min" | "price_max">): Promise<void> {
  const body = changedFields(item, fields)
  if (Object.keys(body).length === 0) return
  await db.transaction("rw", db.price_list, db.outbox, async () => {
    await db.price_list.update(item.id, { ...body, updated: dateTimeForDb(new Date()) })
    await addToOutbox({
      label: `Цены: ${item.title}`,
      requests: [{ method: "update", collection: "price_list", id: item.id, body }],
    })
  })
  void requestSync()
}

export async function getPrices() {
  return (await db.price_list.toArray()).sort((a, b) => num(a.sort) - num(b.sort))
}
