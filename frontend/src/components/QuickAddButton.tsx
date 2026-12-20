import { useRef, useEffect, useState, type ChangeEvent } from "react"
import { Link, useNavigate } from "react-router"
import { CameraIcon, CloseIcon, PlusIcon } from "./icons"

// Фото снимается сразу отсюда, подписать его предложит экран скрытых работ.
export function QuickAddButton() {
  const [open, setOpen] = useState(false)
  const navigate = useNavigate()
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    function outside(e: PointerEvent) {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false)
    }
    document.addEventListener("pointerdown", outside)
    document.addEventListener("keydown", escape)
    return () => {
      document.removeEventListener("pointerdown", outside)
      document.removeEventListener("keydown", escape)
    }
  }, [open])

  function handlePhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ""
    setOpen(false)
    if (file) navigate("/hidden-works", { state: { file } })
  }

  return (
    <div ref={root} className="quick-add">
      <button
        type="button"
        className={`btn ${open ? "" : "btn-primary"}`}
        aria-label={open ? "Закрыть" : "Добавить"}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {open ? <CloseIcon /> : <PlusIcon />}
        <span>{open ? "Закрыть" : "Добавить"}</span>
      </button>
      {open && (
        <div className="quick-menu">
          <Link to="/tasks/new" className="btn w-full">
            Задача
          </Link>
          <label className="btn w-full">
            <CameraIcon />
            Фото скрытых работ
            <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={handlePhoto} />
          </label>
          <Link to="/grounding" className="btn w-full">
            Замер заземления
          </Link>
        </div>
      )}
    </div>
  )
}
