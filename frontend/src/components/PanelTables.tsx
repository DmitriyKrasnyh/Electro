import type { Directories } from "../lib/data"
import { nameById } from "../lib/format"
import { PHASES, devicesInRow, effectivePhase, loadCurrent, loadsOf, num, panelVoltage, template } from "../lib/panelCalc"
import type { CableLine, Panel, PanelDevice, PanelLoad, Phase } from "../types"

// Таблицы щита: нумерованный список отходящих линий и нагрузка по фазам.
// devices — с подставленной нагрузкой (withLoads).

// Отходящие линии: защитные аппараты, от которых никто не питается, по порядку на рейках.
export function outgoingLines(panel: Panel, devices: PanelDevice[]): PanelDevice[] {
  const rows = Math.max(num(panel.rail_rows), 1, ...devices.map((device) => num(device.rail_row) + 1))
  const feeding = new Set(devices.map((device) => device.parent).filter(Boolean))
  return Array.from({ length: rows }, (_, row) => devicesInRow(devices, row))
    .flat()
    .filter((device) => template(device.kind).protective && device.kind !== "rcd" && device.parent && !feeding.has(device.id))
}

const kw = (value: number) => (Math.round(value * 100) / 100).toLocaleString("ru-RU")

export function LinesList({
  panel,
  devices,
  loads,
  cableLines,
  directories,
}: {
  panel: Panel
  devices: PanelDevice[]
  loads: PanelLoad[]
  cableLines: CableLine[]
  directories: Directories
}) {
  const lines = new Map(cableLines.map((line) => [line.id, line]))
  const items = outgoingLines(panel, devices)
  if (items.length === 0) return <p className="text-gray-700">Отходящих линий пока нет.</p>
  return (
    <ol className="space-y-1.5 text-base leading-snug">
      {items.map((device, index) => {
        const attached = loadsOf(device.id, loads)
        const line = device.cable_line ? lines.get(device.cable_line) : undefined
        const phase = num(device.load_phases) === 3 || num(device.poles) >= 3 ? "L1–L3" : effectivePhase(device, devices)
        return (
          <li key={device.id} className="flex gap-2 border-b border-gray-200 pb-1.5">
            <span className="w-7 shrink-0 text-right font-bold tabular-nums">{index + 1}.</span>
            <span className="min-w-0 flex-1 break-words">
              <b>
                {device.label} {device.curve}
                {num(device.rating) || ""}
              </b>
              {phase && ` · ${phase}`}
              {num(device.leak_ma) > 0 && ` · ${num(device.leak_ma)} мА`}
              {device.name && ` — ${device.name}`}
              {num(device.power_kw) > 0 && `, ${kw(num(device.power_kw))} кВт`}
              {attached.length > 0 && (
                <span className="block text-gray-700">
                  {attached
                    .map((load) => `${load.name} ${kw(num(load.power_kw))} кВт${load.room ? ` (${nameById(directories.rooms, load.room)})` : ""}`)
                    .join("; ")}
                </span>
              )}
              {line && (
                <span className="block text-gray-700">
                  Кабель {line.marking}: {line.laid_brand || line.cable_brand} {line.cores}
                  {num(line.design_length) ? `, ${num(line.design_length)} м` : ""}
                </span>
              )}
            </span>
          </li>
        )
      })}
    </ol>
  )
}

// Нагрузка по фазам: каждая линия в своей колонке, внизу итог. Трёхфазная — поровну на три фазы.
export function PhaseTable({ panel, devices }: { panel: Panel; devices: PanelDevice[] }) {
  if (num(panel.phases) !== 3) return null
  const voltage = panelVoltage(panel)
  const rows = outgoingLines(panel, devices).filter((device) => num(device.power_kw) > 0)
  if (rows.length === 0) return null
  const totals: Record<Phase, number> = { L1: 0, L2: 0, L3: 0 }
  const cells = rows.map((device) => {
    const power = num(device.power_kw)
    const values: Record<Phase, number> = { L1: 0, L2: 0, L3: 0 }
    if (num(device.load_phases) === 3) PHASES.forEach((phase) => (values[phase] = power / 3))
    else values[(effectivePhase(device, devices) || "L1") as Phase] = power
    PHASES.forEach((phase) => (totals[phase] += values[phase]))
    return { device, values }
  })
  const current = (value: number) => loadCurrent(value, 1, voltage)
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-base">
        <thead>
          <tr className="text-left">
            <th className="border-b-2 border-gray-300 py-1 pr-2">Линия</th>
            {PHASES.map((phase) => (
              <th key={phase} className="border-b-2 border-gray-300 px-2 py-1 text-right">
                {phase}, кВт
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {cells.map(({ device, values }) => (
            <tr key={device.id}>
              <td className="border-b border-gray-100 py-1 pr-2">
                <b>{device.label}</b> {device.name}
              </td>
              {PHASES.map((phase) => (
                <td key={phase} className="border-b border-gray-100 px-2 py-1 text-right tabular-nums">
                  {values[phase] ? kw(values[phase]) : "—"}
                </td>
              ))}
            </tr>
          ))}
          <tr className="font-bold">
            <td className="py-1 pr-2">Итого, кВт (А)</td>
            {PHASES.map((phase) => (
              <td key={phase} className="px-2 py-1 text-right tabular-nums">
                {kw(totals[phase])} ({current(totals[phase]).toFixed(1).replace(".", ",")})
              </td>
            ))}
          </tr>
        </tbody>
      </table>
    </div>
  )
}
