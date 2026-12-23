import { useEffect, useState } from "react"
import { Link } from "react-router"
import { FileText, X, ArrowUpRight } from "lucide-react"
import { useLoad } from "../hooks/useLoad"
import { db } from "../lib/db"
import { getPhotos, getRoomData } from "../lib/data"
import { hasPlanPoint } from "../lib/format"
import { PhotoViewer } from "./PhotoViewer"
import { SYSTEM_LABELS, type Room } from "../types"
import { LoadStatus } from "./LoadStatus"

export function RoomPassport({ room, close, hideDone }: { room: Room; close: () => void; hideDone: boolean }) {
  const [tab, setTab] = useState("Паспорт")
  const [selected, select] = useState("")
  const [qr, setQR] = useState("")
  const path = "/rooms/" + room.id
  useEffect(() => {
    let active = true
    import("qrcode")
      .then((m) => m.default.toDataURL(location.origin + path, { width: 240, margin: 2 }))
      .then((url) => {
        if (active) setQR(url)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [path])
  const { data, error, reload } = useLoad(async () => {
    const base = await getRoomData(room.id)
    const [docs, sets] = await Promise.all([
      db.documents.filter((d) => d.object === base.floor?.object).toArray(),
      Promise.all(base.tasks.map((t) => getPhotos(t.id))),
    ])
    return {
      ...base,
      docs,
      photos: [...base.sitePhotos, ...sets.flat()].sort((a, b) => b.created.localeCompare(a.created)),
    }
  }, [room.id])
  if (!data) return <LoadStatus error={error} onRetry={reload} />
  const { docs, photos } = data
  const tasks = data.tasks.filter((t) => !hideDone || t.status !== "done")
  const index = photos.findIndex((p) => p.id === selected)
  return (
    <div className="passport">
      <div className="cp-heading">
        <h2>{room.name}</h2>
        <button aria-label="Закрыть паспорт" onClick={close}>
          <X size={18} />
        </button>
      </div>
      <small>
        {data.floor?.name}
        {!hasPlanPoint(room) && " · Нет точки на плане"}
      </small>
      <nav>
        {["Паспорт", "Документы", "Фото"].map((item, i) => (
          <button key={item} aria-pressed={tab === item} onClick={() => setTab(item)}>
            {item}
            {i > 0 && " · " + (i === 1 ? docs.length : photos.length)}
          </button>
        ))}
      </nav>
      {tab === "Паспорт" && (
        <>
          <h3>Работы · {tasks.length}</h3>
          {tasks.map((t) => (
            <Link className="cp-row" key={t.id} to={"/tasks/" + t.id}>
              <span>
                {t.title}
                <small>{SYSTEM_LABELS[t.system]}</small>
              </span>
              <ArrowUpRight size={16} />
            </Link>
          ))}
          <Link className="cp-row" to={path}>
            <span>Карточка помещения</span>
            <ArrowUpRight size={16} />
          </Link>
        </>
      )}
      {tab === "Документы" && (
        <>
          <h3>Документы объекта · {docs.length}</h3>
          {docs.map((d) => (
            <Link key={d.id} to={"/documents/" + d.id} className="cp-row">
              <FileText size={17} />
              <span>{d.title}</span>
            </Link>
          ))}
        </>
      )}
      {tab !== "Документы" && (
        <>
          <h3>Фотографии · {photos.length}</h3>
          <div className="room-photos">
            {photos.slice(0, tab === "Фото" ? photos.length : 3).map((p, i) => (
              <button key={p.id} onClick={() => select(p.id)}>
                <img loading="lazy" src={p.thumbUrl} alt={p.comment || "Фото " + (i + 1)} />
              </button>
            ))}
          </div>
        </>
      )}
      {qr && (
        <a href={qr} download={"QR-" + room.name + ".png"} className="room-code">
          <img src={qr} alt="" />
          <span>
            QR-код помещения<small>Скачать PNG</small>
          </span>
        </a>
      )}
      {index >= 0 && (
        <PhotoViewer
          photos={photos}
          users={data.directories.users}
          index={index}
          onSelect={select}
          onClose={() => select("")}
          titleOf={() => room.name}
        />
      )}
    </div>
  )
}
