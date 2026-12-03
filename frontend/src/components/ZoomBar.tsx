// Кнопки масштаба рисунка щита.
export function ZoomBar({
  scale,
  zoomIn,
  zoomOut,
  canZoomIn,
  canZoomOut,
}: {
  scale: number
  zoomIn: () => void
  zoomOut: () => void
  canZoomIn: boolean
  canZoomOut: boolean
}) {
  return (
    <div className="flex items-center gap-2" role="group" aria-label="Масштаб рисунка">
      <button type="button" className="btn min-h-11 w-11 px-0 text-xl" aria-label="Мельче" disabled={!canZoomOut} onClick={zoomOut}>
        −
      </button>
      <span className="w-14 text-center text-base font-semibold tabular-nums">{Math.round(scale * 100)} %</span>
      <button type="button" className="btn min-h-11 w-11 px-0 text-xl" aria-label="Крупнее" disabled={!canZoomIn} onClick={zoomIn}>
        +
      </button>
    </div>
  )
}
