import type { Directories } from "../lib/data"
import { nameById } from "../lib/format"
import { deviceShortText, effectivePhase, loadCurrent, num, template } from "../lib/panelCalc"
import type { CableLine, Panel, PanelDevice } from "../types"
import { PHASE_COLORS } from "./PanelDrawing"

// Однолинейная схема по дереву питания: сверху ввод, ниже аппараты, которые от него питаются.
// Под конечными аппаратами (группами) — подписи: назначение, мощность, ток, фаза, кабель.

const SLOT = 92 // ширина места под одну группу
const LEVEL = 96 // шаг по высоте между уровнями дерева
const BOX_W = 70
const BOX_H = 46
const INFO_H = 230 // высота подписи под группой (текст повёрнут)

interface Node {
  device: PanelDevice
  children: Node[]
  x: number
  depth: number
}

interface PanelSchemaProps {
  scale?: number
  panel: Panel
  devices: PanelDevice[]
  cableLines: CableLine[]
  directories: Directories
}

export function PanelSchema({ panel, devices, cableLines, directories, scale = 1 }: PanelSchemaProps) {
  const visible = devices.filter((device) => device.kind !== "blank")
  const ids = new Set(visible.map((device) => device.id))
  const lines = new Map(cableLines.map((line) => [line.id, line]))
  const byRail = (a: PanelDevice, b: PanelDevice) => num(a.rail_row) - num(b.rail_row) || num(a.sort) - num(b.sort)

  // Дерево. Аппарат с «родителем», которого нет, считается корнем.
  let nextSlot = 0
  let maxDepth = 0
  const seen = new Set<string>()
  function build(device: PanelDevice, depth: number): Node {
    seen.add(device.id)
    maxDepth = Math.max(maxDepth, depth)
    const children = visible
      .filter((other) => other.parent === device.id && !seen.has(other.id))
      .sort(byRail)
      .map((child) => build(child, depth + 1))
    const x = children.length > 0 ? (children[0].x + children[children.length - 1].x) / 2 : nextSlot++ * SLOT + SLOT / 2
    return { device, children, x, depth }
  }
  const roots = visible
    .filter((device) => !device.parent || !ids.has(device.parent))
    .sort(byRail)
    .map((device) => build(device, 0))

  if (roots.length === 0) return <p className="text-gray-700">Аппаратов пока нет.</p>

  const top = 40
  const width = Math.max(nextSlot * SLOT, 320) + 20
  const leavesY = top + (maxDepth + 1) * LEVEL
  const height = leavesY + INFO_H

  const nodes: Node[] = []
  const collect = (node: Node) => {
    nodes.push(node)
    node.children.forEach(collect)
  }
  roots.forEach(collect)

  const yOf = (node: Node) => top + node.depth * LEVEL

  return (
    <svg
      width={Math.round(width * scale)}
      height={Math.round(height * scale)}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={`Однолинейная схема щита ${panel.name}`}
      style={{ fontFamily: "system-ui, sans-serif" }}
    >
      <text x={10} y={18} fontSize={13} fontWeight={700} fill="#111827">
        {panel.name} · {num(panel.phases) === 3 ? "3~ 400 В" : "1~ 230 В"}
      </text>

      {nodes.map((node) => {
        const { device } = node
        const cx = node.x + 10
        const y = yOf(node)
        const phase = num(device.load_phases) === 3 || num(device.poles) >= 3 ? "" : effectivePhase(device, devices)
        const isLeaf = node.children.length === 0
        // УЗИП, счётчик, клеммы и т. п. кабеля к нагрузке обычно не имеют.
        const feedsLoad = Boolean(device.cable_line) || template(device.kind).protective || ["contactor", "relay", "psu", "custom"].includes(device.kind)
        const line = device.cable_line ? lines.get(device.cable_line) : undefined
        const power = num(device.power_kw)
        const info = isLeaf && feedsLoad
          ? [
              device.name || "—",
              power ? `${power.toLocaleString("ru-RU")} кВт, ${loadCurrent(power, num(device.load_phases)).toFixed(1).replace(".", ",")} А` : "",
              num(device.load_phases) === 3 ? "L1 L2 L3" : phase,
              line ? `${line.marking}: ${line.laid_brand || line.cable_brand} ${line.cores}` : "кабель не назначен",
              line ? line.to_point || nameById(directories.rooms, line.room) : "",
              line && num(line.design_length) ? `${num(line.design_length)} м` : "",
            ].filter(Boolean)
          : []
        return (
          <g key={device.id}>
            {/* Связи с аппаратами, которые питаются от этого */}
            {node.children.map((child) => (
              <polyline
                key={child.device.id}
                points={`${cx},${y + BOX_H} ${cx},${y + BOX_H + 18} ${child.x + 10},${y + BOX_H + 18} ${child.x + 10},${yOf(child)}`}
                fill="none"
                stroke="#111827"
                strokeWidth={1.5}
              />
            ))}
            <rect
              x={cx - BOX_W / 2}
              y={y}
              width={BOX_W}
              height={BOX_H}
              fill="#fff"
              stroke={phase ? PHASE_COLORS[phase] : "#111827"}
              strokeWidth={2}
            />
            <text x={cx} y={y + 17} fontSize={12} fontWeight={700} textAnchor="middle" fill="#111827">
              {device.label || template(device.kind).prefix}
            </text>
            <text x={cx} y={y + 33} fontSize={11} textAnchor="middle" fill="#111827">
              {deviceShortText(device).slice(0, 11)}
            </text>
            {num(device.leak_ma) > 0 && (
              <text x={cx} y={y + 44} fontSize={9} textAnchor="middle" fill="#1d4ed8">
                {num(device.leak_ma)} мА
              </text>
            )}
            {isLeaf && feedsLoad && (
              <>
                <line x1={cx} y1={y + BOX_H} x2={cx} y2={leavesY - 6} stroke={line ? "#111827" : "#dc2626"} strokeWidth={1.5} strokeDasharray={line ? undefined : "3 3"} />
                <g transform={`translate(${cx + 4}, ${leavesY}) rotate(90)`}>
                  {info.map((text, i) => (
                    <text key={i} x={0} y={-i * 13 + (info.length - 1) * 6.5 - 8} fontSize={11} fill={i === 0 ? "#111827" : "#374151"} fontWeight={i === 0 ? 700 : 400}>
                      {text.length > 34 ? `${text.slice(0, 33)}…` : text}
                    </text>
                  ))}
                </g>
              </>
            )}
          </g>
        )
      })}
    </svg>
  )
}
