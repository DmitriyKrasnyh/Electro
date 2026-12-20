import { lineLength, snapPoint } from "../lib/metrics"
import { useOperations, records } from "../lib/operations"
import { useEffect, useState } from "react"
import { Link, useParams } from "react-router"
import { PlanViewer, type PlanLabel } from "../components/PlanViewer"
import { PageHeader } from "../components/PageHeader"
import { Media } from "../components/PortalMedia"
import { getPlanData } from "../lib/data"
import { db } from "../lib/db"
import { useLoad } from "../hooks/useLoad"
import { usePlanImage } from "../hooks/usePlanImage"
import { useCurrentUser } from "../lib/auth"
import { supabase } from "../lib/supabase"

const layers = {
  room: "Помещения",
  task: "Задачи",
  photo: "Фото",
  panel: "Щиты",
  equipment: "Оборудование",
  cable: "Трассы",
}
type Kind = keyof typeof layers
type FeatureKind = Exclude<Kind, "room" | "task">
type Point = { x: number; y: number }
type Shape = {
  version: number
  color: string
  thickness: number
  extra: number
  id: string
  kind: FeatureKind
  title: string
  points: Point[]
  ref: string | null
  author: string
}
const badges = { panel: "Щ", equipment: "О", photo: "Ф", cable: "К" }
const colors = { panel: "bg-yellow-300", equipment: "bg-cyan-300", photo: "bg-fuchsia-200", cable: "bg-orange-300" }
const kinds = Object.keys(layers) as Kind[]
export default function Layers() {
  const { id = "" } = useParams()
  const user = useCurrentUser()
  const { data } = useLoad(async () => {
    const base = await getPlanData(id)
    const [panels, site, photos] = await Promise.all([
      db.panels.toArray(),
      db.site_photos.toArray(),
      db.photos.toArray(),
    ])
    return {
      ...base,
      panels: panels.filter((p) => p.floor === id),
      photos: [
        ...site.filter((p) => p.floor === id),
        ...photos.filter((p) => base.tasks.some((t) => t.id === p.task)),
      ].filter((p) => p.file && !p.localFile),
    }
  }, [id])
  const { url, failed } = usePlanImage(data?.plan)
  const [live, setShapes] = useState<Shape[]>([])
  const [visible, setVisible] = useState(kinds)
  const [kind, setKind] = useState<FeatureKind>()
  const [title, setTitle] = useState("")
  const [ref, setRef] = useState("")
  const [points, setPoints] = useState<Point[]>([])
  const [selected, setSelected] = useState(() => {
    const feature = new URLSearchParams(location.search).get("feature")
    return feature ? "equipment" + feature : ""
  })
  const [cached, setCached] = useState(false)
  const [editing, setEditing] = useState<Shape>()
  const [ratio, setRatio] = useState(1)
  const [angle, setAngle] = useState(0)
  const [color, setColor] = useState("#ea580c")
  const [thickness, setThickness] = useState(4)
  const [extra, setExtra] = useState(0)
  const [vertex, setVertex] = useState(-1)
  const [undo, setUndo] = useState<Point[][]>([])
  const [calibrate, setCalibrate] = useState(false)
  const [wide, setWide] = useState(false)
  const [edition, setEdition] = useState("")
  const sheet = data?.floor.plan
  const config = useOperations(async () => {
    const [scales, editions] = await Promise.all([
      records<{ id: string; plan: string; metres: number }>("plan_scales"),
      records<{ id: string; floor: string; plan: string; title: string; features: Shape[] }>("plan_editions"),
    ])
    return { scales, editions }
  })
  const editions = config.data?.editions.filter((e) => e.floor === id && e.plan === sheet) ?? []
  const shapes = editions.find((e) => e.id === edition)?.features ?? live
  const metres = config.data?.scales.find((e) => e.id === id && e.plan === sheet)?.metres
  useEffect(() => {
    if (!url) return
    const img = new Image()
    img.onload = () => setRatio(img.naturalHeight / img.naturalWidth)
    img.src = url
  }, [url])
  function tap(x: number, y: number) {
    if (!kind && !calibrate) {
      setSelected("")
      return
    }
    const p = { x, y }
    setUndo((history) => [...history.slice(-49), points])
    if (calibrate) {
      setPoints(points.length === 2 ? [p] : [...points, p])
      return
    }
    if (kind !== "cable") {
      setPoints([p])
      return
    }
    const next = snapPoint(p, points[vertex < 0 ? points.length - 1 : vertex - 1], ratio, angle)
    if (vertex < 0) setPoints([...points, next])
    else {
      setPoints(points.map((v, i) => (i === vertex ? next : v)))
      setVertex(-1)
    }
  }
  async function setScale() {
    const distance = Number(prompt("Известное расстояние между точками, м")?.replace(",", "."))
    const length = lineLength(points, ratio)
    if (!(distance > 0 && length > 0 && Number.isFinite(distance)))
      return setMessage("Нужны разные точки и положительная длина.")
    if (await config.run(() => supabase.from("plan_scales").upsert({ id, plan: sheet, metres: distance / length })))
      reset()
  }
  function changeShape(s: Shape) {
    reset()
    setKind(s.kind)
    setEditing(s)
    setTitle(s.title)
    setRef(s.ref || "")
    setPoints(s.points)
    setColor(s.color)
    setThickness(s.thickness)
    setExtra(s.extra)
  }
  async function exportPdf() {
    setBusy(true)
    try {
      const { planPdf } = await import("../lib/print2")
      await planPdf(url, data?.floor.name || "План", labels, paths)
    } catch {
      setMessage("Не удалось подготовить PDF.")
    } finally {
      setBusy(false)
    }
  }
  const [message, setMessage] = useState("")
  const [busy, setBusy] = useState(false)
  const [version, setVersion] = useState(0)
  useEffect(() => {
    let active = true
    const cacheKey = "layers:" + id + ":" + sheet
    async function readShapes() {
      const saved = await db.meta.get(cacheKey)
      if (saved && active) {
        setShapes(JSON.parse(saved.value))
        setCached(true)
      }
      await supabase
        .from("plan_features")
        .select("*")
        .eq("floor", id)
        .order("created")
        .then(({ data, error }) => {
          if (!active) return
          if (error)
            setMessage(
              saved
                ? "Разметка из памяти устройства. Для правок нужна сеть."
                : "Для дополнительных слоёв нужна связь. Обновите страницу.",
            )
          else {
            setCached(false)
            if (sheet) void db.meta.put({ key: cacheKey, value: JSON.stringify(data) })
            setShapes(
              (data as Shape[]).filter((s) => s.points.every((p) => Number.isFinite(p?.x) && Number.isFinite(p?.y))),
            )
          }
        })
    }
    if (sheet) void readShapes()
    return () => {
      active = false
    }
  }, [id, version, sheet])
  const rooms = data?.directories.rooms.filter((r) => r.floor === id) ?? []
  const labels: (PlanLabel & { kind: Kind; title: string; link?: string; file?: string; shape?: Shape })[] = []
  function add(
    type: Kind,
    uid: string,
    name: string,
    point: Point,
    text: string,
    color: string,
    link?: string,
    file?: string,
    shape?: Shape,
  ) {
    if (visible.includes(type) && (point.x || point.y))
      labels.push({
        kind: type,
        id: type + uid,
        title: name,
        x: point.x,
        y: point.y,
        text,
        color,
        highlighted: selected === type + uid,
        link,
        file,
        shape,
      })
  }
  for (const r of rooms)
    add("room", r.id, r.name, { x: r.plan_x, y: r.plan_y }, r.name.split(" ")[0], "bg-white", "/rooms/" + r.id)
  for (const t of data?.tasks ?? [])
    add("task", t.id, t.title, { x: t.plan_x, y: t.plan_y }, "З", "bg-blue-700 text-white", "/tasks/" + t.id)
  for (const p of data?.panels ?? []) {
    const r = rooms.find((r) => r.id === p.room)
    if (r && !shapes.some((s) => s.kind === "panel" && s.ref === p.id))
      add("panel", p.id, p.name + " · по помещению", { x: r.plan_x, y: r.plan_y }, "Щ", colors.panel, "/panels/" + p.id)
  }
  for (const p of data?.photos ?? []) {
    if (shapes.some((s) => s.kind === "photo" && s.ref === p.file)) continue
    const t = "task" in p ? data?.tasks.find((t) => t.id === p.task) : undefined
    const r = rooms.find((r) => r.id === ("room" in p ? p.room : t?.room))
    const pos = t && (t.plan_x || t.plan_y) ? t : r
    if (pos)
      add(
        "photo",
        p.id,
        (p.comment || t?.title || "Фото") + " · по задаче или помещению",
        { x: pos.plan_x, y: pos.plan_y },
        "Ф",
        colors.photo,
        undefined,
        p.file,
      )
  }
  for (const s of shapes)
    add(
      s.kind,
      s.id,
      s.title,
      s.points[0],
      badges[s.kind],
      colors[s.kind],
      s.kind === "panel" && s.ref ? "/panels/" + s.ref : undefined,
      s.kind === "photo" ? s.ref || undefined : undefined,
      s,
    )
  const chosen = labels.find((l) => l.id === selected)
  const paths = shapes
    .filter((s) => s.kind === "cable" && visible.includes("cable") && s.id !== editing?.id)
    .map((s) => ({ points: s.points, color: chosen?.shape === s ? "#0369a1" : s.color, thickness: s.thickness }))
  if (kind === "cable" || calibrate) paths.push({ points, color, thickness })
  const options =
    kind === "photo"
      ? data?.photos.map((p) => ({
          id: p.file,
          name: new Date(p.taken_at || p.created).toLocaleString("ru") + " " + p.comment,
        }))
      : kind === "panel"
        ? data?.panels
        : kind === "cable"
          ? data?.cableLines.filter((l) => l.floor === id).map((l) => ({ id: l.id, name: l.marking }))
          : []
  function reset() {
    setEditing(undefined)
    setColor("#ea580c")
    setThickness(4)
    setExtra(0)
    setUndo([])
    setVertex(-1)
    setCalibrate(false)
    setKind(undefined)
    setPoints([])
    setTitle("")
    setRef("")
    setSelected("")
    setMessage("")
  }
  async function save(remove?: string) {
    if (!navigator.onLine) return setMessage("Нет связи. Верните подключение и повторите сохранение.")
    setBusy(true)
    const table = supabase.from("plan_features")
    const values = { title: title.trim(), points, ref: ref || null, color, thickness, extra }
    const result = remove
      ? await table.delete().eq("id", remove).eq("version", chosen?.shape?.version).select().single()
      : editing
        ? await table
            .update({ ...values, version: editing.version + 1 })
            .eq("id", editing.id)
            .eq("version", editing.version)
            .select()
            .single()
        : await table.insert({ floor: id, kind, ...values })
    setBusy(false)
    if (result.error) return setMessage("Изменения не сохранены. Проверьте сеть, права и наличие более свежей версии.")
    reset()
    setVersion((v) => v + 1)
  }
  return (
    <div className="flex h-dvh flex-col">
      {!wide && <PageHeader title="Слои плана" backTo={`/floors/${id}/plan`} />}
      <div className="flex gap-2 overflow-auto bg-white p-2">
        <button className="btn" onClick={() => setWide(!wide)}>
          {wide ? "Вернуться" : "Развернуть"}
        </button>
        {!kind && !calibrate && (
          <button className="btn" disabled={!url || busy} onClick={exportPdf}>
            PDF
          </button>
        )}
        {!wide &&
          kinds.map((k) => (
            <button
              key={k}
              className={"btn min-h-10 " + (visible.includes(k) ? "btn-primary" : "")}
              aria-pressed={visible.includes(k)}
              onClick={() => setVisible(visible.includes(k) ? visible.filter((t) => t !== k) : [...visible, k])}
            >
              {layers[k]}
            </button>
          ))}
      </div>
      <main className="relative min-h-0 flex-1">
        {url ? (
          <PlanViewer
            imageUrl={url}
            paths={paths}
            labels={labels}
            markers={[]}
            focus={null}
            selectedId={null}
            draft={points.at(-1) ?? null}
            onTapLabel={
              kind || calibrate
                ? undefined
                : (id) => {
                    setSelected(id)
                    setWide(false)
                  }
            }
            onTapPlan={tap}
          />
        ) : (
          <p>{failed ? "План недоступен" : "Загрузка плана…"}</p>
        )}
      </main>
      {!wide && (
        <div className="max-h-[45dvh] space-y-2 overflow-auto bg-white p-3">
          {message && <p role="alert">{message}</p>}
          {cached && (
            <button
              className="underline"
              onClick={() => {
                setMessage("")
                setVersion((v) => v + 1)
              }}
            >
              Обновить разметку
            </button>
          )}
          {config.message && <p role="status">{config.message}</p>}
          {calibrate ? (
            <>
              <p>Выберите на плане две точки с известным расстоянием. Выбрано {points.length} из 2.</p>
              <button className="btn" onClick={reset}>
                Отмена
              </button>
              <button disabled={points.length !== 2 || config.busy} className="btn btn-primary" onClick={setScale}>
                Задать масштаб
              </button>
            </>
          ) : kind ? (
            <>
              <p>
                {layers[kind]} ·{" "}
                {kind === "cable"
                  ? "Укажите повороты трассы. Точек " + points.length
                  : "Нажмите на плане для размещения"}
              </p>
              {kind === "cable" && (
                <>
                  <div className="form-grid">
                    <label>
                      Угол
                      <select className="field" value={angle} onChange={(e) => setAngle(+e.target.value)}>
                        <option value="0">Свободно</option>
                        <option value="45">45°</option>
                        <option value="90">90°</option>
                      </select>
                    </label>
                    <label>
                      Правка
                      <select className="field" value={vertex} onChange={(e) => setVertex(+e.target.value)}>
                        <option value="-1">Продолжить</option>
                        {points.map((_, i) => (
                          <option key={i} value={i}>
                            Перенести точку {i + 1}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Цвет
                      <input className="field" type="color" value={color} onChange={(e) => setColor(e.target.value)} />
                    </label>
                    <label>
                      Толщина {thickness}
                      <input
                        className="w-full"
                        type="range"
                        min={1}
                        max={12}
                        value={thickness}
                        onChange={(e) => setThickness(+e.target.value)}
                      />
                    </label>
                    <label>
                      Подъёмы и запас, м
                      <input
                        type="number"
                        step=".01"
                        min="0"
                        className="field"
                        value={extra}
                        onChange={(e) => setExtra(+e.target.value)}
                      />
                    </label>
                  </div>
                  <p>
                    {metres
                      ? "Расчётная длина " + (lineLength(points, ratio) * metres + extra).toFixed(2) + " м"
                      : "Масштаб не задан"}
                  </p>
                </>
              )}
              {kind !== "equipment" && (
                <select
                  className="field"
                  value={ref}
                  onChange={(e) => {
                    setRef(e.target.value)
                    setTitle(options?.find((o) => o.id === e.target.value)?.name.slice(0, 160) ?? "")
                  }}
                >
                  <option value="">{kind === "photo" ? "Выберите отправленное фото" : "Без привязки"}</option>
                  {options?.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              )}
              {kind === "photo" && ref && (
                <div className="h-28">
                  <Media key={ref} bucket="photos" file={ref} alt="Фото" />
                </div>
              )}
              <input
                className="field"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Название"
                maxLength={160}
              />
              <div className="flex flex-wrap gap-2">
                <button className="btn" onClick={reset}>
                  Отмена
                </button>
                {kind === "cable" && (
                  <button
                    className="btn"
                    disabled={!undo.length}
                    onClick={() => {
                      setPoints(undo.at(-1) ?? [])
                      setUndo(undo.slice(0, -1))
                      setVertex(-1)
                    }}
                  >
                    Шаг назад
                  </button>
                )}
                <button
                  className="btn btn-primary"
                  disabled={
                    busy ||
                    extra < 0 ||
                    !title.trim() ||
                    points.length < (kind === "cable" ? 2 : 1) ||
                    (kind === "photo" && !ref)
                  }
                  onClick={() => save()}
                >
                  Сохранить
                </button>
              </div>
            </>
          ) : (
            <>
              <select className="field" value={chosen?.id ?? ""} onChange={(e) => setSelected(e.target.value)}>
                <option value="">Все метки ({labels.length})</option>
                {labels.map((l) => (
                  <option value={l.id} key={l.id}>
                    {layers[l.kind]} · {l.title}
                  </option>
                ))}
              </select>
              {chosen && (
                <div className="space-y-2">
                  <strong>{chosen.title}</strong>
                  {chosen.link && (
                    <Link className="btn" to={chosen.link}>
                      Открыть
                    </Link>
                  )}
                  {chosen.file && (
                    <div className="h-56">
                      <Media key={chosen.file} bucket="photos" file={chosen.file} alt={chosen.title} />
                    </div>
                  )}
                  {chosen.shape?.kind === "cable" && (
                    <p>
                      {metres
                        ? "Расчётная длина с запасом " +
                          (lineLength(chosen.shape.points, ratio) * metres + chosen.shape.extra).toFixed(2) +
                          " м"
                        : "Масштаб не задан"}{" "}
                      {chosen.shape.ref && (
                        <Link
                          className="underline"
                          to={
                            "/cables?q=" +
                            encodeURIComponent(data?.cableLines.find((l) => l.id === chosen.shape?.ref)?.marking || "")
                          }
                        >
                          Кабельный журнал
                        </Link>
                      )}
                    </p>
                  )}
                  {!edition && chosen.shape && (user?.is_admin || chosen.shape.author === user?.id) && (
                    <button className="btn" onClick={() => changeShape(chosen.shape!)}>
                      Изменить
                    </button>
                  )}
                  {!edition && chosen.shape && (user?.is_admin || chosen.shape.author === user?.id) && (
                    <button
                      disabled={busy}
                      className="btn btn-danger"
                      onClick={() => {
                        if (confirm("Удалить разметку с плана?")) void save(chosen.shape?.id)
                      }}
                    >
                      Удалить разметку
                    </button>
                  )}
                </div>
              )}
              <div className="chips">
                <select
                  aria-label="Редакции"
                  className="field"
                  value={edition}
                  onChange={(e) => {
                    setEdition(e.target.value)
                    setSelected("")
                  }}
                >
                  <option value="">Текущая разметка</option>
                  {editions.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.title}
                    </option>
                  ))}
                </select>
                {user?.is_admin && !edition && (
                  <>
                    <button
                      disabled={config.busy || !url}
                      onClick={() => {
                        reset()
                        setCalibrate(true)
                      }}
                    >
                      {metres ? "Уточнить масштаб" : "Задать масштаб"}
                    </button>
                    <button
                      disabled={config.busy || !url || !shapes.length}
                      onClick={() => {
                        const name = prompt("Название редакции разметки")
                        if (name?.trim())
                          void config.run(() =>
                            supabase
                              .from("plan_editions")
                              .insert({ floor: id, title: name.trim(), plan: sheet, features: shapes }),
                          )
                      }}
                    >
                      Сохранить редакцию
                    </button>
                  </>
                )}
              </div>
              {!edition && (
                <div className="flex gap-2 overflow-auto">
                  {(Object.keys(badges) as FeatureKind[]).map((k) => (
                    <button
                      className={"btn " + colors[k]}
                      key={k}
                      onClick={() => {
                        reset()
                        setKind(k)
                        if (!visible.includes(k)) setVisible([...visible, k])
                      }}
                    >
                      + {layers[k]}
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  )
}
