export type Point = { x: number; y: number }
export function lineLength(points: Point[], ratio: number) {
  return points
    .slice(1)
    .reduce((sum, p, i) => sum + Math.hypot(p.x - points[i].x, (p.y - points[i].y) * ratio) / 100, 0)
}
export function snapPoint(p: Point, prev: Point | undefined, ratio: number, step: number) {
  if (!prev || !step) return p
  const a = (step * Math.PI) / 180
  const angle = Math.round(Math.atan2((p.y - prev.y) * ratio, p.x - prev.x) / a) * a
  const x = Math.cos(angle),
    y = Math.sin(angle) / ratio
  const max = (at: number, d: number) => (Math.abs(d) < 1e-10 ? Infinity : (d > 0 ? 100 - at : -at) / d)
  const len = Math.min(lineLength([prev, p], ratio) * 100, max(prev.x, x), max(prev.y, y))
  return { x: +(prev.x + x * len).toFixed(4), y: +(prev.y + y * len).toFixed(4) }
}
export function kopecks(quantity: number, rate: number) {
  return (BigInt(Math.round(quantity * 1000)) * BigInt(Math.round(rate * 100)) + 500n) / 1000n
}
export function isoDayIndex(day: string) {
  return Math.floor(Date.parse(day.slice(0, 10) + "T00:00:00Z") / 86400000)
}
export function dayString(n: number) {
  return new Date(n * 86400000).toISOString().slice(0, 10)
}
