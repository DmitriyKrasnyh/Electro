import { useState, type ChangeEvent } from "react"
import { Link, useNavigate } from "react-router"
import { CameraIcon, CloseIcon, PlusIcon } from "./icons"

// Кнопка «+» на главной: что добавить — задачу, фото скрытых работ или замер.
// Фото снимается сразу отсюда, подписать его предложит экран скрытых работ.
// Странице с этой кнопкой нужен нижний отступ pb-24.
export function QuickAddButton() {
  const [open, setOpen] = useState(false)
  const navigate = useNavigate()

  function handlePhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ""
    setOpen(false)
    if (file) navigate("/hidden-works", { state: { file } })
  }

  return (
    <div className="fixed inset-x-0 bottom-0 z-10 border-t-2 border-gray-950 bg-white p-2">
      <div className="mx-auto max-w-3xl space-y-2">
        {open && (
          <div className="grid gap-2">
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
        <button type="button" className={`btn w-full ${open ? "" : "btn-primary"}`} aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? <CloseIcon /> : <PlusIcon />}
          {open ? "Закрыть" : "Добавить"}
        </button>
      </div>
    </div>
  )
}
