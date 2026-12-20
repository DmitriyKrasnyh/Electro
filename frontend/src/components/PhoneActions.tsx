import { useState } from "react"
import { Link, useNavigate, useLocation } from "react-router"
import { Camera, ClipboardPlus, Plus, ScanLine, MapPinned, FolderOpen, Images } from "lucide-react"
import { PhoneSheet } from "./PhoneSheet"

export function PhoneActions() {
  const [open, setOpen] = useState(false)
  const navigate = useNavigate()
  const { pathname, search } = useLocation()
  const room = pathname.match(/^\/rooms\/([^/]+)$/)?.[1]
  const system = pathname.match(/^\/systems\/([^/]+)$/)?.[1]
  const place = new URLSearchParams()
  if (room) place.set("room", room)
  if (system) {
    place.set("system", system)
    const floor = new URLSearchParams(search).get("floor")
    if (floor) place.set("floor", floor)
  }
  const close = () => setOpen(false)
  function pick(file?: File) {
    if (!file) return
    close()
    navigate("/hidden-works", { state: { file } })
  }
  return (
    <div className="phone-add">
      <button className="phone-trigger" aria-haspopup="dialog" type="button" onClick={() => setOpen(true)}>
        <Plus size={22} />
        Добавить
      </button>
      {open && (
        <PhoneSheet title="Быстрые действия" close={close}>
          <div className="sheet-links">
            <Link to={{ pathname: "/tasks/new", search: place.toString() }} onClick={close}>
              <ClipboardPlus />
              Новая задача
            </Link>
            {pathname !== "/hidden-works" && (
              <>
                <label>
                  <Camera />
                  Снять скрытые работы
                  <input
                    className="sr-only"
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={(e) => pick(e.target.files?.[0])}
                  />
                </label>
                <label>
                  <Images />
                  Добавить из галереи
                  <input className="sr-only" type="file" accept="image/*" onChange={(e) => pick(e.target.files?.[0])} />
                </label>
              </>
            )}
            <Link to="/grounding" onClick={close}>
              <MapPinned />
              Замер заземления
            </Link>
            <Link to="/labels" onClick={close}>
              <ScanLine />
              QR и маркировка
            </Link>
            <Link to="/documents" onClick={close}>
              <FolderOpen />
              Документы
            </Link>
          </div>
        </PhoneSheet>
      )}
    </div>
  )
}
