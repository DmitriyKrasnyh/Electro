import type { Directories } from "./data"
import { nameById } from "./format"
import { deviceDescription, devicesInRow, effectivePhase, loadCurrent, loadsOf, num, specRows, suggestEnclosure, template } from "./panelCalc"
import type { CableLine, Panel, PanelDevice, PanelLoad, ProjectObject } from "../types"

// Спецификация с ценами по категориям (см. components/PanelSpec.tsx).
export interface PricedSpec {
  list: { title: string; rows: { description: string; count: number; labels: string[]; min: number; max: number }[] }[]
  enclosureRow: { description: string; min: number; max: number }
  grand: { min: number; max: number }
  hasPrices: boolean
}

// Выгрузка щита в Excel: лист «Аппараты» для закупки и лист «Группы» с кабелями.
// Библиотека большая, поэтому загружается только при нажатии «Скачать».

const thin = { style: "thin" as const }
const BORDER = { top: thin, left: thin, bottom: thin, right: thin }

export async function downloadPanelSpec(
  panel: Panel,
  devices: PanelDevice[],
  cableLines: CableLine[],
  directories: Directories,
  object: ProjectObject | null,
  loads: PanelLoad[] = [],
  priced?: PricedSpec,
) {
  const { default: ExcelJS } = await import("exceljs")
  const workbook = new ExcelJS.Workbook()
  workbook.creator = "Электромонтаж"
  const title = [object?.name, `Щит ${panel.name}`].filter(Boolean).join(". ")
  const lines = new Map(cableLines.map((line) => [line.id, line]))

  // --- Аппараты ---
  const spec = workbook.addWorksheet("Аппараты", { pageSetup: { paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 } })
  spec.columns = [6, 60, 10, 10, 30].map((width) => ({ width }))
  spec.addRow([title]).font = { bold: true, size: 12 }
  spec.addRow(["Черновик подбора. Перед закупкой проверяет человек с допуском."]).font = { italic: true }
  spec.addRow([])
  if (priced && priced.hasPrices) {
    spec.columns = [6, 60, 10, 14, 14, 16, 16, 30].map((width) => ({ width }))
    spec.addRow(["№", "Наименование", "Кол-во", "Цена от, ₽", "Цена до, ₽", "Сумма от, ₽", "Сумма до, ₽", "Обозначения"]).font = { bold: true }
    let n = 0
    for (const category of priced.list) {
      spec.addRow(["", category.title.toUpperCase()]).font = { bold: true }
      for (const row of category.rows) {
        n++
        spec.addRow([n, row.description, row.count, row.min, row.max, row.min * row.count, row.max * row.count, row.labels.join(", ")])
      }
    }
    spec.addRow([n + 1, priced.enclosureRow.description, 1, "", "", priced.enclosureRow.min, priced.enclosureRow.max, ""])
    spec.addRow(["", "Итого, ориентировочно", "", "", "", priced.grand.min, priced.grand.max, ""]).font = { bold: true }
  } else {
    const head = spec.addRow(["№", "Наименование", "Кол-во", "Модулей", "Обозначения"])
    head.font = { bold: true }
    const rows = specRows(devices)
    rows.forEach((row, index) => spec.addRow([index + 1, row.description, row.count, row.width * row.count, row.labels.join(", ")]))
    const enclosure = suggestEnclosure(devices)
    spec.addRow([rows.length + 1, `Корпус щита на ${enclosure.enclosure} модулей (занято ${enclosure.modules}, с запасом ${enclosure.withReserve})`, 1, "", ""])
    spec.addRow([rows.length + 2, "Шина N, шина PE, DIN-рейки, маркировка", 1, "", ""])
  }
  borders(spec, 4)

  // --- Группы ---
  const groups = workbook.addWorksheet("Группы", {
    pageSetup: { orientation: "landscape", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
  })
  groups.columns = [10, 30, 34, 10, 8, 10, 10, 14, 26, 16, 28, 10, 12, 40].map((width) => ({ width }))
  groups.addRow([title]).font = { bold: true, size: 12 }
  groups.addRow([])
  const groupHead = groups.addRow([
    "Обозн.",
    "Назначение",
    "Аппарат",
    "Питается от",
    "Фаза",
    "P, кВт",
    "I, А",
    "Кабель",
    "Марка, жилы",
    "Длина, м",
    "Куда",
    "Проведён",
    "Собрано",
    "Потребители",
  ])
  groupHead.font = { bold: true }
  groupHead.alignment = { wrapText: true, vertical: "middle" }
  const byId = new Map(devices.map((device) => [device.id, device]))
  const maxRow = Math.max(num(panel.rail_rows) - 1, ...devices.map((device) => num(device.rail_row)))
  for (let row = 0; row <= maxRow; row++) {
    for (const device of devicesInRow(devices, row)) {
      if (device.kind === "blank") continue
      const line = device.cable_line ? lines.get(device.cable_line) : undefined
      const power = num(device.power_kw)
      groups.addRow([
        device.label || template(device.kind).prefix,
        device.name,
        deviceDescription(device),
        device.parent ? byId.get(device.parent)?.label ?? "" : "ввод",
        num(device.load_phases) === 3 || num(device.poles) >= 3 ? "L1-L3" : effectivePhase(device, devices),
        power || "",
        power ? Number(loadCurrent(power, num(device.load_phases)).toFixed(1)) : "",
        line?.marking ?? "",
        line ? `${line.laid_brand || line.cable_brand} ${line.cores}` : "",
        line && num(line.design_length) ? num(line.design_length) : "",
        line ? line.to_point || nameById(directories.rooms, line.room) : "",
        line?.laid_at ? "да" : line ? "нет" : "",
        device.assembled_at ? "да" : "",
        loadsOf(device.id, loads)
          .map((load) => `${load.name} ${num(load.power_kw)} кВт${load.room ? `, ${nameById(directories.rooms, load.room)}` : ""}`)
          .join("; "),
      ])
    }
  }
  borders(groups, 3)

  const buffer = await workbook.xlsx.writeBuffer()
  const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" })
  const url = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = url
  link.download = `Щит ${panel.name.replace(/[\\/:*?"<>|]/g, "_")}.xlsx`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

// Рамки у таблицы, начиная со строки заголовка.
function borders(sheet: import("exceljs").Worksheet, fromRow: number) {
  for (let r = fromRow; r <= sheet.rowCount; r++) {
    sheet.getRow(r).eachCell({ includeEmpty: true }, (cell) => {
      cell.border = BORDER
      cell.alignment = { ...cell.alignment, wrapText: true, vertical: "top" }
    })
  }
}
