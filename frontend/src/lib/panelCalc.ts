import { catalogItem } from "./loadCatalog"
import { panelOptions, template as calcTemplate } from "./panelOptions"
import type { DeviceKind, LoadKind, Panel, PanelDevice, PanelLoad, Phase } from "../types"

// Расчёты для редактора щита. Это помощник, а не проект: любое значение можно поменять
// вручную, а результат перед сборкой проверяет человек с допуском.
//
// Допущения:
// - напряжение 230 В (фаза) и 400 В (линейное), cos φ = 0,9 для всех нагрузок;
// - кабель медный, прокладка скрытая, длительно допустимые токи по ПУЭ табл. 1.3.4
//   (с запасом: сечение выбирается по номиналу автомата, а не по току нагрузки);
// - падение напряжения в линии не больше 5 %.

export const COS_PHI = 0.9
export const MAX_VOLTAGE_DROP = 5 // %
const COPPER_RESISTIVITY = 0.0175 // Ом·мм²/м

// Пустые числа приходят с сервера как "", поэтому все числа читаем через эту функцию.
export function num(value: unknown): number {
  const result = Number(value)
  return Number.isFinite(result) ? result : 0
}

// --- Библиотека аппаратов ---

export interface DeviceTemplate {
  kind: DeviceKind
  title: string // в палитре
  prefix: string // буквы позиционного обозначения (ГОСТ 2.710)
  poles: number
  width: number // модулей
  rating?: number
  curve?: string
  leak_ma?: number
  load_kind?: LoadKind
  // Защитный аппарат с номиналом: для него есть подбор по мощности.
  protective: boolean
}

export const DEVICE_LIBRARY: DeviceTemplate[] = [
  { kind: "breaker", title: "Автомат", prefix: "QF", poles: 1, width: 1, rating: 16, curve: "C", protective: true },
  { kind: "rcbo", title: "Дифавтомат", prefix: "QFD", poles: 2, width: 2, rating: 16, curve: "C", leak_ma: 30, load_kind: "sockets", protective: true },
  { kind: "rcd", title: "УЗО", prefix: "QD", poles: 2, width: 2, rating: 40, leak_ma: 30, protective: true },
  { kind: "switch", title: "Выключатель нагрузки", prefix: "QS", poles: 3, width: 3, rating: 63, protective: false },
  { kind: "contactor", title: "Контактор", prefix: "KM", poles: 2, width: 1, rating: 25, protective: false },
  { kind: "relay", title: "Реле", prefix: "KV", poles: 1, width: 1, protective: false },
  { kind: "spd", title: "УЗИП", prefix: "FV", poles: 4, width: 4, protective: false },
  { kind: "meter", title: "Счётчик", prefix: "PI", poles: 4, width: 7, protective: false },
  { kind: "psu", title: "Блок питания", prefix: "G", poles: 1, width: 4, protective: false },
  { kind: "terminal", title: "Клеммы", prefix: "XT", poles: 1, width: 1, protective: false },
  { kind: "blank", title: "Заглушка (пусто)", prefix: "", poles: 1, width: 1, protective: false },
  { kind: "custom", title: "Свой аппарат", prefix: "A", poles: 1, width: 1, protective: false },
]

export function template(kind: DeviceKind): DeviceTemplate {
  return DEVICE_LIBRARY.find((item) => item.kind === kind) ?? DEVICE_LIBRARY[DEVICE_LIBRARY.length - 1]
}

export const LOAD_KIND_LABELS: Record<LoadKind, string> = {
  lighting: "Освещение",
  sockets: "Розетки",
  power: "Силовая нагрузка",
  other: "Другое",
}

export const LOAD_KINDS: LoadKind[] = ["lighting", "sockets", "power", "other"]
export const PHASES: Phase[] = ["L1", "L2", "L3"]
export const CURVES = ["B", "C", "D"]

// --- Подбор по мощности ---

export const BREAKER_RATINGS = [6, 10, 16, 20, 25, 32, 40, 50, 63, 80, 100, 125, 160, 200, 250]

// Медь, скрытая прокладка: наибольший номинал автомата для сечения.
// 1,5 мм² — 10 А, 2,5 — 16 А (до 20 А для силовых), 4 — 25 А, 6 — 32 А и т. д.
const CABLE_FOR_RATING: { section: number; maxRating: number }[] = [
  { section: 1.5, maxRating: 10 },
  { section: 2.5, maxRating: 20 },
  { section: 4, maxRating: 25 },
  { section: 6, maxRating: 32 },
  { section: 10, maxRating: 50 },
  { section: 16, maxRating: 63 },
  { section: 25, maxRating: 80 },
  { section: 35, maxRating: 100 },
  { section: 50, maxRating: 125 },
  { section: 70, maxRating: 160 },
  { section: 95, maxRating: 200 },
  { section: 120, maxRating: 250 },
]
export const CABLE_SECTIONS = CABLE_FOR_RATING.map((row) => row.section)

const MIN_RATING: Record<LoadKind, number> = { lighting: 10, sockets: 16, power: 10, other: 6 }

// Ток нагрузки, А.
// voltage — фазное напряжение сети щита: 230 (230/400 В) или 220 (220/380 В).
export function loadCurrent(powerKw: number, phases: number, voltage = 230): number {
  if (powerKw <= 0) return 0
  const line = voltage === 220 ? 380 : 400
  return phases === 3 ? (powerKw * 1000) / (Math.sqrt(3) * line * COS_PHI) : (powerKw * 1000) / (voltage * COS_PHI)
}

export const panelVoltage = (panel: Pick<Panel, "voltage">) => (num(panel.voltage) === 220 ? 220 : 230)

export function nextRating(current: number, minimum = 6): number {
  return BREAKER_RATINGS.find((rating) => rating >= current && rating >= minimum) ?? BREAKER_RATINGS[BREAKER_RATINGS.length - 1]
}

export function sectionForRating(rating: number): number {
  return (CABLE_FOR_RATING.find((row) => row.maxRating >= rating) ?? CABLE_FOR_RATING[CABLE_FOR_RATING.length - 1]).section
}

// Падение напряжения в линии, %.
export function voltageDrop(powerKw: number, phases: number, lengthM: number, section: number): number {
  if (powerKw <= 0 || lengthM <= 0 || section <= 0) return 0
  const current = loadCurrent(powerKw, phases)
  const resistance = (COPPER_RESISTIVITY * lengthM) / section
  // Однофазная линия: ток идёт туда и обратно. Трёхфазная: √3.
  const drop = phases === 3 ? Math.sqrt(3) * current * resistance * COS_PHI : 2 * current * resistance * COS_PHI
  return (drop / (phases === 3 ? 400 : 230)) * 100
}

export interface Suggestion {
  current: number
  rating: number
  curve: string
  section: number
  cores: number // жил в кабеле: 3 для 1 фазы (L, N, PE), 5 для 3 фаз
  drop: number
  sectionRaisedForDrop: boolean
  needsRcd: boolean
}

// Что подходит для нагрузки этого аппарата.
export function suggest(device: Pick<PanelDevice, "power_kw" | "load_phases" | "load_kind" | "length_m">): Suggestion {
  const phases = num(device.load_phases) === 3 ? 3 : 1
  const power = num(device.power_kw)
  const kind = (device.load_kind || "other") as LoadKind
  const current = loadCurrent(power, phases)
  const rating = nextRating(current, MIN_RATING[kind])
  let section = sectionForRating(rating)
  const length = num(device.length_m)
  let raised = false
  while (voltageDrop(power, phases, length, section) > MAX_VOLTAGE_DROP && section < CABLE_SECTIONS[CABLE_SECTIONS.length - 1]) {
    section = CABLE_SECTIONS[CABLE_SECTIONS.indexOf(section) + 1]
    raised = true
  }
  return {
    current,
    rating,
    curve: kind === "power" ? "C" : kind === "lighting" ? "B" : "C",
    section,
    cores: phases === 3 ? 5 : 3,
    drop: voltageDrop(power, phases, length, section),
    sectionRaisedForDrop: raised,
    needsRcd: kind === "sockets",
  }
}

export function formatSection(section: number, cores: number): string {
  return `${cores}×${section.toLocaleString("ru-RU")}`
}

// --- Дерево питания ---

// Аппараты, которые питаются от этого (напрямую или через другие).
export function descendants(deviceId: string, devices: PanelDevice[]): Set<string> {
  const result = new Set<string>()
  let grew = true
  while (grew) {
    grew = false
    for (const device of devices) {
      if (device.parent && (device.parent === deviceId || result.has(device.parent)) && !result.has(device.id)) {
        result.add(device.id)
        grew = true
      }
    }
  }
  return result
}

// Нагрузка по фазам, А: сумма токов аппаратов, у которых задана мощность.
// Трёхфазная нагрузка ложится на все три фазы. В однофазном щите всё на L1.
export function phaseLoads(panel: Panel, devices: PanelDevice[]): Record<Phase, number> {
  const loads: Record<Phase, number> = { L1: 0, L2: 0, L3: 0 }
  for (const device of devices) {
    const power = num(device.power_kw)
    if (power <= 0) continue
    if (num(device.load_phases) === 3) {
      const current = loadCurrent(power, 3, panelVoltage(panel))
      PHASES.forEach((phase) => (loads[phase] += current))
    } else {
      const phase = num(panel.phases) === 1 ? "L1" : device.phase || effectivePhase(device, devices) || "L1"
      loads[phase] += loadCurrent(power, 1, panelVoltage(panel))
    }
  }
  return loads
}

// Фаза аппарата: своя или того, от кого он питается.
export function effectivePhase(device: PanelDevice, devices: PanelDevice[]): Phase | "" {
  const byId = new Map(devices.map((item) => [item.id, item]))
  let current: PanelDevice | undefined = device
  const seen = new Set<string>()
  while (current && !seen.has(current.id)) {
    if (current.phase) return current.phase
    seen.add(current.id)
    current = current.parent ? byId.get(current.parent) : undefined
  }
  return ""
}

// Равномерно раскладывает однофазные нагрузки по фазам: самые мощные первыми,
// каждая на самую свободную фазу. Возвращает новые фазы для изменившихся аппаратов.
export function balancePhases(panel: Panel, devices: PanelDevice[]): Map<string, Phase> {
  const result = new Map<string, Phase>()
  if (num(panel.phases) !== 3) return result
  const loads: Record<Phase, number> = { L1: 0, L2: 0, L3: 0 }
  for (const device of devices) {
    if (num(device.power_kw) > 0 && num(device.load_phases) === 3) {
      PHASES.forEach((phase) => (loads[phase] += loadCurrent(num(device.power_kw), 3)))
    }
  }
  const single = devices
    .filter((device) => num(device.power_kw) > 0 && num(device.load_phases) !== 3 && num(device.poles) <= 2)
    .sort((a, b) => num(b.power_kw) - num(a.power_kw))
  for (const device of single) {
    const phase = PHASES.reduce((best, next) => (loads[next] < loads[best] ? next : best), "L1" as Phase)
    loads[phase] += loadCurrent(num(device.power_kw), 1)
    if (device.phase !== phase) result.set(device.id, phase)
  }
  return result
}

// Вводной автомат: по наибольшей фазе с коэффициентом спроса и не меньше
// ступени выше самой крупной группы (для селективности).
export function suggestInput(panel: Panel, devices: PanelDevice[]): { current: number; rating: number } {
  const loads = phaseLoads(panel, devices)
  const current = Math.max(...PHASES.map((phase) => loads[phase])) * num(panel.demand_factor || 0.8)
  const biggestGroup = Math.max(
    0,
    // УЗО от перегрузки не защищает, поэтому в селективность не входит.
    ...devices
      .filter((device) => device.parent && (device.kind === "breaker" || device.kind === "rcbo"))
      .map((device) => num(device.rating)),
  )
  const step = BREAKER_RATINGS.find((rating) => rating > biggestGroup) ?? biggestGroup
  return { current, rating: nextRating(Math.max(current, biggestGroup ? step : 0)) }
}

// Номинал ввода для расчётов: заданный в настройках щита или подобранный по нагрузке.
export function inputLimit(panel: Panel, devices: PanelDevice[]): number {
  return num(panel.input_rating) || suggestInput(panel, devices).rating
}

// --- Раскладка по рядам ---

export function devicesInRow(devices: PanelDevice[], row: number): PanelDevice[] {
  return devices.filter((device) => num(device.rail_row) === row).sort((a, b) => num(a.sort) - num(b.sort))
}

export function rowWidth(devices: PanelDevice[], row: number): number {
  return devicesInRow(devices, row).reduce((sum, device) => sum + num(device.width), 0)
}

// Стандартные корпуса по числу модулей. Запас 20 % на будущие группы.
const ENCLOSURES = [12, 24, 36, 48, 72, 96, 144, 216]
export const RESERVE = 0.2

export function suggestEnclosure(devices: PanelDevice[]): { modules: number; withReserve: number; enclosure: number } {
  const modules = devices.reduce((sum, device) => sum + num(device.width), 0)
  const withReserve = Math.ceil(modules * (1 + RESERVE))
  return { modules, withReserve, enclosure: ENCLOSURES.find((size) => size >= withReserve) ?? withReserve }
}

// --- Обозначения и описания ---

// Нумерует аппараты по порядку на рейках: QF1, QF2… QFD1… Свои обозначения у заглушек не ставим.
export function autoLabels(devices: PanelDevice[], rows: number): Map<string, string> {
  const counters = new Map<string, number>()
  const result = new Map<string, string>()
  const maxRow = Math.max(rows - 1, ...devices.map((device) => num(device.rail_row)))
  for (let row = 0; row <= maxRow; row++) {
    for (const device of devicesInRow(devices, row)) {
      const prefix = template(device.kind).prefix
      if (!prefix) continue
      const next = (counters.get(prefix) ?? 0) + 1
      counters.set(prefix, next)
      const label = `${prefix}${next}`
      if (device.label !== label) result.set(device.id, label)
    }
  }
  return result
}

const POLES_TEXT: Record<number, string> = { 1: "1P", 2: "2P", 3: "3P", 4: "4P" }

// Общее описание для списка закупки, без бренда.
export function deviceDescription(device: PanelDevice): string {
  const t = template(device.kind)
  if (device.model) return device.model
  const poles = POLES_TEXT[num(device.poles)] ?? ""
  const rating = num(device.rating) ? `${num(device.rating)} А` : ""
  switch (device.kind) {
    case "breaker":
      return `Автоматический выключатель ${poles} ${device.curve || "C"}${num(device.rating) || ""}, 4,5 кА`
    case "rcbo":
      return `Дифавтомат ${num(device.poles) >= 3 ? "3P+N" : "1P+N"} ${device.curve || "C"}${num(device.rating) || ""} ${num(device.leak_ma) || 30} мА, тип A`
    case "rcd":
      return `УЗО ${num(device.poles) >= 3 ? "4P" : "2P"} ${rating} ${num(device.leak_ma) || 30} мА, тип A`
    case "switch":
      return `Выключатель нагрузки ${poles} ${rating}`.trim()
    case "contactor":
      return `Контактор модульный ${rating} ${poles}`.trim()
    case "blank":
      return "Заглушка"
    default:
      return [t.title, poles, rating].filter(Boolean).join(" ")
  }
}

export function deviceShortText(device: PanelDevice): string {
  if (device.kind === "blank") return ""
  const rating = num(device.rating)
  if (device.kind === "breaker" || device.kind === "rcbo") return `${device.curve || "C"}${rating || ""}`
  if (rating) return `${rating} А`
  return template(device.kind).title
}

// --- Список для закупки: одинаковые аппараты одной строкой ---

export function specRows(devices: PanelDevice[]): { description: string; count: number; width: number; labels: string[] }[] {
  const rows = new Map<string, { description: string; count: number; width: number; labels: string[] }>()
  for (const device of devices) {
    if (device.kind === "blank") continue
    const description = deviceDescription(device)
    const row = rows.get(description) ?? { description, count: 0, width: num(device.width), labels: [] }
    row.count += 1
    if (device.label) row.labels.push(device.label)
    rows.set(description, row)
  }
  return [...rows.values()]
}


// --- Потребители ---

const KIND_PRIORITY: LoadKind[] = ["power", "sockets", "lighting", "other"]

// Аппараты с подставленной нагрузкой от подключённых потребителей: мощность — сумма,
// фаз — 3, если хоть один трёхфазный, тип — самый «тяжёлый» из потребителей.
// Аппарат без потребителей остаётся как есть (мощность могли вписать вручную).
export function withLoads(devices: PanelDevice[], loads: PanelLoad[]): PanelDevice[] {
  const byDevice = new Map<string, PanelLoad[]>()
  for (const load of loads) {
    if (!load.device) continue
    byDevice.set(load.device, [...(byDevice.get(load.device) ?? []), load])
  }
  return devices.map((device) => {
    const attached = byDevice.get(device.id)
    if (!attached || attached.length === 0) return device
    const kinds = attached.map((load) => catalogItem(load.kind).loadKind)
    return {
      ...device,
      power_kw: Math.round(attached.reduce((sum, load) => sum + num(load.power_kw), 0) * 1000) / 1000,
      load_phases: attached.some((load) => num(load.phases) === 3) ? 3 : 1,
      load_kind: KIND_PRIORITY.find((kind) => kinds.includes(kind)) ?? "other",
      length_m: num(device.length_m) || Math.max(0, ...attached.map((load) => num(load.length_m))),
    }
  })
}

export function loadsOf(deviceId: string, loads: PanelLoad[]): PanelLoad[] {
  return loads.filter((load) => load.device === deviceId).sort((a, b) => num(a.sort) - num(b.sort))
}

// УЗО, которое защищает аппарат: он сам (дифавтомат, УЗО) или ближайший выше по питанию.
export function rcdOf(device: PanelDevice, devices: PanelDevice[]): PanelDevice | undefined {
  const byId = new Map(devices.map((item) => [item.id, item]))
  let current: PanelDevice | undefined = device
  const seen = new Set<string>()
  while (current && !seen.has(current.id)) {
    if ((current.kind === "rcd" || current.kind === "rcbo") && num(current.leak_ma) > 0) return current
    seen.add(current.id)
    current = current.parent ? byId.get(current.parent) : undefined
  }
  return undefined
}

// Естественная утечка за УЗО, мА: по ПУЭ 7.1.83 — 0,4 мА на 1 А тока нагрузки
// и 10 мкА на 1 м фазного провода, плюс утечка самих приборов из каталога.
// devices — уже с подставленной нагрузкой (withLoads).
// factor — доля нагрузки по шаблону расчёта, как при автосборке.
export function leakage(rcd: PanelDevice, devices: PanelDevice[], loads: PanelLoad[], factor = 1): number {
  const below = rcd.kind === "rcbo" ? new Set([rcd.id]) : descendants(rcd.id, devices)
  let total = 0
  for (const device of devices) {
    if (!below.has(device.id) || num(device.power_kw) <= 0) continue
    total += 0.4 * loadCurrent(num(device.power_kw), num(device.load_phases)) * factor + 0.01 * num(device.length_m)
    total += loadsOf(device.id, loads).reduce((sum, load) => sum + catalogItem(load.kind).leakPerLoad, 0)
  }
  return total
}

// «3×2,5» → 2,5. Если сечение не разобрать — 0.
export function sectionFromCores(cores: string): number {
  const match = cores.replace(/\s/g, "").match(/[x×х*](\d+(?:[.,]\d+)?)$/i)
  return match ? Number(match[1].replace(",", ".")) : 0
}

export function maxRatingForSection(section: number): number {
  return CABLE_FOR_RATING.find((row) => row.section === section)?.maxRating ?? 0
}

// Категория цены для спецификации (ключ в таблице price_list). null — аппарат не покупается (заглушка).
export function priceKey(device: PanelDevice): string | null {
  const poles = num(device.poles)
  const text = `${device.name} ${device.model}`.toLowerCase()
  switch (device.kind) {
    case "blank":
      return null
    case "breaker":
      return `breaker-${Math.min(4, Math.max(1, poles))}p`
    case "rcbo":
      return poles >= 3 ? "rcbo-3p" : "rcbo-1p"
    case "rcd":
      return num(device.leak_ma) >= 100 ? "rcd-fire" : poles >= 3 ? "rcd-4p" : "rcd-2p"
    case "spd":
      return "spd"
    case "relay":
      return text.includes("напряжен") ? (poles >= 3 ? "relay-3" : "relay-1") : "other"
    case "meter":
      return poles >= 3 ? "meter-3" : "meter-1"
    case "contactor":
      return "contactor"
    case "switch":
      return text.includes("реверс") ? "ats" : "switch"
    case "terminal":
      return text.includes("кросс") ? "crossblock" : "other"
    default:
      if (text.includes("уздп") || text.includes("узис")) return "afdd"
      if (text.includes("розетка")) return "socket"
      return "other"
  }
}

// Доля мощности, которую берёт расчёт по шаблону щита: 0,5 — средняя нагрузка, 1 — полная.
export function loadFactor(panel: Pick<Panel, "options">): number {
  return calcTemplate(panelOptions(panel).template).loadFactor
}
