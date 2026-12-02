import { newId } from "./data"
import { catalogItem } from "./loadCatalog"
import { BREAKER_RATINGS, PHASES, loadCurrent, nextRating, num, template } from "./panelCalc"
import type { DeviceKind, LoadKind, Panel, PanelDevice, PanelLoad, Phase, Room } from "../types"

// Автосборка щита из потребителей.
// 1. Потребители превращаются в линии: «тяжёлые» приборы — каждый на свою линию,
//    свет и розетки одного помещения объединяются до предела мощности линии.
// 2. Линиям подбираются автоматы и защита от утечки (влажная зона — 10 мА).
// 3. Однофазные линии раскладываются по фазам.
// 4. Линии с защитой объединяются под УЗО с учётом номинала и естественной утечки
//    (или каждая получает свой дифавтомат на уровне «Максимальная защита»).
// 5. Аппараты укладываются по рейкам так, чтобы группа УЗО по возможности не разрывалась.
// Результат — черновик: его можно править вручную, а перед сборкой проверяет человек с допуском.

export type AutoLevel = "economy" | "normal" | "max"

export const AUTO_LEVELS: { value: AutoLevel; title: string; note: string }[] = [
  { value: "economy", title: "Экономно", note: "Свет без УЗО, крупные группы под УЗО" },
  { value: "normal", title: "Обычно", note: "Розетки и приборы под УЗО, группы поменьше" },
  { value: "max", title: "Максимальная защита", note: "Каждая линия на своём дифавтомате, свет тоже" },
]

export interface AutoOptions {
  level: AutoLevel
  spd: boolean // УЗИП
  voltageRelay: boolean // реле напряжения
}

export type NewDevice = Omit<PanelDevice, "created" | "updated">

export interface AutoResult {
  devices: NewDevice[]
  loadDevice: Map<string, string> // потребитель → автомат
  rows: number
  lines: number
  rcds: number
}

interface Line {
  title: string
  loads: PanelLoad[]
  power: number
  phases: number
  current: number
  rating: number
  curve: string
  leak: number // 0, 10 или 30 мА
  leakage: number // естественная утечка линии, мА
  loadKind: LoadKind
  phase: Phase | ""
}

const RCD_RATINGS = [25, 40, 63, 80, 100]

export function autoBuild(panel: Panel, loads: PanelLoad[], rooms: Room[], options: AutoOptions): AutoResult {
  const roomName = (id: string) => rooms.find((room) => room.id === id)?.name ?? ""
  const threePhasePanel = num(panel.phases) === 3

  // --- 1. Линии ---
  const lines: Line[] = []
  const pools = new Map<string, PanelLoad[]>()
  for (const load of [...loads].sort((a, b) => num(a.sort) - num(b.sort))) {
    const item = catalogItem(load.kind)
    if (item.dedicated || num(load.phases) === 3) {
      lines.push(makeLine([load], load.name))
    } else {
      // Свет к свету, розетки и холодильник к розеткам — в пределах помещения.
      const group = item.loadKind === "lighting" ? "lighting" : "sockets"
      const key = `${group}|${load.room}|${load.wet ? 1 : 0}`
      pools.set(key, [...(pools.get(key) ?? []), load])
    }
  }
  for (const [key, pool] of pools) {
    const limit = catalogItem(pool[0].kind).lineLimit || 3.5
    const chunks: PanelLoad[][] = []
    for (const load of pool) {
      const chunk = chunks.find((items) => items.reduce((sum, item) => sum + num(item.power_kw), 0) + num(load.power_kw) <= limit)
      if (chunk) chunk.push(load)
      else chunks.push([load])
    }
    const base = key.startsWith("lighting") ? "Освещение" : "Розетки"
    chunks.forEach((chunk, index) => {
      const room = roomName(chunk[0].room)
      const title = [base, room].filter(Boolean).join(" ") + (chunks.length > 1 ? ` (${index + 1})` : "")
      lines.push(makeLine(chunk, title))
    })
  }

  function makeLine(items: PanelLoad[], title: string): Line {
    const power = items.reduce((sum, item) => sum + num(item.power_kw), 0)
    const phases = items.some((item) => num(item.phases) === 3) ? 3 : 1
    const current = loadCurrent(power, phases)
    const catalog = items.map((item) => catalogItem(item.kind))
    const wet = items.some((item) => item.wet)
    const wants30 = catalog.some((item) => item.protection === "rcd30")
    const isLighting = catalog.every((item) => item.loadKind === "lighting")
    let leak = wet ? 10 : wants30 ? 30 : 0
    if (options.level === "max" && leak === 0 && catalog.every((item) => item.key !== "lowcurrent" && item.key !== "motor")) leak = 30
    if (options.level === "economy" && isLighting && !wet) leak = 0
    const minRating = Math.max(...catalog.map((item) => item.rating))
    const rating = nextRating(current, phases === 3 ? Math.min(minRating, 16) : minRating)
    const length = Math.max(0, ...items.map((item) => num(item.length_m)))
    return {
      title,
      loads: items,
      power,
      phases,
      current,
      rating,
      curve: catalog.some((item) => item.curve === "D") ? "D" : isLighting ? "B" : "C",
      leak,
      leakage: 0.4 * current + 0.01 * length + catalog.reduce((sum, item) => sum + item.leakPerLoad, 0),
      loadKind: catalog.some((item) => item.loadKind === "power") ? "power" : catalog[0]?.loadKind ?? "other",
      phase: "",
    }
  }

  // --- 3. Фазы: самые мощные первыми, каждая на самую свободную фазу ---
  if (threePhasePanel) {
    const phaseCurrent: Record<Phase, number> = { L1: 0, L2: 0, L3: 0 }
    for (const line of lines.filter((item) => item.phases === 3)) PHASES.forEach((phase) => (phaseCurrent[phase] += line.current))
    for (const line of lines.filter((item) => item.phases === 1).sort((a, b) => b.current - a.current)) {
      const phase = PHASES.reduce((best, next) => (phaseCurrent[next] < phaseCurrent[best] ? next : best), "L1" as Phase)
      phaseCurrent[phase] += line.current
      line.phase = phase
    }
  }

  // --- 4. Аппараты ---
  const blocks: NewDevice[][] = []
  const loadDevice = new Map<string, string>()
  const make = (kind: DeviceKind, fields: Partial<NewDevice>): NewDevice => ({
    id: newId(),
    panel: panel.id,
    parent: "",
    kind,
    label: "",
    name: "",
    model: "",
    poles: template(kind).poles,
    width: template(kind).width,
    rating: 0,
    curve: "",
    leak_ma: 0,
    power_kw: 0,
    load_phases: 1,
    load_kind: "",
    phase: "",
    length_m: 0,
    cable_line: "",
    rail_row: 0,
    sort: 0,
    assembled_at: "",
    assembled_by: "",
    ...fields,
  })

  const input = make("breaker", {
    name: "Ввод",
    poles: threePhasePanel ? 3 : 2,
    width: threePhasePanel ? 3 : 2,
    curve: "C",
  })
  const head = [input]
  if (options.spd) head.push(make("spd", { name: "УЗИП", parent: input.id, poles: threePhasePanel ? 4 : 2, width: threePhasePanel ? 4 : 2 }))
  if (options.voltageRelay)
    head.push(make("relay", { name: "Реле напряжения", parent: input.id, poles: threePhasePanel ? 3 : 1, width: threePhasePanel ? 3 : 2 }))
  blocks.push(head)

  const breakerFor = (line: Line, parent: string, kind: "breaker" | "rcbo" = "breaker") => {
    const three = line.phases === 3
    const device = make(kind, {
      parent,
      name: line.title,
      poles: three ? (kind === "rcbo" ? 4 : 3) : kind === "rcbo" ? 2 : 1,
      width: three ? (kind === "rcbo" ? 4 : 3) : kind === "rcbo" ? 2 : 1,
      rating: line.rating,
      curve: line.curve,
      leak_ma: kind === "rcbo" ? line.leak : 0,
      load_phases: line.phases,
      load_kind: line.loadKind,
      phase: line.phase,
    })
    line.loads.forEach((load) => loadDevice.set(load.id, device.id))
    return device
  }

  const protectedLines = lines.filter((line) => line.leak > 0)
  const openLines = lines.filter((line) => line.leak === 0)
  let rcdCount = 0

  if (options.level === "max") {
    for (const line of protectedLines) {
      blocks.push([breakerFor(line, input.id, "rcbo")])
      rcdCount++
    }
  } else {
    // Трёхфазные линии с защитой — на своё четырёхполюсное УЗО.
    for (const line of protectedLines.filter((item) => item.phases === 3)) {
      const rcd = make("rcd", {
        parent: input.id,
        name: line.title,
        poles: 4,
        width: 4,
        rating: RCD_RATINGS.find((rating) => rating >= line.rating) ?? line.rating,
        leak_ma: line.leak,
        load_phases: 3,
      })
      blocks.push([rcd, breakerFor(line, rcd.id)])
      rcdCount++
    }
    // Однофазные — группами по уставке и фазе.
    const maxPerGroup = options.level === "economy" ? 8 : 5
    const singles = protectedLines.filter((item) => item.phases === 1).sort((a, b) => b.rating - a.rating)
    const groups: { leak: number; phase: Phase | ""; lines: Line[] }[] = []
    for (const line of singles) {
      const fits = (group: { leak: number; phase: Phase | ""; lines: Line[] }) => {
        if (group.leak !== line.leak || group.phase !== line.phase || group.lines.length >= maxPerGroup) return false
        const ratingSum = group.lines.reduce((sum, item) => sum + item.rating, 0) + line.rating
        const leakSum = group.lines.reduce((sum, item) => sum + item.leakage, 0) + line.leakage
        return ratingSum * 0.8 <= 63 && leakSum <= line.leak / 3
      }
      const group = groups.find(fits)
      if (group) group.lines.push(line)
      else groups.push({ leak: line.leak, phase: line.phase, lines: [line] })
    }
    groups.forEach((group, index) => {
      const ratingSum = group.lines.reduce((sum, item) => sum + item.rating, 0)
      const need = Math.max(ratingSum * 0.8, ...group.lines.map((item) => item.rating))
      const rcd = make("rcd", {
        parent: input.id,
        name: `Группа ${index + 1}${group.phase ? ` (${group.phase})` : ""}`,
        poles: 2,
        width: 2,
        rating: RCD_RATINGS.find((rating) => rating >= need) ?? RCD_RATINGS[RCD_RATINGS.length - 1],
        leak_ma: group.leak,
        phase: group.phase,
      })
      blocks.push([rcd, ...group.lines.map((line) => breakerFor(line, rcd.id))])
      rcdCount++
    })
  }
  // Линии без защиты от утечки — прямо от ввода.
  const open = openLines.map((line) => breakerFor(line, input.id))
  for (let i = 0; i < open.length; i += 6) blocks.push(open.slice(i, i + 6))

  // Вводной: по наибольшей фазе с коэффициентом спроса и на ступень выше крупнейшей группы.
  const phaseCurrent: Record<Phase, number> = { L1: 0, L2: 0, L3: 0 }
  for (const line of lines) {
    if (line.phases === 3 || !threePhasePanel) PHASES.forEach((phase) => (phaseCurrent[phase] += line.current))
    else phaseCurrent[line.phase || "L1"] += line.current
  }
  const demand = Math.max(...PHASES.map((phase) => phaseCurrent[phase])) * num(panel.demand_factor || 0.8)
  const biggest = Math.max(0, ...lines.map((line) => line.rating))
  const step = BREAKER_RATINGS.find((rating) => rating > biggest) ?? biggest
  input.rating = nextRating(Math.max(demand, step, 25))

  // --- 5. Раскладка по рейкам ---
  const width = Math.max(4, num(panel.rail_modules))
  let row = 0
  let used = 0
  const place = (device: NewDevice) => {
    if (used + device.width > width && used > 0) {
      row++
      used = 0
    }
    device.rail_row = row
    device.sort = used
    used += device.width
  }
  for (const block of blocks) {
    const blockWidth = block.reduce((sum, device) => sum + device.width, 0)
    // Группа целиком не помещается в остаток ряда, но поместится в новый — переносим целиком.
    if (used > 0 && used + blockWidth > width && blockWidth <= width) {
      row++
      used = 0
    }
    block.forEach(place)
  }

  // --- Обозначения по порядку на рейках ---
  const devices = blocks.flat()
  const counters = new Map<string, number>()
  for (const device of [...devices].sort((a, b) => a.rail_row - b.rail_row || a.sort - b.sort)) {
    const prefix = template(device.kind).prefix
    if (!prefix) continue
    const n = (counters.get(prefix) ?? 0) + 1
    counters.set(prefix, n)
    device.label = `${prefix}${n}`
  }

  return { devices, loadDevice, rows: row + 1, lines: lines.length, rcds: rcdCount }
}
