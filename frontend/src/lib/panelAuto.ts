import { newId } from "./data"
import { catalogItem, type CatalogItem } from "./loadCatalog"
import { BREAKER_RATINGS, PHASES, nextRating, num, template as deviceTemplate } from "./panelCalc"
import { GROUP_LABELS, panelOptions, template as calcTemplate, type GroupCategory, type PanelOptions } from "./panelOptions"
import type { DeviceKind, LoadKind, Panel, PanelDevice, PanelLoad, Phase, Room } from "../types"

// Автосборка щита из потребителей.
// 1. Вводные устройства по настройкам щита: выключатель нагрузки, реверсивный переключатель,
//    счётчик, вводной автомат, реле напряжения, противопожарное УЗО, УЗДП, УЗИП.
// 2. Потребители превращаются в линии. Групповые (розетки, свет, кондиционеры, тёплые полы)
//    делятся на заданное число автоматов: по комнатам, каждой линии свой или 1–5 на категорию.
//    Остальные приборы — каждый на свою линию.
// 3. Защита от утечки по шаблону: 30 мА или 10 мА во влажных зонах; «отдельное УЗО» у потребителя.
// 4. Однофазные линии раскладываются по фазам.
// 5. Линии объединяются под УЗО с учётом номинала и естественной утечки (или дифавтомат на линию).
//    Отдельно — неотключаемая группа и линии через контактор (мастер-выключатель).
// 6. Аппараты укладываются по рейкам так, чтобы группа УЗО по возможности не разрывалась.
// Результат — черновик: его можно править вручную, а перед сборкой проверяет человек с допуском.

export type NewDevice = Omit<PanelDevice, "created" | "updated">

export interface AutoResult {
  devices: NewDevice[]
  loadDevice: Map<string, string> // потребитель → автомат
  rows: number
  lines: number
  rcds: number
  inputRating: number
  demand: number // расчётный ток самой загруженной фазы, А
  warnings: string[]
}

interface Line {
  title: string
  loads: PanelLoad[]
  power: number
  phases: number
  current: number // расчётный, с учётом шаблона (нагрузка вполовину или полная)
  rating: number
  curve: string
  leak: number // 0, 10 или 30 мА
  leakage: number // естественная утечка линии, мА
  loadKind: LoadKind
  phase: Phase | ""
  floor: string
  ownRcd: boolean
  section: "normal" | "contactor" | "essential"
}

const RCD_RATINGS = [25, 40, 63, 80, 100]

export function autoBuild(panel: Panel, loads: PanelLoad[], rooms: Room[], override?: Partial<PanelOptions>): AutoResult {
  const options: PanelOptions = { ...panelOptions(panel), ...override }
  const tpl = calcTemplate(options.template)
  const voltage = num(panel.voltage) === 220 ? 220 : 230
  const lineVoltage = voltage === 220 ? 380 : 400
  const current = (powerKw: number, phases: number) =>
    powerKw <= 0 ? 0 : phases === 3 ? (powerKw * 1000) / (Math.sqrt(3) * lineVoltage * 0.9) : (powerKw * 1000) / (voltage * 0.9)
  const threePhase = num(panel.phases) === 3
  const room = (id: string) => rooms.find((item) => item.id === id)
  const warnings: string[] = []

  // --- Что требует каждый потребитель ---
  const leakOf = (load: PanelLoad, item: CatalogItem) => {
    if (num(load.leak_ma) === 10 || num(load.leak_ma) === 30) return num(load.leak_ma)
    if (item.leak === 0 && !load.own_rcd) return 0
    return tpl.wet10 && (load.wet || item.leak === 10) ? 10 : 30
  }
  const sectionOf = (load: PanelLoad): Line["section"] =>
    options.essential && load.essential ? "essential" : options.contactor && load.contactor ? "contactor" : "normal"

  // --- 2. Линии ---
  const lines: Line[] = []
  const makeLine = (items: PanelLoad[], title: string): Line => {
    const catalog = items.map((load) => catalogItem(load.kind))
    const power = items.reduce((sum, load) => sum + num(load.power_kw), 0)
    const phases = items.some((load) => num(load.phases) === 3) ? 3 : 1
    const calc = current(power, phases) * tpl.loadFactor
    const isLighting = catalog.every((entry) => entry.loadKind === "lighting")
    const override = Math.max(0, ...items.map((load) => num(load.rating)))
    const minRating = override || Math.max(...catalog.map((entry) => entry.rating))
    const length = Math.max(0, ...items.map((load) => num(load.length_m)))
    return {
      title,
      loads: items,
      power,
      phases,
      current: calc,
      rating: override || nextRating(calc, phases === 3 ? Math.min(minRating, 16) : minRating),
      curve: catalog.some((entry) => entry.curve === "D") ? "D" : isLighting ? "B" : "C",
      leak: Math.min(...items.map((load, index) => leakOf(load, catalog[index]) || 999)) % 999,
      leakage: 0.4 * calc + 0.01 * length + catalog.reduce((sum, entry) => sum + entry.leakPerLoad, 0),
      loadKind: catalog.some((entry) => entry.loadKind === "power") ? "power" : (catalog[0]?.loadKind ?? "other"),
      phase: "",
      floor: room(items[0]?.room ?? "")?.floor ?? "",
      ownRcd: items.some((load) => load.own_rcd),
      section: sectionOf(items[0]),
    }
  }

  // Неотключаемая группа — одна линия на своём дифавтомате.
  const essentialLoads = loads.filter((load) => sectionOf(load) === "essential")
  const regular = loads.filter((load) => sectionOf(load) !== "essential")

  // Групповые потребители делим по категории, секции (контактор или нет), уставке и этажу.
  const pools = new Map<string, PanelLoad[]>()
  for (const load of [...regular].sort((a, b) => num(a.sort) - num(b.sort))) {
    const item = catalogItem(load.kind)
    const dedicated = !item.category || num(load.phases) === 3 || load.own_rcd || num(load.rating) > 0
    if (dedicated) {
      lines.push(makeLine([load], load.name))
      continue
    }
    const floor = options.perFloor ? (room(load.room)?.floor ?? "") : ""
    const key = [item.category, sectionOf(load), leakOf(load, item), floor].join("|")
    pools.set(key, [...(pools.get(key) ?? []), load])
  }

  for (const [key, pool] of pools) {
    const category = key.split("|")[0] as GroupCategory
    const setting = options.grouping[category]
    const capacity = Math.max(...pool.map((load) => catalogItem(load.kind).rating)) // А на линию
    const loadCurrent = (load: PanelLoad) => current(num(load.power_kw), 1) * tpl.loadFactor
    const fits = (bin: PanelLoad[], load: PanelLoad) => bin.reduce((sum, item) => sum + loadCurrent(item), 0) + loadCurrent(load) <= capacity

    let bins: PanelLoad[][] = []
    if (setting === "max") {
      bins = pool.map((load) => [load])
    } else if (setting === "rooms") {
      const byRoom = new Map<string, PanelLoad[]>()
      pool.forEach((load) => byRoom.set(load.room, [...(byRoom.get(load.room) ?? []), load]))
      for (const items of byRoom.values()) {
        const roomBins: PanelLoad[][] = []
        for (const load of items) {
          const bin = roomBins.find((candidate) => fits(candidate, load))
          if (bin) bin.push(load)
          else roomBins.push([load])
        }
        bins.push(...roomBins)
      }
    } else {
      // N автоматов на категорию: мощные первыми, каждый на самый свободный. Не помещается — ещё автомат.
      bins = Array.from({ length: Math.min(Number(setting), pool.length) }, () => [] as PanelLoad[])
      for (const load of [...pool].sort((a, b) => num(b.power_kw) - num(a.power_kw))) {
        const candidates = bins.filter((bin) => fits(bin, load))
        const bin = candidates.sort(
          (a, b) => a.reduce((sum, item) => sum + loadCurrent(item), 0) - b.reduce((sum, item) => sum + loadCurrent(item), 0),
        )[0]
        if (bin) bin.push(load)
        else bins.push([load])
      }
      if (bins.length > Number(setting)) {
        warnings.push(`${GROUP_LABELS[category]}: по току нужно ${bins.length} автомата вместо ${setting}.`)
      }
      bins = bins.filter((bin) => bin.length > 0)
    }
    bins.forEach((bin, index) => {
      const roomNames = [...new Set(bin.map((load) => room(load.room)?.name).filter(Boolean))]
      const label = GROUP_LABELS[category]
      const title =
        roomNames.length > 0 && roomNames.length <= 2
          ? `${label}: ${roomNames.join(", ")}`
          : `${label} ${bins.length > 1 ? index + 1 : ""}`.trim()
      lines.push(makeLine(bin, title))
    })
  }

  const essentialLine = essentialLoads.length > 0 ? makeLine(essentialLoads, "Неотключаемая группа") : null

  // --- 4. Фазы ---
  const allLines = [...lines, ...(essentialLine ? [essentialLine] : [])]
  const phaseCurrent: Record<Phase, number> = { L1: 0, L2: 0, L3: 0 }
  if (threePhase) {
    for (const line of allLines.filter((item) => item.phases === 3)) PHASES.forEach((phase) => (phaseCurrent[phase] += line.current))
    for (const line of allLines.filter((item) => item.phases === 1).sort((a, b) => b.current - a.current)) {
      const phase = PHASES.reduce((best, next) => (phaseCurrent[next] < phaseCurrent[best] ? next : best), "L1" as Phase)
      phaseCurrent[phase] += line.current
      line.phase = phase
    }
  } else {
    for (const line of allLines) phaseCurrent.L1 += line.current
  }
  const demand = Math.max(...PHASES.map((phase) => phaseCurrent[phase])) * num(panel.demand_factor || 0.8)

  // --- 1. Вводные устройства ---
  const make = (kind: DeviceKind, fields: Partial<NewDevice>): NewDevice => ({
    id: newId(),
    panel: panel.id,
    parent: "",
    kind,
    label: "",
    name: "",
    model: "",
    poles: deviceTemplate(kind).poles,
    width: deviceTemplate(kind).width,
    rating: 0,
    curve: "",
    leak_ma: 0,
    power_kw: 0,
    load_phases: threePhase ? 3 : 1,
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

  const biggest = Math.max(0, ...allLines.map((line) => line.rating))
  const step = BREAKER_RATINGS.find((rating) => rating > biggest) ?? biggest
  const need = nextRating(Math.max(demand, step, 16))
  const inputRating = num(panel.input_rating) || need
  if (num(panel.input_rating) && need > num(panel.input_rating)) {
    warnings.push(`По нагрузке нужен ввод не меньше ${need} А, а задан ${num(panel.input_rating)} А.`)
  }

  const head: NewDevice[] = []
  let feed = ""
  const chain = (device: NewDevice) => {
    device.parent = feed
    head.push(device)
    feed = device.id
    return device
  }
  if (options.loadSwitch) {
    chain(make("switch", { name: "Выключатель нагрузки", poles: threePhase ? 4 : 2, width: threePhase ? 4 : 2, rating: RCD_RATINGS.find((r) => r >= inputRating) ?? inputRating }))
  }
  if (options.ats) {
    const phaseN = options.ats === "phase_n"
    chain(
      make("switch", {
        name: "Реверсивный переключатель",
        model: phaseN ? "Реверсивный переключатель 1-0-2, фазы + нейтраль" : "Реверсивный переключатель 1-0-2, общая нейтраль",
        poles: threePhase ? (phaseN ? 4 : 3) : phaseN ? 2 : 1,
        width: threePhase ? (phaseN ? 4 : 3) : phaseN ? 2 : 1,
        rating: RCD_RATINGS.find((r) => r >= inputRating) ?? inputRating,
      }),
    )
  }
  if (options.meter) {
    chain(make("meter", { name: "Счётчик", model: threePhase ? "Счётчик трёхфазный" : "Счётчик однофазный", poles: threePhase ? 4 : 2, width: threePhase ? 7 : 6 }))
  }
  if (options.inputBreaker) {
    const poles = threePhase ? (options.inputPoles === "3P+N" ? 4 : 3) : 2
    chain(make("breaker", { name: "Ввод", poles, width: poles, rating: inputRating, curve: "C" }))
  }
  const inputId = feed
  if (options.spd) {
    head.push(make("spd", { name: "УЗИП", parent: inputId, model: "УЗИП класса II", poles: threePhase ? 4 : 2, width: threePhase ? 4 : 2 }))
  }

  // Реле напряжения: три однофазных — у каждой фазы свой «вход» дальше.
  const phaseFeed: Record<Phase, string> = { L1: "", L2: "", L3: "" }
  if (options.relay === "three" && threePhase) {
    for (const phase of PHASES) {
      const relay = make("relay", { name: `Реле напряжения ${phase}`, parent: feed, phase, poles: 1, width: 2, load_phases: 1, model: "Реле напряжения однофазное" })
      head.push(relay)
      phaseFeed[phase] = relay.id
    }
  } else if (options.relay === "one3" && threePhase) {
    chain(make("relay", { name: "Реле напряжения", poles: 3, width: 4, model: "Реле напряжения трёхфазное" }))
  } else if (options.relay) {
    chain(make("relay", { name: "Реле напряжения", poles: threePhase ? 3 : 1, width: threePhase ? 4 : 2, model: threePhase ? "Реле напряжения трёхфазное" : "Реле напряжения однофазное" }))
  }
  if (options.fireRcd) {
    const fire = make("rcd", {
      name: "УЗО противопожарное",
      poles: threePhase ? 4 : 2,
      width: threePhase ? 4 : 2,
      rating: RCD_RATINGS.find((r) => r >= inputRating) ?? inputRating,
      leak_ma: 300,
      model: `УЗО противопожарное ${threePhase ? "4P" : "2P"} 300 мА, тип A`,
    })
    if (!phaseFeed.L1) chain(fire)
    else {
      // После трёх однофазных реле противопожарное УЗО ставим перед ними.
      fire.parent = feed
      head.splice(head.findIndex((device) => device.id === phaseFeed.L1), 0, fire)
      PHASES.forEach((phase) => {
        const relay = head.find((device) => device.id === phaseFeed[phase])!
        relay.parent = fire.id
      })
    }
  }
  if (options.afdd) {
    chain(make("custom", { name: "УЗДП", model: "УЗДП (УЗИс)", poles: 2, width: 2, load_phases: 1 }))
  }
  const feedFor = (phase: Phase | "") => (phase && phaseFeed[phase] ? phaseFeed[phase] : feed)
  if (!head.length) warnings.push("Вводные устройства выключены: группы будут питаться ни от чего.")

  // --- 5. Группы ---
  const blocks: NewDevice[][] = [head]
  const loadDevice = new Map<string, string>()
  let rcdCount = 0

  const breakerFor = (line: Line, parent: string, kind: "breaker" | "rcbo" = "breaker") => {
    const three = line.phases === 3
    const device = make(kind, {
      parent,
      name: line.title,
      poles: three ? (kind === "rcbo" ? 4 : 3) : kind === "rcbo" ? 2 : 1,
      width: three ? (kind === "rcbo" ? 4 : 3) : kind === "rcbo" ? 2 : 1,
      rating: line.rating,
      curve: line.curve,
      leak_ma: kind === "rcbo" ? line.leak || 30 : 0,
      load_phases: line.phases,
      load_kind: line.loadKind,
      phase: line.phase,
    })
    line.loads.forEach((load) => loadDevice.set(load.id, device.id))
    return device
  }

  // Неотключаемая группа: дифавтомат прямо от ввода, мимо контактора.
  if (options.essential) {
    if (essentialLine) blocks.push([breakerFor(essentialLine, feedFor(essentialLine.phase), "rcbo")])
    else blocks.push([make("rcbo", { name: "Неотключаемая группа", parent: feed, rating: 16, curve: "C", leak_ma: 30, poles: 2, width: 2, load_phases: 1 })])
    rcdCount++
  }

  // Контактор: линии, отмеченные «через контактор», питаются от него.
  let contactor: NewDevice | null = null
  if (options.contactor) {
    contactor = make("contactor", { name: "Контактор (мастер-выключатель)", parent: feed, poles: threePhase ? 4 : 2, width: threePhase ? 3 : 2, rating: 25 })
  }

  const groupLines = (section: Line["section"], parentFor: (phase: Phase | "") => string) => {
    const result: NewDevice[][] = []
    const sectionLines = lines.filter((line) => line.section === section)
    const protectedLines = sectionLines.filter((line) => line.leak > 0)
    const openLines = sectionLines.filter((line) => line.leak === 0)

    for (const line of protectedLines) {
      // Дифавтомат: везде по настройке или для линии с «отдельным УЗО» в однофазной сети.
      if (options.rcboEverywhere || (line.ownRcd && line.phases === 1)) {
        result.push([breakerFor(line, parentFor(line.phase), "rcbo")])
        rcdCount++
      } else if (line.ownRcd || line.phases === 3) {
        const rcd = make("rcd", {
          parent: parentFor(line.phase),
          name: line.title,
          poles: line.phases === 3 ? 4 : 2,
          width: line.phases === 3 ? 4 : 2,
          rating: RCD_RATINGS.find((r) => r >= line.rating) ?? line.rating,
          leak_ma: line.leak,
          phase: line.phase,
          load_phases: line.phases,
        })
        result.push([rcd, breakerFor(line, rcd.id)])
        rcdCount++
      }
    }
    // Остальные однофазные — группами по уставке, фазе и (при поэтажных УЗО) этажу.
    const singles = protectedLines
      .filter((line) => !options.rcboEverywhere && !line.ownRcd && line.phases === 1)
      .sort((a, b) => b.rating - a.rating)
    const groups: { leak: number; phase: Phase | ""; floor: string; lines: Line[] }[] = []
    for (const line of singles) {
      const floor = options.floorRcd ? line.floor : ""
      const group = groups.find((candidate) => {
        if (candidate.leak !== line.leak || candidate.phase !== line.phase || candidate.floor !== floor || candidate.lines.length >= 6) return false
        const ratingSum = candidate.lines.reduce((sum, item) => sum + item.rating, 0) + line.rating
        const leakSum = candidate.lines.reduce((sum, item) => sum + item.leakage, 0) + line.leakage
        return ratingSum * 0.8 <= 63 && leakSum <= line.leak / 3
      })
      if (group) group.lines.push(line)
      else groups.push({ leak: line.leak, phase: line.phase, floor, lines: [line] })
    }
    for (const group of groups) {
      const ratingSum = group.lines.reduce((sum, item) => sum + item.rating, 0)
      const need = Math.max(ratingSum * 0.8, ...group.lines.map((item) => item.rating))
      rcdCount++
      const rcd = make("rcd", {
        parent: parentFor(group.phase),
        name: `Группа ${rcdCount}${group.phase ? ` (${group.phase})` : ""}${group.leak === 10 ? ", влажные зоны" : ""}`,
        poles: 2,
        width: 2,
        rating: RCD_RATINGS.find((r) => r >= need) ?? RCD_RATINGS[RCD_RATINGS.length - 1],
        leak_ma: group.leak,
        phase: group.phase,
        load_phases: 1,
      })
      result.push([rcd, ...group.lines.map((line) => breakerFor(line, rcd.id))])
    }
    const open = openLines.map((line) => breakerFor(line, parentFor(line.phase)))
    for (let i = 0; i < open.length; i += 6) result.push(open.slice(i, i + 6))
    return result
  }

  blocks.push(...groupLines("normal", feedFor))
  if (contactor) {
    const contactorGroups = groupLines("contactor", () => contactor!.id)
    blocks.push([contactor], ...contactorGroups)
  }

  // Распределение и прочее.
  const tail: NewDevice[] = []
  if (options.crossblock) {
    const clamps = Number(options.crossblock)
    tail.push(make("terminal", { name: `Кросс-модуль, ${clamps} зажимов`, model: `Кросс-модуль 4 полюса, ${clamps} зажимов`, poles: 4, width: clamps <= 7 ? 2 : clamps <= 11 ? 3 : 4, parent: inputId }))
  }
  if (options.dinSocket) {
    tail.push(make("custom", { name: "Розетка на DIN-рейку", model: "Розетка на DIN-рейку", width: 3, parent: feed, load_phases: 1 }))
  }
  if (tail.length) blocks.push(tail)

  // --- 6. Раскладка по рейкам ---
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
  for (const block of blocks.filter((item) => item.length > 0)) {
    const blockWidth = block.reduce((sum, device) => sum + device.width, 0)
    if (used > 0 && used + blockWidth > width && blockWidth <= width) {
      row++
      used = 0
    }
    block.forEach(place)
  }

  // Обозначения по порядку на рейках.
  const devices = blocks.flat()
  const counters = new Map<string, number>()
  for (const device of [...devices].sort((a, b) => a.rail_row - b.rail_row || a.sort - b.sort)) {
    const prefix = deviceTemplate(device.kind).prefix
    if (!prefix) continue
    const n = (counters.get(prefix) ?? 0) + 1
    counters.set(prefix, n)
    device.label = `${prefix}${n}`
  }

  return {
    devices,
    loadDevice,
    rows: row + 1,
    lines: allLines.length,
    rcds: rcdCount,
    inputRating,
    demand,
    warnings,
  }
}
