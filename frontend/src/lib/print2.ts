import pdf from "pdfmake/build/pdfmake"
import type { Content } from "pdfmake/interfaces"
import type { Point } from "./metrics"
export interface Tag {
  title: string
  subtitle: string
  path: string
}
export async function labelsPdf(tags: Tag[], base: string, width: number, height: number, roll: boolean) {
  const { default: fonts } = await import("pdfmake/build/vfs_fonts")
  const { default: qr } = await import("qrcode")
  const mm = 72 / 25.4
  const w = width * mm,
    h = height * mm
  const columns = roll ? 1 : Math.floor(196 / width)
  const rows = roll ? 1 : Math.floor(283 / height)
  const pageSize = roll ? { width: w, height: h } : { width: 210 * mm, height: 297 * mm }
  const size = Math.min(h - 6, w * 0.44)
  const content: Content[] = []
  for (const [i, t] of tags.entries()) {
    const slot = i % (columns * rows)
    const x = (pageSize.width - columns * w) / 2 + (slot % columns) * w
    const y = (pageSize.height - rows * h) / 2 + Math.floor(slot / columns) * h
    if (!slot) content.push({ text: " ", fontSize: 1, pageBreak: i ? "before" : undefined })
    content.push({
      canvas: [{ type: "rect", x: 0, y: 0, w: w - 1, h: h - 1, lineWidth: 0.4, lineColor: "#c5cbd0" }],
      absolutePosition: { x: x + 0.5, y: y + 0.5 },
    })
    content.push({
      image: await qr.toDataURL(base + t.path, { margin: 4, width: 360 }),
      width: size,
      absolutePosition: { x: x + 2, y: y + (h - size) / 2 },
    })
    const font = Math.min(13, h / 6)
    const available = w - size - 10
    const limit = Math.max(6, Math.floor((available / font) * 1.5))
    const truncate = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s)
    content.push({
      columns: [
        {
          width: available,
          stack: [
            { text: truncate(t.title, limit), bold: true, fontSize: font },
            { text: truncate(t.subtitle, limit * 2), fontSize: font * 0.73, margin: [0, 3, 0, 0] },
          ],
        },
      ],
      absolutePosition: { x: x + size + 5, y: y + h * 0.2 },
    })
  }
  pdf.createPdf({ pageSize, pageMargins: 0, content }, undefined, undefined, fonts).download("Этикетки.pdf")
}
export async function planPdf(
  src: string,
  name: string,
  labels: (Point & { text: string; title: string })[],
  paths: { color: string; points: Point[]; thickness?: number }[],
) {
  const image = new Image()
  image.src = src
  await image.decode()
  const canvas = document.createElement("canvas")
  const k = Math.min(1, 3700 / Math.max(image.width, image.height))
  const w = (canvas.width = Math.round(k * image.width)),
    h = (canvas.height = Math.round(k * image.height))
  const ctx = canvas.getContext("2d")!
  ctx.fillStyle = "white"
  ctx.fillRect(0, 0, w, h)
  ctx.drawImage(image, 0, 0, w, h)
  for (const line of paths) {
    ctx.strokeStyle = line.color
    ctx.lineWidth = ((line.thickness || 4) * Math.max(w, h)) / 1100
    ctx.beginPath()
    line.points.forEach((p, i) =>
      i ? ctx.lineTo((p.x * w) / 100, (p.y * h) / 100) : ctx.moveTo((p.x * w) / 100, (p.y * h) / 100),
    )
    ctx.stroke()
  }
  const size = Math.max(w, h) / 68
  ctx.font = "bold " + size + "px sans-serif"
  ctx.textAlign = "center"
  ctx.textBaseline = "middle"
  const placed: Point[] = []
  labels.forEach((p, i) => {
    const px = (p.x * w) / 100,
      py = (p.y * h) / 100
    let x = px,
      y = py
    for (let j = 0; j < 240; j++) {
      const rad = j === 0 ? 0 : Math.ceil(j / 8) * size * 2.15
      x = Math.max(size, Math.min(w - size, px + rad * Math.cos((j * Math.PI) / 4)))
      y = Math.max(size, Math.min(h - size, py + rad * Math.sin((j * Math.PI) / 4)))
      if (!placed.some((q) => Math.abs(x - q.x) < size * 2.15 && Math.abs(y - q.y) < size * 1.52)) break
    }
    placed.push({ x, y })
    ctx.strokeStyle = "#0f7566"
    ctx.lineWidth = Math.max(1, size * 0.08)
    ctx.beginPath()
    ctx.moveTo(px, py)
    ctx.lineTo(x, y)
    ctx.stroke()
    ctx.fillStyle = "#102e43"
    ctx.fillRect(x - size, y - size * 0.67, size * 2, size * 1.34)
    ctx.strokeStyle = "#ffffff"
    ctx.strokeRect(x - size, y - size * 0.67, size * 2, size * 1.34)
    ctx.fillStyle = "#fff"
    ctx.fillText(String(i + 1), x, y, size * 1.9)
  })
  const { default: fonts } = await import("pdfmake/build/vfs_fonts")
  const landscape = w > h
  const content: Content[] = [
    { text: name, fontSize: 18, bold: true, margin: [0, 0, 0, 10] },
    { image: canvas.toDataURL("image/jpeg", 0.94), fit: landscape ? [785, 500] : [540, 748], alignment: "center" },
  ]
  if (labels.length)
    content.push(
      { text: "Обозначения", pageBreak: "before", fontSize: 18, bold: true },
      { ol: labels.map((p) => p.title) },
    )
  pdf
    .createPdf(
      { pageOrientation: landscape ? "landscape" : "portrait", pageMargins: 24, content },
      undefined,
      undefined,
      fonts,
    )
    .download(name + ".pdf")
}
