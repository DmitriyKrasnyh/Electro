import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react"
import type { Directories } from "../lib/data"
import { nameById } from "../lib/format"
import { deviceShortText, devicesInRow, effectivePhase, loadCurrent, loadFactor, loadsOf, num, panelVoltage, template } from "../lib/panelCalc"
import type { CableLine, Panel, PanelDevice, PanelLoad, Phase } from "../types"

// Рисунок щита: корпус, DIN-рейки с аппаратами, соединения и отходящие кабели.
//
// Соединения рисуются сами по полю «Питается от»: от нижнего вывода питающего аппарата
// провод уходит в канал под его рядом, по левому краю щита поднимается или опускается
// к нужному ряду и гребёнкой над рядом заходит сверху в каждый аппарат группы.
// Цвет провода — фаза (L1 жёлтый, L2 зелёный, L3 красный), тёмный — несколько фаз.
//
// Кабели: от нижнего вывода вниз в канал, вправо из щита к подписи из кабельного журнала.
// Зелёный — проведён, серый пунктир — ещё нет, красный — кабель не назначен.
//
// Мышью аппарат можно перетащить на другое место или в другой ряд. На телефоне — стрелками
// в карточке аппарата (перетаскивание пальцем мешало бы прокрутке рисунка).

const M = 40 // ширина модуля, px (18 мм в жизни)
const DEVICE_H = 110
const LANE = 7 // шаг проводов в каналах
const TRACK = 18 // шаг кабелей
const LABEL_H = 16 // подпись ряда
const LABEL_W = 380

export const PHASE_COLORS: Record<Phase, string> = { L1: "#ca8a04", L2: "#15803d", L3: "#b91c1c" }
const MULTI = "#374151"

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

export type PhaseFilter = "" | Phase

interface PanelDrawingProps {
  panel: Panel
  devices: PanelDevice[] // с подставленной нагрузкой (withLoads)
  loads?: PanelLoad[]
  cableLines: CableLine[]
  directories: Directories
  selected?: string
  phaseFilter?: PhaseFilter
  onSelect?: (deviceId: string) => void
  onMove?: (deviceId: string, row: number, index: number) => void
  scale?: number // масштаб рисунка: на телефоне меньше, чтобы щит было видно целиком
}

export function PanelDrawing({
  panel,
  devices,
  loads = [],
  cableLines,
  directories,
  selected,
  phaseFilter = "",
  onSelect,
  onMove,
  scale = 1,
}: PanelDrawingProps) {
  const svgRef = useRef<SVGSVGElement>(null)
  const [drag, setDrag] = useState<{ id: string; pointerId: number; startX: number; startY: number; moving: boolean; x: number; y: number } | null>(null)
  const justDragged = useRef(false)

  const rows = Math.max(num(panel.rail_rows), 1, ...devices.map((device) => num(device.rail_row) + 1))
  const railModules = Math.max(num(panel.rail_modules), 4)
  const lines = new Map(cableLines.map((line) => [line.id, line]))
  const factor = loadFactor(panel)
  const byId = new Map(devices.map((device) => [device.id, device]))
  const parents = [...new Set(devices.map((device) => device.parent).filter((id) => id && byId.has(id)))]
  const hasChildren = new Set(parents)

  // Фаза аппарата для цвета: своя или питающего; многополюсный — несколько фаз.
  const phaseOf = (device: PanelDevice): Phase | "" =>
    num(device.poles) >= 3 || num(device.load_phases) === 3 ? "" : num(panel.phases) === 1 ? "L1" : effectivePhase(device, devices)
  const colorOf = (device: PanelDevice) => {
    const phase = phaseOf(device)
    return phase ? PHASE_COLORS[phase] : MULTI
  }
  // Фильтр фаз: что не относится к выбранной фазе, приглушаем.
  const dimmed = (device: PanelDevice) => {
    if (!phaseFilter) return false
    const phase = phaseOf(device)
    return phase !== "" && phase !== phaseFilter
  }

  // --- Раскладка ---
  const riserX = (k: number) => 12 + (parents.length - 1 - k) * LANE
  const padLeft = 24 + parents.length * LANE
  const innerW = railModules * M
  const enclosureW = padLeft + innerW + 24

  const layout = Array.from({ length: rows }, (_, row) => {
    const inRow = devicesInRow(devices, row)
    let x = 0
    const placed = inRow.map((device) => {
      const item = { device, x, width: Math.max(num(device.width), 0.5) }
      x += item.width
      return item
    })
    const outgoing = placed.filter(
      ({ device }) => device.cable_line || (template(device.kind).protective && device.parent && !hasChildren.has(device.id)),
    )
    const combParents = parents.filter((id) => placed.some(({ device }) => device.parent === id))
    // Шина нуля под УЗО, от которого питаются автоматы.
    const nBuses = placed.filter(({ device }) => device.kind === "rcd" && hasChildren.has(device.id))
    const exitParents = parents.filter((id) => placed.some(({ device }) => device.id === id))
    return { row, placed, outgoing, combParents, exitParents, nBuses, used: x }
  })

  let y = 28
  const geom = layout.map((row) => {
    const top = y
    const combH = row.combParents.length * LANE + 8
    const deviceTop = top + LABEL_H + combH
    const channelTop = deviceTop + DEVICE_H
    const nH = row.nBuses.length > 0 ? 14 : 0
    const exitH = nH + row.exitParents.length * LANE + 6
    const channelH = exitH + Math.max(14, row.outgoing.length * TRACK + 10)
    y = channelTop + channelH
    return { ...row, top, deviceTop, channelTop, exitH, nH }
  })
  const enclosureH = y + 8
  const width = enclosureW + LABEL_W
  const height = enclosureH + 12

  const xOf = new Map<string, { left: number; width: number; row: number }>()
  geom.forEach(({ row, placed }) => placed.forEach(({ device, x, width: w }) => xOf.set(device.id, { left: padLeft + x * M, width: w * M, row })))

  // --- Перетаскивание мышью ---
  function svgPoint(event: { clientX: number; clientY: number }) {
    const svg = svgRef.current
    const matrix = svg?.getScreenCTM()
    if (!svg || !matrix) return { x: 0, y: 0 }
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
    return { x: point.x, y: point.y }
  }

  function dropTarget(point: { x: number; y: number }, id: string) {
    const target = geom.find((row) => point.y >= row.top && point.y < row.channelTop + row.exitH + 20) ?? geom[geom.length - 1]
    const others = target.placed.filter(({ device }) => device.id !== id)
    const index = others.filter(({ x, width: w }) => padLeft + (x + w / 2) * M < point.x).length
    // Где показать метку вставки: после предыдущего аппарата (без учёта перетаскиваемого).
    let offset = 0
    for (let i = 0; i < index; i++) offset += others[i].width
    return { row: target.row, index, markX: padLeft + offset * M, markTop: target.deviceTop }
  }

  function handlePointerDown(event: ReactPointerEvent, device: PanelDevice) {
    if (!onMove || event.pointerType !== "mouse" || event.button !== 0) return
    const point = svgPoint(event)
    // Захват указателя — только когда аппарат правда потащили: иначе обычное нажатие
    // ушло бы рисунку целиком, и аппарат не выделился бы.
    setDrag({ id: device.id, pointerId: event.pointerId, startX: point.x, startY: point.y, moving: false, x: point.x, y: point.y })
  }

  function handlePointerMove(event: ReactPointerEvent) {
    if (!drag) return
    const point = svgPoint(event)
    const moving = drag.moving || Math.hypot(point.x - drag.startX, point.y - drag.startY) > 6
    if (moving && !drag.moving) svgRef.current?.setPointerCapture(drag.pointerId)
    setDrag({ ...drag, moving, x: point.x, y: point.y })
  }

  function handlePointerUp(event: ReactPointerEvent) {
    if (!drag) return
    if (drag.moving && onMove) {
      const target = dropTarget(svgPoint(event), drag.id)
      justDragged.current = true
      onMove(drag.id, target.row, target.index)
    }
    setDrag(null)
  }

  const dropMark = drag?.moving ? dropTarget({ x: drag.x, y: drag.y }, drag.id) : null

  function click(deviceId: string) {
    if (justDragged.current) {
      justDragged.current = false
      return
    }
    onSelect?.(deviceId)
  }

  return (
    <svg
      ref={svgRef}
      width={Math.round(width * scale)}
      height={Math.round(height * scale)}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={`Щит ${panel.name}`}
      className="block select-none"
      style={{ fontFamily: "system-ui, sans-serif" }}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={() => setDrag(null)}
    >
      <defs>
        <pattern id="free-space" width={8} height={8} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width={8} height={8} fill="#eef2ff" />
          <line x1={0} y1={0} x2={0} y2={8} stroke="#c7d2fe" strokeWidth={3} />
        </pattern>
      </defs>
      <rect x={1} y={1} width={enclosureW - 2} height={enclosureH - 2} fill="#f9fafb" stroke="#111827" strokeWidth={3} />
      <text x={padLeft} y={18} fontSize={13} fontWeight={700} fill="#111827">
        {panel.name}
      </text>

      {/* Рейки, свободные места и подписи рядов */}
      {geom.map(({ row, used, top, deviceTop }) => {
        const railY = deviceTop + DEVICE_H / 2
        return (
          <g key={`rail-${row}`}>
            <text x={padLeft} y={top + 11} fontSize={11} fill={used > railModules ? "#dc2626" : "#6b7280"}>
              Ряд {row + 1}
              {used > railModules ? ` — не помещается: ${used} из ${railModules} мод.` : ` · ${used} из ${railModules} мод.`}
            </text>
            <rect x={padLeft - 6} y={railY - 9} width={innerW + 12} height={18} fill="#d1d5db" stroke="#9ca3af" />
            {railModules - Math.ceil(used) > 0 && (
              // Свободное место на рейке: сколько модулей ещё помещается.
              <g>
                <rect
                  x={padLeft + Math.ceil(used) * M + 3}
                  y={deviceTop + 8}
                  width={(railModules - Math.ceil(used)) * M - 6}
                  height={DEVICE_H - 16}
                  fill="url(#free-space)"
                  stroke="#a5b4fc"
                  strokeDasharray="4 3"
                />
                <text
                  x={padLeft + ((Math.ceil(used) + railModules) / 2) * M}
                  y={deviceTop + DEVICE_H / 2 + 5}
                  fontSize={13}
                  fontWeight={700}
                  textAnchor="middle"
                  fill="#4338ca"
                >
                  {railModules - Math.ceil(used)} DIN
                </text>
              </g>
            )}
          </g>
        )
      })}

      {/* Соединения: от питающего аппарата к аппаратам, которые от него питаются */}
      {parents.map((parentId, k) => {
        const parent = byId.get(parentId)!
        const from = xOf.get(parentId)
        if (!from) return null
        const parentRow = geom[from.row]
        const exitY = parentRow.channelTop + parentRow.nH + 4 + parentRow.exitParents.indexOf(parentId) * LANE
        const px = from.left + from.width / 2
        const rx = riserX(k)
        const color = colorOf(parent)
        const faded = dimmed(parent)
        const combs = geom
          .map((row) => {
            const children = row.placed.filter(({ device }) => device.parent === parentId)
            if (children.length === 0) return null
            const combY = row.top + LABEL_H + 4 + row.combParents.indexOf(parentId) * LANE
            return { combY, children, deviceTop: row.deviceTop }
          })
          .filter((item) => item !== null)
        const ys = [exitY, ...combs.map((comb) => comb.combY)]
        return (
          <g key={`wire-${parentId}`} stroke={color} strokeWidth={2} fill="none" opacity={faded ? 0.15 : 1}>
            <polyline points={`${px},${parentRow.deviceTop + DEVICE_H} ${px},${exitY} ${rx},${exitY}`} />
            <line x1={rx} y1={Math.min(...ys)} x2={rx} y2={Math.max(...ys)} />
            {combs.map((comb) => {
              const lastX = Math.max(...comb.children.map(({ x, width: w }) => padLeft + (x + w / 2) * M))
              return (
                <g key={comb.combY}>
                  <line x1={rx} y1={comb.combY} x2={lastX} y2={comb.combY} />
                  {comb.children.map(({ device, x, width: w }) => {
                    const cx = padLeft + (x + w / 2) * M
                    return (
                      <line
                        key={device.id}
                        x1={cx}
                        y1={comb.combY}
                        x2={cx}
                        y2={comb.deviceTop}
                        stroke={colorOf(device)}
                        opacity={dimmed(device) ? 0.15 : 1}
                      />
                    )
                  })}
                </g>
              )
            })}
          </g>
        )
      })}

      {/* Аппараты */}
      {geom.map(({ placed, deviceTop }) =>
        placed.map(({ device, x, width: w }) => {
          const left = padLeft + x * M
          const overflow = x + w > railModules
          const isSelected = device.id === selected
          const phase = phaseOf(device)
          const attached = loadsOf(device.id, loads)
          const tip = [
            [device.label, device.name, deviceShortText(device)].filter(Boolean).join(" · "),
            ...attached.map((load) => `• ${load.name}, ${num(load.power_kw).toLocaleString("ru-RU")} кВт${load.room ? `, ${nameById(directories.rooms, load.room)}` : ""}`),
          ].join("\n")
          const current = loadCurrent(num(device.power_kw), num(device.load_phases), panelVoltage(panel)) * factor
          const overloaded = num(device.rating) > 0 && current > num(device.rating) && (device.kind === "breaker" || device.kind === "rcbo")
          const isDragged = drag?.moving && drag.id === device.id
          return (
            <g
              key={device.id}
              role={onSelect ? "button" : undefined}
              tabIndex={onSelect ? 0 : undefined}
              aria-label={`${device.label || template(device.kind).title} ${device.name}`}
              onClick={() => click(device.id)}
              onPointerDown={(event) => handlePointerDown(event, device)}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") onSelect?.(device.id)
              }}
              style={{ cursor: onMove ? "grab" : onSelect ? "pointer" : "default" }}
              opacity={isDragged ? 0.4 : dimmed(device) ? 0.25 : 1}
            >
              <title>{tip}</title>
              <rect
                x={left + 1}
                y={deviceTop}
                width={w * M - 2}
                height={DEVICE_H}
                fill={KIND_FILL[device.kind] ?? "#fff"}
                stroke={overflow || overloaded ? "#dc2626" : isSelected ? "#1d4ed8" : "#374151"}
                strokeWidth={isSelected || overflow || overloaded ? 4 : 1.5}
                strokeDasharray={device.kind === "blank" ? "4 3" : undefined}
              />
              {device.kind !== "blank" && (
                <>
                  <text x={left + (w * M) / 2} y={deviceTop + 15} fontSize={11} fontWeight={700} textAnchor="middle" fill="#111827">
                    {device.label}
                  </text>
                  {/* Рычажок: зелёный — собрано и подключено */}
                  <rect x={left + (w * M) / 2 - 7} y={deviceTop + 30} width={14} height={26} fill={device.assembled_at ? "#15803d" : "#374151"} rx={2} />
                  {(device.kind === "rcd" || device.kind === "rcbo") && (
                    <rect x={left + 5} y={deviceTop + 34} width={9} height={9} fill="#f59e0b" rx={1} />
                  )}
                  <text x={left + (w * M) / 2} y={deviceTop + 73} fontSize={11} textAnchor="middle" fill={overloaded ? "#dc2626" : "#111827"} fontWeight={overloaded ? 700 : 400}>
                    {deviceShortText(device).slice(0, Math.max(3, Math.floor((w * M) / 7)))}
                  </text>
                  {num(device.leak_ma) > 0 && (
                    <text x={left + (w * M) / 2} y={deviceTop + 86} fontSize={10} textAnchor="middle" fill="#1d4ed8">
                      {num(device.leak_ma)} мА
                    </text>
                  )}
                  {phase && num(panel.phases) === 3 && (
                    <g>
                      <rect x={left + 3} y={deviceTop + DEVICE_H - 15} width={w * M - 8} height={12} fill={PHASE_COLORS[phase]} />
                      <text x={left + (w * M) / 2} y={deviceTop + DEVICE_H - 5.5} fontSize={9} fontWeight={700} textAnchor="middle" fill="#fff">
                        {phase}
                      </text>
                    </g>
                  )}
                  {device.assembled_at && (
                    <text x={left + w * M - 6} y={deviceTop + 27} fontSize={13} textAnchor="end" fill="#15803d" fontWeight={700}>
                      ✓
                    </text>
                  )}
                </>
              )}
            </g>
          )
        }),
      )}

      {/* Шина нуля под УЗО: по зажиму на каждый автомат группы */}
      {geom.map(({ row, nBuses, channelTop }) =>
        nBuses.map(({ device, x, width: w }) => {
          const left = padLeft + x * M
          const count = Math.min(6, devices.filter((other) => other.parent === device.id).length)
          const barW = Math.max(w * M - 10, count * 9 + 8)
          const y = channelTop + 7
          return (
            <g key={`n-${row}-${device.id}`} opacity={dimmed(device) ? 0.2 : 1}>
              <line x1={left + w * M - 8} y1={channelTop} x2={left + w * M - 8} y2={y} stroke="#1d4ed8" strokeWidth={2} />
              <rect x={left + 4} y={y - 4} width={barW} height={8} rx={4} fill="#dbeafe" stroke="#1d4ed8" strokeWidth={1.5} />
              {Array.from({ length: count }, (_, i) => (
                <circle key={i} cx={left + 10 + i * 9} cy={y} r={2.6} fill="#fff" stroke="#1d4ed8" strokeWidth={1.2} />
              ))}
              <text x={left + barW + 7} y={y + 4} fontSize={10} fontWeight={700} fill="#1d4ed8">
                N
              </text>
            </g>
          )
        }),
      )}

      {/* Отходящие кабели */}
      {geom.map(({ row, outgoing, channelTop, exitH }) =>
        outgoing.map(({ device, x, width: w }, index) => {
          const fromX = padLeft + (x + w / 2) * M
          const trackY = channelTop + exitH + 10 + index * TRACK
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
            <g
              key={`cable-${row}-${device.id}`}
              onClick={() => onSelect?.(device.id)}
              style={{ cursor: onSelect ? "pointer" : "default" }}
              opacity={dimmed(device) ? 0.2 : 1}
            >
              <polyline
                points={`${fromX},${channelTop} ${fromX},${trackY} ${enclosureW + 8},${trackY}`}
                fill="none"
                stroke={color}
                strokeWidth={device.id === selected ? 4 : 2.5}
                strokeDasharray={line && !laid ? "6 4" : !line ? "2 4" : undefined}
              />
              {/* Клемма линии */}
              <circle cx={fromX} cy={channelTop + 3} r={4} fill="#fff" stroke={color} strokeWidth={2} />
              {/* Заземление линии (PE) */}
              <g stroke="#15803d" strokeWidth={1.5}>
                <line x1={fromX + 7} y1={channelTop + 2} x2={fromX + 7} y2={channelTop + 7} />
                <line x1={fromX + 3} y1={channelTop + 7} x2={fromX + 11} y2={channelTop + 7} />
                <line x1={fromX + 4.5} y1={channelTop + 9.5} x2={fromX + 9.5} y2={channelTop + 9.5} />
                <line x1={fromX + 6} y1={channelTop + 12} x2={fromX + 8} y2={channelTop + 12} />
              </g>
              <text x={enclosureW + 14} y={trackY + 4} fontSize={12} fill={color} fontWeight={device.id === selected ? 700 : 400}>
                {text.length > 54 ? `${text.slice(0, 53)}…` : text}
              </text>
            </g>
          )
        }),
      )}

      {dropMark && (
        <rect x={dropMark.markX - 3} y={dropMark.markTop - 6} width={6} height={DEVICE_H + 12} fill="#1d4ed8" rx={2} />
      )}
    </svg>
  )
}
