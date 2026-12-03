import { useState } from "react"

// Масштаб рисунков щита. На телефоне по умолчанию мельче, чтобы было видно больше аппаратов;
// выбранный масштаб запоминается на устройстве.
const KEY = "electro:drawing-scale"
const STEPS = [0.4, 0.5, 0.6, 0.75, 0.9, 1, 1.25]

function initial(): number {
  try {
    const saved = Number(localStorage.getItem(KEY))
    if (STEPS.includes(saved)) return saved
  } catch {
    // без сохранения — по ширине экрана
  }
  return window.innerWidth < 640 ? 0.6 : 1
}

export function useDrawingScale() {
  const [scale, setScale] = useState(initial)
  const change = (direction: 1 | -1) => {
    const index = STEPS.indexOf(scale)
    const next = STEPS[Math.min(STEPS.length - 1, Math.max(0, (index === -1 ? 5 : index) + direction))]
    setScale(next)
    try {
      localStorage.setItem(KEY, String(next))
    } catch {
      // масштаб просто не запомнится
    }
  }
  return { scale, zoomIn: () => change(1), zoomOut: () => change(-1), canZoomIn: scale < STEPS[STEPS.length - 1], canZoomOut: scale > STEPS[0] }
}
