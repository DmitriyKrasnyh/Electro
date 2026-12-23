import { projectRows, getTasks } from "../lib/data"
import { Media } from "../components/PortalMedia"
import { useEffect } from "react"
import { useState } from "react"
import { Link } from "react-router"
import { useLoad } from "../hooks/useLoad"
import { db } from "../lib/db"
import { supabase } from "../lib/supabase"
import { getDirectories, getProjectObject } from "../lib/data"
import type { Entry } from "../lib/reportPdf"
import { PHOTO_TYPE_LABELS } from "../types"
import "./portal.css"

function day(value: string) {
  const d = new Date(value)
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-")
}
const stages = {
  laid: "Проложен",
  box: "Выведен в подрозетник",
  marked: "Промаркирован",
  terminated: "Оконечен",
  tested: "Проверен",
}
async function reportData() {
  const [project, dirs, tasks, history, lines, photos, site] = await Promise.all([
    getProjectObject(),
    getDirectories(),
    getTasks(),
    db.task_history.toArray(),
    projectRows(db.cable_lines.toArray()),
    db.photos.toArray(),
    projectRows(db.site_photos.toArray()),
  ])
  const byTask = new Map(tasks.map((t) => [t.id, t]))
  const entries: (Entry & { date: string; room: string; file?: string; local?: File; id: string })[] = []
  function add(
    id: string,
    time: string,
    room: string,
    floor: string,
    user: string,
    title: string,
    description: string,
    file?: string,
    local?: File,
  ) {
    if (!time) return
    const place =
      [dirs.floors.find((f) => f.id === floor)?.name, dirs.rooms.find((r) => r.id === room)?.name]
        .filter(Boolean)
        .join(" · ") || "Без помещения"
    const author = dirs.users.find((u) => u.id === user)?.name || "Не указан"
    entries.push({
      id,
      date: day(time),
      when: new Date(time).toLocaleString("ru", { dateStyle: "short", timeStyle: "short" }),
      place,
      room,
      author,
      title,
      description,
      file,
      local,
    })
  }
  for (const h of history) {
    const task = byTask.get(h.task)
    if (task && h.field === "status" && ["Сдано", "Проверено", "Смонтировано"].includes(h.new_value))
      add(h.id, h.changed_at, task.room, task.floor, h.user, task.title, h.new_value)
  }
  for (const l of lines)
    for (const k of Object.keys(stages) as (keyof typeof stages)[])
      if (l[`${k}_at`])
        add(
          l.id + k,
          l[`${k}_at`],
          l.room,
          l.floor,
          l[`${k}_by`],
          l.marking + " · " + stages[k],
          l.from_point + " → " + l.to_point,
        )
  for (const p of photos) {
    const t = byTask.get(p.task)
    if (t)
      add(
        p.id,
        p.taken_at || p.created,
        t.room,
        t.floor,
        p.author,
        t.title,
        PHOTO_TYPE_LABELS[p.type] + " · " + p.comment,
        p.file,
        p.localFile,
      )
  }
  for (const p of site)
    add(p.id, p.taken_at || p.created, p.room, p.floor, p.author, "Скрытые работы", p.comment, p.file, p.localFile)
  return {
    entries: entries.sort((a, b) => b.date.localeCompare(a.date) || b.when.localeCompare(a.when)),
    dirs,
    project,
  }
}
export default function Reports() {
  const { data, error } = useLoad(reportData, [])
  const [photo, setPhoto] = useState(false)
  const [from, setFrom] = useState("")
  const [to, setTo] = useState(day(new Date().toISOString()))
  const [room, setRoom] = useState("")
  const [company, setCompany] = useState("Электромонтаж")
  const [logo, setLogo] = useState<File>()
  const [ids, setIds] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState("")
  const entries =
    data?.entries.filter(
      (e) =>
        (e.file !== undefined) === photo &&
        (!from || e.date >= from) &&
        (!to || e.date <= to) &&
        (!room || room === e.room),
    ) ?? []
  const selected = entries.filter((e) => !photo || ids.includes(e.id))
  async function save() {
    setBusy(true)
    setProblem("")
    try {
      const { makeReport } = await import("../lib/reportPdf")
      const rows: Entry[] = []
      for (const e of selected) {
        let file: Blob | undefined = e.local
        if (photo && !file) {
          const result = await supabase.storage.from("photos").download(e.file!)
          if (result.error) throw result.error
          file = result.data
        }
        rows.push({ ...e, photo: file })
      }
      await makeReport(
        rows,
        data?.project?.name || "Объект",
        (from || "Начало работ") + " — " + (to || "сегодня"),
        company,
        logo,
      )
    } catch {
      setProblem("Не удалось создать PDF. Проверьте снимки, логотип и подключение.")
    } finally {
      setBusy(false)
    }
  }
  return (
    <main className="portal">
      <header>
        <Link to="/">← Главная</Link>
        <h1 className="mt-4">Отчёты объекта</h1>
      </header>
      <div className="flex gap-2">
        {["Журнал", "Фотоотчёт"].map((n, i) => (
          <button className={"btn " + (photo === !!i ? "btn-primary" : "")} key={n} onClick={() => setPhoto(!!i)}>
            {n}
          </button>
        ))}
      </div>
      <section className="grid gap-3">
        <div className="grid gap-2 sm:grid-cols-2">
          <label>
            С <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label>
            По <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </label>
        </div>
        <select aria-label="Помещение" value={room} onChange={(e) => setRoom(e.target.value)}>
          <option value="">Все помещения</option>
          {data?.dirs.rooms.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>
        <details>
          <summary>Оформление PDF</summary>
          <input className="my-2 w-full" maxLength={70} value={company} onChange={(e) => setCompany(e.target.value)} />
          <label>
            Логотип{" "}
            <input
              className="w-full"
              type="file"
              accept="image/png,image/jpeg"
              onChange={(e) => setLogo(e.target.files?.[0])}
            />
          </label>
        </details>
        {photo ? (
          <>
            <p>
              В PDF попадут выбранные фото с комментариями, включая неопубликованные. Права организаций не изменятся.
            </p>
            <button className="underline" onClick={() => setIds(selected.length ? [] : entries.map((e) => e.id))}>
              {selected.length ? "Снять выбор" : "Выбрать все"}
            </button>
          </>
        ) : (
          <p>
            Переходы к монтажу, проверке и сдаче из истории задач, а также действующие отметки этапов кабельного
            журнала.
          </p>
        )}
        <button className="btn btn-primary" disabled={busy || !selected.length} onClick={save}>
          {busy ? "Подготовка…" : "Скачать PDF · " + selected.length}
        </button>
        {problem && <p role="alert">{problem}</p>}
      </section>
      {error ? (
        <p>Ошибка чтения данных</p>
      ) : !data ? (
        <p>Загрузка…</p>
      ) : !entries.length ? (
        <p>За выбранный период записей нет.</p>
      ) : null}
      {entries.map((e) => (
        <section key={e.id}>
          <label className="block">
            {photo && (
              <>
                <input
                  type="checkbox"
                  checked={ids.includes(e.id)}
                  onChange={() => setIds(ids.includes(e.id) ? ids.filter((i) => i !== e.id) : [...ids, e.id])}
                />{" "}
                <span>В отчёт</span>
                <Thumbnail file={e.file!} local={e.local} />
              </>
            )}
            <small>
              {e.when} · {e.author}
            </small>
            <strong>{e.title}</strong>
            <p>{e.description}</p>
            <small>{e.place}</small>
          </label>
        </section>
      ))}
    </main>
  )
}
function Thumbnail({ file, local }: { file: string; local?: File }) {
  const [url, setUrl] = useState("")
  useEffect(() => {
    if (!local) return
    const src = URL.createObjectURL(local)
    setUrl(src)
    return () => URL.revokeObjectURL(src)
  }, [local])
  return (
    <div className="my-2 h-48">
      {local ? <img className="h-full" src={url} alt="Снимок" /> : <Media bucket="photos" file={file} alt="Снимок" />}
    </div>
  )
}
