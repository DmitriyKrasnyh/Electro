import { nameById } from "../lib/format"
import { deviceShortText, devicesInRow, num, template } from "../lib/panelCalc"
import type { Directories } from "../lib/data"
import type { CableLine, Panel, PanelDevice, Phase } from "../types"

// Рисунок щита: корпус, DIN-рейки с аппаратами и отходящие кабели.
// Кабель от аппарата уходит вниз в кабельный канал под рядом, затем вправо из щита
// к подписи: маркировка, марка и сечение, куда идёт. Зелёный — проведён, серый — ещё нет.

const M = 40 // ширина модуля, px (18 мм в жизни)
const DEVICE_H = 110
const ROW_GAP = 22 // от верха ряда до аппарата
const TRACK = 18 // шаг кабелей в канале
const PAD = 24
const LABEL_W = 360

export const PHASE_COLORS: Record<Phase, string> = { L1: "#ca8a04", L2: "#15803d", L3: "#b91c1c" }

const KIND_FILL: Record<string, string> = {
  breaker: "#ffffff",
  rcbo: "#eff6ff",
  rcd: "#eff6ff",
  switch: "#fef2f2",
  contactor: "#f5f3ff",
  relay: "#f5f3ff",
  spd: "#fff7ed",
  meter: "#f0fdf4",
  psu: "#f0fdf4",
  terminal: "#f3f4f6",
  blank: "#e5e7eb",
  custom: "#ffffff",
}

interface PanelDrawingProps {
  panel: Panel
  devices: PanelDevice[]
  cableLines: CableLine[]
  directories: Directories
  selected?: string
  onSelect?: (deviceId: string) => void
}

export function PanelDrawing({ panel, devices, cableLines, directories, selected, onSelect }: PanelDrawingProps) {
  const rows = Math.max(num(panel.rail_rows), 1, ...devices.map((device) => num(device.rail_row) + 1))
  const railModules = Math.max(num(panel.rail_modules), 4)
  const lines = new Map(cableLines.map((line) => [line.id, line]))
  const hasChildren = new Set(devices.map((device) => device.parent).filter(Boolean))

  // Что выходит из каждого ряда: кабели и аппараты-группы без кабеля.
  const layout = Array.from({ length: rows }, (_, row) => {
    const inRow = devicesInRow(devices, row)
    let x = 0
    const placed = inRow.map((device) => {
      const item = { device, x, width: Math.max(num(device.width), 0.5) }
      x += item.width
      return item
    })
    const outgoing = placed.filter(
      ({ device }) =>
        device.cable_line || (template(device.kind).protective && device.parent && !hasChildren.has(device.id)),
    )
    return { row, placed, outgoing, used: x }
  })

  const innerW = railModules * M
  const enclosureW = innerW + PAD * 2
  let y = PAD
  const rowsGeom = layout.map((row) => {
    const top = y
    const channel = Math.max(24, row.outgoing.length * TRACK + 14)
    y += ROW_GAP + DEVICE_H + channel
    return { ...row, top, channelTop: top + ROW_GAP + DEVICE_H }
  })
  const enclosureH = y + PAD / 2
  const width = enclosureW + LABEL_W
  const height = enclosureH + 20

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={`Щит ${panel.name}`}
      className="block select-none"
      style={{ fontFamily: "system-ui, sans-serif" }}
    >
      <rect x={1} y={1} width={enclosureW - 2} height={enclosureH - 2} fill="#f9fafb" stroke="#111827" strokeWidth={3} />
      <text x={PAD} y={16} fontSize={13} fontWeight={700} fill="#111827">
        {panel.name}
      </text>

      {rowsGeom.map(({ row, placed, outgoing, used, top, channelTop }) => {
        const railY = top + ROW_GAP + DEVICE_H / 2
        return (
          <g key={row}>
            {/* DIN-рейка */}
            <rect x={PAD - 6} y={railY - 9} width={innerW + 12} height={18} fill="#d1d5db" stroke="#9ca3af" />
            <text x={PAD - 4} y={top + ROW_GAP - 6} fontSize={11} fill="#6b7280">
              Ряд {row + 1}
              {used > railModules ? ` — не помещается: ${used} из ${railModules} мод.` : ` · ${used} из ${railModules} мод.`}
            </text>

            {placed.map(({ device, x, width: w }) => {
              const left = PAD + x * M
              const deviceTop = top + ROW_GAP
              const overflow = x + w > railModules
              const isSelected = device.id === selected
              const phase = device.phase as Phase | ""
              return (
                <g
                  key={device.id}
                  role={onSelect ? "button" : undefined}
                  tabIndex={onSelect ? 0 : undefined}
                  aria-label={`${device.label || template(device.kind).title} ${device.name}`}
                  onClick={() => onSelect?.(device.id)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") onSelect?.(device.id)
                  }}
                  style={{ cursor: onSelect ? "pointer" : "default" }}
                >
                  <title>{[device.label, device.name, deviceShortText(device)].filter(Boolean).join(" · ")}</title>
                  <rect
                    x={left + 1}
                    y={deviceTop}
                    width={w * M - 2}
                    height={DEVICE_H}
                    fill={KIND_FILL[device.kind] ?? "#fff"}
                    stroke={overflow ? "#dc2626" : isSelected ? "#1d4ed8" : "#374151"}
                    strokeWidth={isSelected || overflow ? 4 : 1.5}
                    strokeDasharray={device.kind === "blank" ? "4 3" : undefined}
                  />
                  {device.kind !== "blank" && (
                    <>
                      <text x={left + (w * M) / 2} y={deviceTop + 16} fontSize={11} fontWeight={700} textAnchor="middle" fill="#111827">
                        {device.label}
                      </text>
                      {/* Рычажок */}
                      <rect
                        x={left + (w * M) / 2 - 7}
                        y={deviceTop + 34}
                        width={14}
                        height={26}
                        fill={device.assembled_at ? "#15803d" : "#374151"}
                        rx={2}
                      />
                      <text x={left + (w * M) / 2} y={deviceTop + 78} fontSize={11} textAnchor="middle" fill="#111827">
                        {deviceShortText(device).slice(0, Math.max(3, Math.floor((w * M) / 7)))}
                      </text>
                      {num(device.leak_ma) > 0 && (
                        <text x={left + (w * M) / 2} y={deviceTop + 92} fontSize={10} textAnchor="middle" fill="#1d4ed8">
                          {num(device.leak_ma)} мА
                        </text>
                      )}
                      {phase && (
                        <rect x={left + 4} y={deviceTop + DEVICE_H - 10} width={w * M - 10} height={6} fill={PHASE_COLORS[phase]} />
                      )}
                      {device.assembled_at && (
                        <text x={left + w * M - 6} y={deviceTop + 28} fontSize={13} textAnchor="end" fill="#15803d" fontWeight={700}>
                          ✓
                        </text>
                      )}
                    </>
                  )}
                </g>
              )
            })}

            {/* Отходящие кабели: вниз в канал, вправо из щита к подписи */}
            {outgoing.map(({ device, x, width: w }, index) => {
              const fromX = PAD + (x + w / 2) * M
              const trackY = channelTop + 12 + index * TRACK
              const line = device.cable_line ? lines.get(device.cable_line) : undefined
              const laid = Boolean(line?.laid_at)
              const color = !line ? "#dc2626" : laid ? "#15803d" : "#6b7280"
              const text = line
                ? [
                    line.marking,
                    [line.laid_brand || line.cable_brand, line.cores].filter(Boolean).join(" "),
                    line.to_point || nameById(directories.rooms, line.room),
                    num(line.design_length) ? `${num(line.design_length)} м` : "",
                  ]
                    .filter(Boolean)
                    .join(" · ")
                : `${device.label}${device.name ? ` (${device.name})` : ""}: кабель не назначен`
              return (
                <g key={device.id} onClick={() => onSelect?.(device.id)} style={{ cursor: onSelect ? "pointer" : "default" }}>
                  <polyline
                    points={`${fromX},${top + ROW_GAP + DEVICE_H} ${fromX},${trackY} ${enclosureW + 8},${trackY}`}
                    fill="none"
                    stroke={color}
                    strokeWidth={device.id === selected ? 4 : 2.5}
                    strokeDasharray={line && !laid ? "6 4" : !line ? "2 4" : undefined}
                  />
                  <circle cx={fromX} cy={top + ROW_GAP + DEVICE_H} r={3} fill={color} />
                  <text x={enclosureW + 14} y={trackY + 4} fontSize={12} fill={color} fontWeight={device.id === selected ? 700 : 400}>
                    {text.length > 52 ? `${text.slice(0, 51)}…` : text}
                  </text>
                </g>
              )
            })}
          </g>
        )
      })}
    </svg>
  )
}
