import { detectOutline, savedOutline, readPlanLayout } from "../lib/roomOutline"
import type { LucideIcon } from "lucide-react"
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type WheelEvent } from "react"
import { STATUS_STYLES } from "../lib/format"
import { STATUS_LABELS, type TaskStatus } from "../types"
import { FitScreenIcon, PlusIcon } from "./icons"

export interface PlanMarker {
  icon?: LucideIcon
  color?: string
  id: string
  x: number // проценты от ширины плана
  y: number // проценты от высоты плана
  title: string
  status: TaskStatus
  blocked: boolean
}

// Подпись помещения на плане: только показывает, где оно, на нажатия не отвечает.
export interface PlanLabel {
  id: string
  x: number
  y: number
  text: string
  highlighted: boolean // нужное сейчас помещение: крупнее и заметнее
  // Ход прокладки кабелей в помещении. Нет: у помещения нет линий в кабельном журнале.
  progress?: CableProgress
  color?: string
}

export type CableProgress = "none" | "partial" | "done"

// Цвета подписей по ходу работ. Те же цвета в расшифровке под планом (PlanPage).
export const PROGRESS_STYLES: Record<CableProgress, string> = {
  none: "bg-gray-300 text-gray-950", // ни одна линия не проведена
  partial: "bg-yellow-300 text-gray-950", // работа идёт
  done: "bg-green-700 text-white", // все линии выведены в подрозетники
}

interface PlanViewerProps {
  floorId?: string
  imageUrl: string
  paths?: { points: { x: number; y: number }[]; color: string; thickness?: number }[]
  markers: PlanMarker[]
  labels?: PlanLabel[]
  selectedId: string | null
  draft: { x: number; y: number } | null // точка, которую ставят прямо сейчас
  focus: { x: number; y: number } | null // куда приблизиться при открытии
  // Без этого обработчика точки не нажимаются: нужно, когда ставят новую точку рядом с чужой.
  onTapMarker?: (id: string) => void
  // Нажатие на номер помещения. Точки задач важнее: их проверяем раньше.
  onTapLabel?: (id: string) => void
  onTapPlan: (x: number, y: number) => void
}

const MAX_ZOOM = 12 // во сколько раз можно увеличить план относительно размера «во весь экран»
const FOCUS_ZOOM = 3
const TAP_TOLERANCE = 10 // сдвиг пальца меньше этого в пикселях считается нажатием, а не перетаскиванием
const MARKER_HIT_RADIUS = 28 // радиус нажатия на точку: больше самой точки, чтобы попасть в перчатках
const PAN_MARGIN = 48 // на сколько план можно увести от края, чтобы углы не прятались под кнопками

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max)

// План с точками: перетаскивание, масштаб щипком, колесом мыши и кнопками.
// Положение меняем напрямую в стиле, без перерисовки React: так жест идёт плавно даже на слабом телефоне.
export function PlanViewer({
  imageUrl,
  floorId,
  markers,
  paths = [],
  labels = [],
  selectedId,
  draft,
  focus,
  onTapMarker,
  onTapLabel,
  onTapPlan,
}: PlanViewerProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState<{ width: number; height: number } | null>(null)

  const planImage = useRef<HTMLImageElement>(null)
  const selectedRoom = floorId && !selectedId && !draft ? labels.find((l) => l.highlighted) : undefined
  const [layout, setLayout] = useState<Awaited<ReturnType<typeof readPlanLayout>>>()
  useEffect(() => {
    setLayout(undefined)
    if (!floorId || !imageUrl.startsWith("blob:")) return
    const controller = new AbortController()
    void fetch(imageUrl, { signal: controller.signal })
      .then((r) => r.blob())
      .then((file) => readPlanLayout(file, floorId))
      .then((result) => {
        if (!controller.signal.aborted) setLayout(result)
      })
      .catch(() => {})
    return () => controller.abort()
  }, [floorId, imageUrl])
  const [outline, setOutline] = useState("")
  useLayoutEffect(() => {
    function draw() {
      const img = planImage.current
      if (!selectedRoom || !img || !floorId || !size) {
        setOutline("")
        return
      }
      try {
        const polygon =
          savedOutline(floorId, selectedRoom, size.width / size.height, layout?.shape) ??
          detectOutline(img, selectedRoom)
        setOutline(polygon?.map((p) => p.x + "," + p.y).join(" ") ?? "")
      } catch {
        setOutline("")
      }
    }
    draw()
    window.addEventListener("room-outlines", draw)
    return () => window.removeEventListener("room-outlines", draw)
  }, [layout, floorId, size, selectedRoom?.id, selectedRoom?.text, selectedRoom?.x, selectedRoom?.y])
  const view = useRef({ x: 0, y: 0, scale: 1 })
  const fitted = useRef(true) // план показан во весь экран, пользователь его не двигал
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const gesture = useRef({ moved: false, startX: 0, startY: 0, distance: 0, centerX: 0, centerY: 0 })

  function containerSize() {
    return { width: containerRef.current?.clientWidth ?? 0, height: containerRef.current?.clientHeight ?? 0 }
  }

  function fitScale(): number {
    const box = containerSize()
    return size ? Math.min(box.width / size.width, box.height / size.height) : 1
  }

  function applyView(next: { x: number; y: number; scale: number }) {
    if (!size || !contentRef.current) return
    const box = containerSize()
    const fit = fitScale()
    const scale = clamp(next.scale, fit, fit * MAX_ZOOM)
    const width = size.width * scale
    const height = size.height * scale
    // Меньше экрана: по центру. Больше экрана: не даём совсем увести с него.
    const x = width <= box.width ? (box.width - width) / 2 : clamp(next.x, box.width - width - PAN_MARGIN, PAN_MARGIN)
    const y =
      height <= box.height ? (box.height - height) / 2 : clamp(next.y, box.height - height - PAN_MARGIN, PAN_MARGIN)

    view.current = { x, y, scale }
    contentRef.current.style.transform = `translate(${x}px, ${y}px) scale(${scale})`
    // Точки остаются одного размера на экране при любом масштабе.
    contentRef.current.style.setProperty("--marker-scale", String(1 / scale))
    // На общем виде плотные номера соседних санузлов иначе перекрывают друг друга.
    const factor = layout ? Math.min(1, Math.max(0.52, width / 1050)) : 1
    contentRef.current.style.setProperty("--label-scale", String(factor / scale))
  }

  function showWholePlan() {
    fitted.current = true
    const bounds = layout?.bounds
    if (!bounds) return applyView({ x: 0, y: 0, scale: fitScale() })
    const box = containerSize()
    const scale = Math.min(box.width / bounds.width, box.height / bounds.height)
    applyView({
      x: (box.width - bounds.width * scale) / 2 - bounds.x * scale,
      y: (box.height - bounds.height * scale) / 2 - bounds.y * scale,
      scale,
    })
  }

  function zoomAround(centerX: number, centerY: number, factor: number) {
    fitted.current = false
    const { x, y, scale } = view.current
    const fit = fitScale()
    const target = clamp(scale * factor, fit, fit * MAX_ZOOM)
    const ratio = target / scale
    applyView({ x: centerX - (centerX - x) * ratio, y: centerY - (centerY - y) * ratio, scale: target })
  }

  function zoomWithButton(factor: number) {
    const box = containerSize()
    zoomAround(box.width / 2, box.height / 2, factor)
  }

  // Первый показ: весь план или приближение к нужной точке.
  // До отрисовки, иначе на мгновение мелькнёт огромный неуменьшенный план.
  useLayoutEffect(() => {
    if (!size) return
    if (focus) {
      fitted.current = false
      const box = containerSize()
      const scale = fitScale() * (box.width > 600 ? 1.45 : FOCUS_ZOOM) * (layout ? size.width / layout.bounds.width : 1)
      applyView({
        x: box.width / 2 - (focus.x / 100) * size.width * scale,
        y: box.height / 2 - (focus.y / 100) * size.height * scale,
        scale,
      })
    } else {
      showWholePlan()
    }
  }, [size, layout, focus?.x, focus?.y])

  // Экран повернули или изменилась нижняя панель: план должен остаться на месте.
  useEffect(() => {
    if (!containerRef.current) return
    const observer = new ResizeObserver(() => {
      if (fitted.current) showWholePlan()
      else applyView(view.current)
    })
    observer.observe(containerRef.current)
    return () => observer.disconnect()
  }, [size, layout])

  function positionOf(event: { clientX: number; clientY: number }) {
    const rect = containerRef.current!.getBoundingClientRect()
    return { x: event.clientX - rect.left, y: event.clientY - rect.top }
  }

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    event.currentTarget.setPointerCapture(event.pointerId)
    const position = positionOf(event)
    pointers.current.set(event.pointerId, position)
    // Во время жеста план рисуется слоем видеокарты: двигается плавно, а после жеста снова становится чётким.
    if (contentRef.current) contentRef.current.style.willChange = "transform"

    if (pointers.current.size === 1) {
      gesture.current = { ...gesture.current, moved: false, startX: position.x, startY: position.y }
    } else {
      gesture.current.moved = true // второй палец: это уже не нажатие, а щипок
      rememberPinch()
    }
  }

  function rememberPinch() {
    const [a, b] = [...pointers.current.values()]
    gesture.current.distance = Math.hypot(a.x - b.x, a.y - b.y)
    gesture.current.centerX = (a.x + b.x) / 2
    gesture.current.centerY = (a.y + b.y) / 2
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    const previous = pointers.current.get(event.pointerId)
    if (!previous) return
    const position = positionOf(event)
    pointers.current.set(event.pointerId, position)

    if (pointers.current.size >= 2) {
      const { distance, centerX, centerY } = gesture.current
      rememberPinch()
      const current = gesture.current
      if (distance > 0) zoomAround(current.centerX, current.centerY, current.distance / distance)
      fitted.current = false
      applyView({
        ...view.current,
        x: view.current.x + current.centerX - centerX,
        y: view.current.y + current.centerY - centerY,
      })
      return
    }

    const moved = Math.hypot(position.x - gesture.current.startX, position.y - gesture.current.startY)
    if (moved > TAP_TOLERANCE) gesture.current.moved = true
    if (gesture.current.moved) {
      fitted.current = false
      applyView({
        ...view.current,
        x: view.current.x + position.x - previous.x,
        y: view.current.y + position.y - previous.y,
      })
    }
  }

  function handlePointerEnd(event: PointerEvent<HTMLDivElement>) {
    if (!pointers.current.delete(event.pointerId)) return
    if (pointers.current.size > 0) return
    if (contentRef.current) contentRef.current.style.willChange = "auto"
    if (event.type === "pointerup" && !gesture.current.moved) handleTap(positionOf(event))
  }

  function handleTap(tap: { x: number; y: number }) {
    if (!size) return
    const { x, y, scale } = view.current

    // Ближайшая точка в пределах радиуса нажатия.
    if (onTapMarker) {
      let nearest: { id: string; distance: number } | null = null
      for (const marker of markers) {
        const markerX = x + (marker.x / 100) * size.width * scale
        const markerY = y + (marker.y / 100) * size.height * scale
        const distance = Math.hypot(tap.x - markerX, tap.y - markerY)
        if (distance <= MARKER_HIT_RADIUS && (!nearest || distance < nearest.distance)) {
          nearest = { id: marker.id, distance }
        }
      }
      if (nearest) {
        onTapMarker(nearest.id)
        return
      }
    }

    if (onTapLabel) {
      let nearest: { id: string; distance: number } | null = null
      for (const label of labels) {
        const labelX = x + (label.x / 100) * size.width * scale
        const labelY = y + (label.y / 100) * size.height * scale
        const distance = Math.hypot(tap.x - labelX, tap.y - labelY)
        if (distance <= MARKER_HIT_RADIUS && (!nearest || distance < nearest.distance)) {
          nearest = { id: label.id, distance }
        }
      }
      if (nearest) {
        onTapLabel(nearest.id)
        return
      }
    }

    const percentX = ((tap.x - x) / scale / size.width) * 100
    const percentY = ((tap.y - y) / scale / size.height) * 100
    if (percentX < 0 || percentX > 100 || percentY < 0 || percentY > 100) return // нажали мимо листа
    // Не меньше 0,01: пара нулей означала бы, что точки нет.
    onTapPlan(clamp(Math.round(percentX * 100) / 100, 0.01, 100), clamp(Math.round(percentY * 100) / 100, 0.01, 100))
  }

  function handleWheel(event: WheelEvent<HTMLDivElement>) {
    const position = positionOf(event)
    zoomAround(position.x, position.y, Math.exp(-event.deltaY * 0.002))
  }

  return (
    <>
      <div
        ref={containerRef}
        role="application"
        aria-label="План этажа"
        // touch-none: щипок и перетаскивание обрабатываем сами, браузер не должен масштабировать страницу.
        className="absolute inset-0 touch-none overflow-hidden select-none"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onWheel={handleWheel}
      >
        <div
          ref={contentRef}
          className="absolute top-0 left-0 origin-top-left"
          style={size ? { width: size.width, height: size.height } : undefined}
        >
          <img
            ref={planImage}
            src={imageUrl}
            alt="План этажа"
            draggable={false}
            onLoad={(event) =>
              setSize({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })
            }
            className={`pointer-events-none block max-w-none bg-white ${size ? "h-full w-full" : "invisible"}`}
          />
          {size && (outline || paths.length > 0) && (
            <svg
              className="pointer-events-none absolute inset-0 h-full w-full"
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
            >
              {outline && (
                <g className="selected-room" strokeLinejoin="round" aria-hidden="true">
                  <polygon
                    points={outline}
                    stroke="white"
                    strokeOpacity=".85"
                    strokeWidth="5"
                    vectorEffect="non-scaling-stroke"
                    fill="#2088ff"
                    fillOpacity=".22"
                  />
                  <polygon
                    points={outline}
                    stroke="#0967e8"
                    strokeWidth="2.7"
                    vectorEffect="non-scaling-stroke"
                    fill="none"
                  />
                </g>
              )}
              {paths.map((path, i) => (
                <polyline
                  key={i}
                  points={path.points.map((p) => p.x + "," + p.y).join(" ")}
                  fill="none"
                  stroke={path.color}
                  strokeWidth={path.thickness ?? 4}
                  vectorEffect="non-scaling-stroke"
                  strokeLinejoin="round"
                />
              ))}
            </svg>
          )}
          {/* Номера помещений рисуем раньше точек задач: точки должны оставаться сверху. */}
          {size &&
            labels.map((label) => (
              <span
                key={label.id}
                data-selected={label.highlighted}
                aria-hidden="true"
                style={{
                  left: `${label.x}%`,
                  top: `${label.y}%`,
                  transform: label.highlighted
                    ? "translate(-50%, -50%) scale(var(--marker-scale, 1))"
                    : "translate(-50%, -50%) scale(var(--label-scale, 1))",
                }}
                className={`pointer-events-none absolute border-2 border-gray-950 px-1 leading-tight font-bold whitespace-nowrap ${
                  label.color ?? (label.progress ? PROGRESS_STYLES[label.progress] : "bg-white/90 text-gray-950")
                } ${label.highlighted ? "z-10 px-2 py-0.5 text-lg ring-4 ring-blue-700" : "text-sm"}`}
              >
                {label.text}
              </span>
            ))}
          {size &&
            markers.map((marker) => (
              // Нажатие считается в handleTap, а кнопка нужна для клавиатуры и программ чтения с экрана.
              <button
                key={marker.id}
                data-blocked={marker.blocked}
                data-selected={marker.id === selectedId}
                type="button"
                aria-label={`${marker.title}. ${STATUS_LABELS[marker.status]}${marker.blocked ? ", заблокировано" : ""}`}
                onClick={() => onTapMarker?.(marker.id)}
                style={{
                  backgroundColor: marker.color,
                  left: `${marker.x}%`,
                  top: `${marker.y}%`,
                  transform: "translate(-50%, -50%) scale(var(--marker-scale, 1))",
                }}
                className={`pointer-events-none absolute block rounded-full border-2 border-white ${STATUS_STYLES[marker.status].bar} ${
                  marker.id === selectedId ? "z-10 h-10 w-10" : "h-7 w-7"
                } ${marker.blocked ? "ring-4 ring-red-600" : marker.id === selectedId ? "ring-4 ring-gray-950" : "ring-2 ring-gray-950"}`}
              >
                {marker.icon && <marker.icon size={16} color="white" strokeWidth={2.5} />}
              </button>
            ))}
          {size && draft && (
            <span
              style={{
                left: `${draft.x}%`,
                top: `${draft.y}%`,
                transform: "translate(-50%, -50%) scale(var(--marker-scale, 1))",
              }}
              className="pointer-events-none absolute z-20 flex h-11 w-11 items-center justify-center rounded-full border-4 border-gray-950 bg-white text-gray-950"
            >
              <PlusIcon />
            </span>
          )}
        </div>
      </div>

      {/* Кнопки масштаба: щипком в перчатках работать трудно. В ряд внизу, а не столбиком
          сбоку: чертежи обычно горизонтальные, и на телефоне над и под ними есть свободное место. */}
      {size && (
        <div className="map-zoom absolute right-2 bottom-2 z-10 flex gap-2">
          <button type="button" className="btn w-14 px-0" aria-label="Приблизить" onClick={() => zoomWithButton(1.6)}>
            <PlusIcon />
          </button>
          <button
            type="button"
            className="btn w-14 px-0 text-2xl"
            aria-label="Отдалить"
            onClick={() => zoomWithButton(1 / 1.6)}
          >
            −
          </button>
          <button type="button" className="btn w-14 px-0" aria-label="Показать весь план" onClick={showWholePlan}>
            <FitScreenIcon />
          </button>
        </div>
      )}
    </>
  )
}
