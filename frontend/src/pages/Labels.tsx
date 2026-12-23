import { projectRows, getDirectories } from "../lib/data"
import { useState } from "react"
import { useNavigate } from "react-router"
import { PageHeader } from "../components/PageHeader"
import { useLoad } from "../hooks/useLoad"
import { db } from "../lib/db"
import type { Tag } from "../lib/print2"
import { records, useOperations } from "../lib/operations"

export default function Labels() {
  const navigate = useNavigate()
  const [kind, setKind] = useState("Помещения")
  const [base, setBase] = useState(location.origin)
  const [q, setQ] = useState("")
  const [selected, setSelected] = useState<string[]>([])
  const [w, setW] = useState(64)
  const [h, setH] = useState(32)
  const [roll, setRoll] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState("")
  const { data } = useLoad(async () => {
    const [rooms, floors, panels, lines] = await Promise.all([
      getDirectories().then((d) => d.rooms),
      projectRows(db.floors.toArray()),
      projectRows(db.panels.toArray()),
      projectRows(db.cable_lines.toArray()),
    ])
    return { rooms, floors, panels, lines }
  }, [])
  const devices = useOperations(() =>
    records<{ id: string; floor: string; kind: string; title: string }>("plan_features"),
  )
  const floor = (id: string) => data?.floors.find((f) => f.id === id)?.name || ""
  const tags: Tag[] =
    kind === "Оборудование"
      ? (devices.data ?? [])
          .filter((device) => floor(device.floor))
          .filter((f) => f.kind === "equipment")
          .map((f) => ({
            title: f.title,
            subtitle: floor(f.floor),
            path: "/floors/" + f.floor + "/layers?feature=" + f.id,
          }))
      : kind === "Помещения"
        ? (data?.rooms ?? []).map((r) => ({ title: r.name, subtitle: floor(r.floor), path: "/rooms/" + r.id }))
        : kind === "Щиты"
          ? (data?.panels ?? []).map((p) => ({
              title: p.name,
              subtitle: floor(p.floor) + " · " + (data?.rooms.find((r) => r.id === p.room)?.name ?? ""),
              path: "/panels/" + p.id,
            }))
          : (data?.lines ?? []).map((l) => ({
              title: l.marking,
              subtitle: l.from_point + " → " + l.to_point + " · " + l.cable_brand,
              path: "/cables?q=" + encodeURIComponent(l.marking),
            }))
  const shown = tags.filter((t) => (t.title + " " + t.subtitle).toLowerCase().includes(q.toLowerCase()))
  const chosen = tags.filter((t) => selected.includes(t.path))
  async function print() {
    setBusy(true)
    setMessage("")
    try {
      const b = new URL(base)
      if (!["https:", "http:"].includes(b.protocol) || b.origin !== base.replace(/\/$/, "")) throw Error()
      const { labelsPdf } = await import("../lib/print2")
      await labelsPdf(chosen, b.origin, w, h, roll)
    } catch {
      setMessage("Проверьте адрес приложения и размер этикеток.")
    } finally {
      setBusy(false)
    }
  }
  async function scan(file: File) {
    try {
      const { default: decode } = await import("jsqr")
      const img = await createImageBitmap(file)
      const canvas = document.createElement("canvas"),
        ratio = Math.min(1, 2000 / Math.max(img.width, img.height))
      const width = (canvas.width = Math.round(img.width * ratio)),
        height = (canvas.height = Math.round(img.height * ratio))
      const ctx = canvas.getContext("2d")!
      ctx.drawImage(img, 0, 0, width, height)
      img.close()
      const found = decode(ctx.getImageData(0, 0, width, height).data, width, height)
      const link = new URL(found?.data || "")
      if (!/^\/(rooms|panels|floors)\/[a-zA-Z0-9-]+(\/layers)?$/.test(link.pathname) && link.pathname !== "/cables")
        throw Error()
      navigate(link.pathname + link.search)
    } catch {
      setMessage("Код Electro не распознан. Снимите его крупнее.")
    }
  }
  return (
    <>
      <PageHeader title="QR и маркировка" backTo="/" />
      <main className="page ops">
        <label className="btn">
          Сканировать QR с фото
          <input
            type="file"
            capture="environment"
            accept="image/*"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void scan(f)
              e.target.value = ""
            }}
          />
        </label>
        <div className="chips">
          {["Помещения", "Щиты", "Кабели", "Оборудование"].map((n) => (
            <button
              key={n}
              aria-pressed={kind === n}
              onClick={() => {
                setKind(n)
                setSelected([])
                setQ("")
              }}
            >
              {n}
            </button>
          ))}
        </div>
        <form
          className="panel"
          onSubmit={(e) => {
            e.preventDefault()
            void print()
          }}
        >
          <label>
            Адрес приложения
            <input type="url" required className="field" value={base} onChange={(e) => setBase(e.target.value)} />
          </label>
          {/localhost|127\.0\.0\.1/.test(base) && (
            <small>
              Для печати на объекте укажите адрес опубликованного приложения. Этот адрес работает только на текущем
              компьютере.
            </small>
          )}
          <div className="form-grid">
            <label>
              Лист
              <select className="field" onChange={(e) => setRoll(e.target.value === "roll")}>
                <option>A4</option>
                <option value="roll">Рулон</option>
              </select>
            </label>
            <label>
              Ширина, мм
              <input
                className="field"
                required
                type="number"
                min={40}
                max={190}
                value={w || ""}
                onChange={(e) => setW(+e.target.value)}
              />
            </label>
            <label>
              Высота, мм
              <input
                className="field"
                required
                type="number"
                min={20}
                max={100}
                value={h || ""}
                onChange={(e) => setH(+e.target.value)}
              />
            </label>
          </div>
          <button className="btn btn-primary" disabled={busy || !chosen.length}>
            Скачать PDF · {chosen.length}
          </button>
          <small>Печатайте в масштабе 100%. Длинные названия сокращаются.</small>
        </form>
        <p role="status">{message || (kind === "Оборудование" && devices.message)}</p>
        <input className="field" placeholder="Поиск по этикеткам" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn" onClick={() => setSelected(selected.length ? [] : shown.map((t) => t.path))}>
          {selected.length ? "Снять выбор" : "Выбрать все · " + shown.length}
        </button>
        <div className="menu-grid">
          {shown.map((t) => (
            <label className="panel" key={t.path}>
              <input
                type="checkbox"
                checked={selected.includes(t.path)}
                onChange={() =>
                  setSelected(selected.includes(t.path) ? selected.filter((v) => v !== t.path) : [...selected, t.path])
                }
              />{" "}
              <b>{t.title}</b>
              <small className="block">{t.subtitle}</small>
            </label>
          ))}
        </div>
      </main>
    </>
  )
}
