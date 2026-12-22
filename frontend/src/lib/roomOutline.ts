type Point = { x: number; y: number }
type Shape = { width: number; height: number; top: number; rooms: Record<string, number[]> }
type Layout = Record<string, Shape>
const key = "clinicpass-room-outlines-v1"

function validate(layout: Layout, floor: string) {
  if (!Object.hasOwn(layout, floor)) throw Error()
  for (const entry of Object.values(layout)) {
    if (![entry.width, entry.height, entry.top].every(Number.isFinite) || entry.width <= 0 || entry.height <= 0)
      throw Error()
    for (const coords of Object.values(entry.rooms)) {
      if (
        !Array.isArray(coords) ||
        coords.length < 6 ||
        coords.length > 1000 ||
        coords.length % 2 ||
        !coords.every(
          (n, i) =>
            Number.isFinite(n) &&
            (i % 2 ? n >= entry.top && n <= entry.top + entry.height : n >= 0 && n <= entry.width),
        )
      )
        throw Error()
    }
  }
}

export function importOutlines(source: string, floor: string) {
  const layout: Layout = JSON.parse(source)
  validate(layout, floor)
  localStorage.setItem(key, JSON.stringify(layout))
  window.dispatchEvent(new Event("room-outlines"))
}

export function savedOutline(floor: string, label: Point & { text: string }, ratio: number, embedded?: Shape) {
  try {
    const plan: Shape | undefined = embedded ?? JSON.parse(localStorage.getItem(key) ?? "{}")[floor]
    if (!plan || Math.abs(plan.width / plan.height - ratio) > 0.004) return
    const coords = plan.rooms[label.text]
    if (!coords) return
    const points: Point[] = []
    for (let i = 0; i < coords.length; i += 2)
      points.push({ x: (coords[i] / plan.width) * 100, y: ((coords[i + 1] - plan.top) / plan.height) * 100 })
    // Не переносим контур на номер с другой привязкой.
    let inside = false
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const a = points[i],
        b = points[j]
      if (a.y > label.y !== b.y > label.y && label.x < ((b.x - a.x) * (label.y - a.y)) / (b.y - a.y) + a.x)
        inside = !inside
    }
    if (inside) return points
  } catch {
    return
  }
}

// Поиск прямоугольной комнаты на чистых планах. Если нет четырёх
// достаточно длинных стен, не рисуем произвольную рамку вокруг точки.
export function detectOutline(image: HTMLImageElement, point: Point) {
  const scale = Math.min(1, 1800 / Math.max(image.naturalWidth, image.naturalHeight))
  const canvas = document.createElement("canvas")
  const w = (canvas.width = Math.round(image.naturalWidth * scale))
  const h = (canvas.height = Math.round(image.naturalHeight * scale))
  const ctx = canvas.getContext("2d")
  if (!ctx) return
  ctx.drawImage(image, 0, 0, w, h)
  const pixels = ctx.getImageData(0, 0, w, h).data
  const x = Math.round((w * point.x) / 100),
    y = Math.round((h * point.y) / 100)
  const dark = (a: number, b: number) => {
    if (a < 0 || b < 0 || a >= w || b >= h) return false
    const i = (b * w + a) * 4
    return pixels[i + 3] > 100 && pixels[i] + pixels[i + 1] + pixels[i + 2] < 535
  }
  const reach = Math.min(w, h)
  const radius = Math.max(5, Math.round(reach * 0.024))
  function wall(vertical: boolean, direction: number) {
    for (let d = Math.ceil(reach * 0.008); d < reach * 0.44; d++) {
      const pos = (vertical ? x : y) + direction * d
      let score = 0
      for (let i = -radius; i <= radius; i++) if (vertical ? dark(pos, y + i) : dark(x + i, pos)) score++
      if (score > radius * 1.5) return pos
      // Если луч прошёл через дверной проём, ищем стену по обе стороны от него.
      let paired = 0
      for (let i = 2 * radius; i <= 4 * radius; i++) {
        if (vertical ? dark(pos, y - i) && dark(pos, y + i) : dark(x - i, pos) && dark(x + i, pos)) paired++
      }
      if (paired > radius * 1.4) return pos
    }
    return -1
  }
  const l = wall(true, -1),
    r = wall(true, 1),
    t = wall(false, -1),
    b = wall(false, 1)
  if (Math.min(l, t) < 0 || r - l < radius || b - t < radius) return
  let horizontal = 0,
    vertical = 0
  for (let i = l; i <= r; i++) for (const p of [t, b]) if (dark(i, p) || dark(i, p - 1) || dark(i, p + 1)) horizontal++
  for (let i = t; i <= b; i++) for (const p of [l, r]) if (dark(p, i) || dark(p - 1, i) || dark(p + 1, i)) vertical++
  if (horizontal < 1.35 * (r - l) || vertical < 1.35 * (b - t)) return
  return [
    [l, t],
    [r, t],
    [r, b],
    [l, b],
  ].map(([a, b]) => ({ x: (a / w) * 100, y: (b / h) * 100 }))
}

// У размеченного PNG первый блок после IHDR — tEXt с ключом ClinicPass.
// Геометрия хранится в самом приватном плане и меняется вместе с его версией.
export async function readPlanLayout(file: Blob, floor: string) {
  const head = await file.slice(0, 52).arrayBuffer()
  const view = new DataView(head)
  const decode = new TextDecoder()
  if (head.byteLength < 52 || view.getUint32(0) !== 0x89504e47 || decode.decode(head.slice(37)) !== "tEXtClinicPass\0")
    return
  const length = view.getUint32(33)
  const invalid = new Error("Проверьте разметку и этаж выбранного плана.")
  if (length <= 11 || length > 256000) throw invalid
  const { floor: id, width, height, rooms, bounds, previous } = JSON.parse(await file.slice(52, 41 + length).text())
  if (id !== floor || width * view.getUint32(20) !== height * view.getUint32(16)) throw invalid
  const shape: Shape = { width, height, top: 0, rooms: {} }
  const points = new Map<string, Point>()
  for (const [label, values] of Object.entries(rooms)) {
    if (!/^\d+$/.test(label) || !Array.isArray(values)) throw invalid
    const [x, y, ...polygon] = values
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw invalid
    shape.rooms[label] = polygon
    points.set(label, { x: (x / width) * 100, y: (y / height) * 100 })
  }
  validate({ [floor]: shape }, floor)
  for (const [text, point] of points) {
    if (!savedOutline(floor, { ...point, text }, width / height, shape)) throw invalid
  }
  if (!points.size) throw invalid
  if (!Array.isArray(bounds) || bounds.length !== 4 || !bounds.every(Number.isFinite)) throw invalid
  const [x, y, w, h] = bounds
  if (x < 0 || y < 0 || w < width / 4 || h < height / 4 || x + w > width || y + h > height) throw invalid
  return {
    shape,
    points,
    bounds: { x, y, width: w, height: h },
    previous: typeof previous === "string" ? previous : "",
  }
}
