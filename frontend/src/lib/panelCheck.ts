import { catalogItem } from "./loadCatalog"
import {
  PHASES,
  leakage,
  loadCurrent,
  loadFactor,
  panelVoltage,
  maxRatingForSection,
  num,
  phaseLoads,
  rcdOf,
  rowWidth,
  sectionFromCores,
  suggestInput,
  template,
} from "./panelCalc"
import type { CableLine, Panel, PanelDevice, PanelLoad } from "../types"

// Проверка щита «на лету»: что стоит поправить. Не запрещает, а подсказывает:
// решение остаётся за человеком с допуском.

export interface Issue {
  level: "error" | "warning" | "info"
  text: string
  deviceId?: string
}

// devices — с подставленной нагрузкой (withLoads).
export function checkPanel(panel: Panel, devices: PanelDevice[], loads: PanelLoad[], cableLines: CableLine[]): Issue[] {
  const issues: Issue[] = []
  const lines = new Map(cableLines.map((line) => [line.id, line]))
  const name = (device: PanelDevice) => device.label || template(device.kind).title
  const factor = loadFactor(panel)

  for (const device of devices) {
    const rating = num(device.rating)
    const power = num(device.power_kw)
    const current = loadCurrent(power, num(device.load_phases), panelVoltage(panel)) * factor
    const isBreaker = device.kind === "breaker" || device.kind === "rcbo"

    // Автомат перегружен потребителями.
    if (isBreaker && rating > 0 && current > rating) {
      issues.push({ level: "error", deviceId: device.id, text: `${name(device)}: расчётный ток ${current.toFixed(1).replace(".", ",")} А${factor < 1 ? " (нагрузка вполовину по шаблону)" : ""} больше номинала ${rating} А.` })
    }
    // Трёхфазная нагрузка на однополюсном автомате.
    if (isBreaker && num(device.load_phases) === 3 && num(device.poles) < 3) {
      issues.push({ level: "error", deviceId: device.id, text: `${name(device)}: трёхфазная нагрузка, а автомат ${num(device.poles)}-полюсный.` })
    }
    // Кабель слабее автомата.
    const line = device.cable_line ? lines.get(device.cable_line) : undefined
    const section = line ? sectionFromCores(line.cores) : 0
    if (isBreaker && line && section > 0 && rating > maxRatingForSection(section)) {
      issues.push({
        level: "error",
        deviceId: device.id,
        text: `${name(device)}: кабель ${line.marking} сечением ${section.toLocaleString("ru-RU")} мм² слабее автомата ${rating} А.`,
      })
    }

    // УЗО: номинал и утечка.
    if ((device.kind === "rcd" || device.kind === "rcbo") && num(device.leak_ma) > 0) {
      const leak = leakage(device, devices, loads, factor)
      // Правило трети уставки нужно, чтобы не собирать под одним УЗО слишком много линий.
      // Одна линия под своим УЗО — обычная практика (плита, стиральная), её не отмечаем,
      // пока утечка не дошла до самой уставки.
      const protectedLines = device.kind === "rcbo" ? 1 : devices.filter((other) => other.parent === device.id && num(other.power_kw) > 0).length
      const limit = protectedLines > 1 ? num(device.leak_ma) / 3 : num(device.leak_ma)
      if (leak > limit) {
        issues.push({
          level: "warning",
          deviceId: device.id,
          text:
            protectedLines > 1
              ? `${name(device)}: естественная утечка около ${leak.toFixed(1).replace(".", ",")} мА — больше трети уставки (${limit.toFixed(1).replace(".", ",")} мА), возможны ложные срабатывания. Разделите группу.`
              : `${name(device)}: естественная утечка около ${leak.toFixed(1).replace(".", ",")} мА — не меньше уставки ${limit} мА, УЗО будет срабатывать.`,
        })
      }
    }
    if (device.kind === "rcd" && rating > 0) {
      const children = devices.filter((other) => other.parent === device.id && (other.kind === "breaker" || other.kind === "rcbo"))
      const sum = children.reduce((total, child) => total + num(child.rating), 0)
      // Автоматы ниже редко нагружены все сразу: берём 80 % суммы номиналов.
      if (sum * 0.8 > rating) {
        issues.push({ level: "warning", deviceId: device.id, text: `${name(device)}: под ним автоматы на ${sum} А, номинал УЗО ${rating} А мал.` })
      }
    }

    // Розетки и влажная зона без защиты от утечки.
    if (isBreaker && power > 0) {
      const attached = loads.filter((load) => load.device === device.id)
      const rcd = rcdOf(device, devices)
      const needs30 = device.load_kind === "sockets" || attached.some((load) => (catalogItem(load.kind).leak > 0 && catalogItem(load.kind).loadKind !== "lighting") || load.own_rcd)
      const wet = attached.some((load) => load.wet || num(load.leak_ma) === 10)
      if ((needs30 || wet) && !rcd) {
        issues.push({ level: "error", deviceId: device.id, text: `${name(device)}: ${wet ? "влажная зона" : device.load_kind === "sockets" ? "розетки" : "нагрузка"} без защиты от утечки. Нужно УЗО или дифавтомат.` })
      } else if (wet && rcd && num(rcd.leak_ma) > 10) {
        issues.push({ level: "warning", deviceId: device.id, text: `${name(device)}: влажная зона, а защита ${num(rcd.leak_ma)} мА. Лучше 10 мА.` })
      }
    }

    // Группа без кабеля.
    const isLeaf = !devices.some((other) => other.parent === device.id)
    if (isBreaker && device.parent && isLeaf && !device.cable_line) {
      issues.push({ level: "info", deviceId: device.id, text: `${name(device)}${device.name ? ` (${device.name})` : ""}: кабель не назначен.` })
    }
  }

  // Ряды.
  for (let row = 0; row < num(panel.rail_rows); row++) {
    const used = rowWidth(devices, row)
    if (used > num(panel.rail_modules)) {
      issues.push({ level: "error", text: `Ряд ${row + 1}: аппараты занимают ${used} модулей из ${num(panel.rail_modules)}.` })
    }
  }

  // Фазы.
  if (num(panel.phases) === 3) {
    const loadsByPhase = phaseLoads(panel, devices)
    const values = PHASES.map((phase) => loadsByPhase[phase])
    const max = Math.max(...values)
    const min = Math.min(...values)
    if (max > 1 && (max - min) / max > 0.15) {
      issues.push({ level: "warning", text: `Перекос фаз ${(((max - min) / max) * 100).toFixed(0)} %: нажмите «Распределить по фазам».` })
    }
  }

  // Вводной автомат.
  const input = devices.find((device) => !device.parent && template(device.kind).protective)
  const need = suggestInput(panel, devices).rating
  if (input && num(input.rating) && num(input.rating) < need) {
    issues.push({ level: "warning", deviceId: input.id, text: `Вводной ${name(input)} ${num(input.rating)} А: по нагрузке нужно не меньше ${need} А.` })
  }

  // Заданный номинал ввода меньше расчётного тока.
  const current = Math.max(...PHASES.map((phase) => phaseLoads(panel, devices)[phase])) * num(panel.demand_factor || 0.8)
  if (num(panel.input_rating) && current > num(panel.input_rating)) {
    issues.push({ level: "error", text: `Расчётный ток ${current.toFixed(1).replace(".", ",")} А больше номинала ввода ${num(panel.input_rating)} А из настроек щита.` })
  }

  // Потребители без автомата.
  const free = loads.filter((load) => !load.device || !devices.some((device) => device.id === load.device))
  if (free.length > 0) {
    issues.push({ level: "info", text: `Потребителей без автомата: ${free.length}. Подключите их или соберите щит автоматически.` })
  }

  // Ошибки сверху.
  const order = { error: 0, warning: 1, info: 2 }
  return issues.sort((a, b) => order[a.level] - order[b.level])
}

