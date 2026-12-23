import { activeProject } from "../lib/project"
import { getProjectObject } from "../lib/data"
import { useLoad } from "../hooks/useLoad"
import { Link } from "react-router"
import {
  Upload,
  Search,
  SlidersHorizontal,
  LockKeyhole,
  Users,
  ChevronRight,
  Ellipsis,
  FileText,
  History,
  MapPin,
  RefreshCw,
  Eye,
} from "lucide-react"
import { useEffect, useState } from "react"
import { Navigate, useSearchParams } from "react-router"
import { AdminNav } from "../components/AdminNav"
import { PhoneSheet } from "../components/PhoneSheet"
import { FilePreview, Media } from "../components/PortalMedia"
import { useRestoreScroll } from "../hooks/useRestoreScroll"
import { useCurrentUser } from "../lib/auth"
import { checkDocumentFile } from "../lib/documents"
import { newId, PLAN_FILE_TYPES } from "../lib/data"
import { supabase } from "../lib/supabase"
import type { Snapshot } from "../lib/portal"
import { SYSTEM_LABELS } from "../types"
import "./portal.css"

const sections = { photos: "Фото", documents: "Документы", plans: "Планы" }
type Bucket = keyof typeof sections
type Material = {
  source: string
  bucket: Bucket
  title: string
  file: string | null
  original: string | null
  floor: string
  room: string
  rooms: string[]
  system: string
  category: string
  revision: number
  audience: string[]
}
type Org = { name: string; enabled: boolean } & Record<Bucket, boolean>
type Catalog = Pick<Snapshot, "rooms" | "floors"> & { orgs: Org[]; files: Material[] }
type Entry = { file: string; by: string; when: string; action: string; audience: string[] }
const actions: Record<string, string> = {
  upload: "Загрузка",
  replace: "Новая версия",
  restore: "Возврат версии",
  metadata: "Настройка документа",
  access: "Доступ",
}
const toggle = (values: string[], v: string) => (values.includes(v) ? values.filter((x) => x !== v) : [...values, v])
const available = (o: Org, b: Bucket) => o.enabled && o[b]
type Panel = "access" | "history" | "metadata" | "upload"
type Dialog = { panel: Panel; items: Material[] }
type Preview = { file: string; title: string; bucket: Bucket }

export default function Publications() {
  const admin = useCurrentUser()?.is_admin
  const { data: project } = useLoad(getProjectObject, [])
  const [data, setData] = useState<Catalog>()
  const [params, setParams] = useSearchParams()
  const [selected, select] = useState<string[]>([])
  const [menu, setMenu] = useState<Material>()
  const [choosing, setChoosing] = useState(false)
  const [filters, setFilters] = useState(false)
  const [dialog, open] = useState<Dialog>()
  const [preview, view] = useState<Preview>()
  const [message, tell] = useState("")
  const [reload, retry] = useState(0)
  useRestoreScroll(!!data)
  const tab = params.get("tab")
  const bucket: Bucket = tab === "documents" || tab === "plans" ? tab : "photos"
  const q = params.get("q") || "",
    floor = params.get("floor") || "",
    system = params.get("system") || "",
    mode = params.get("mode") || "",
    photo = params.get("photo")
  function change(key: string, value: string) {
    const next = key === "tab" ? new URLSearchParams() : new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    if (key === "tab") {
      setChoosing(false)
      setFilters(false)
      window.scrollTo(0, 0)
    }
    setParams(next, { replace: true })
    select([])
    tell("")
  }
  useEffect(() => {
    if (!admin) return
    let active = true
    supabase
      .rpc("publications", { action: "list", payload: { project: activeProject() || null } })
      .then(({ data, error }) => {
        if (!active) return
        if (error || !data?.files)
          return tell(
            error?.code === "PGRST202"
              ? "Управление файлами требует обновления базы до версии 19."
              : "Не удалось загрузить файлы. Проверьте подключение и права.",
          )
        setData(data)
      })
    return () => {
      active = false
    }
  }, [admin, reload])
  if (admin === undefined) return <p>Проверяем права…</p>
  if (!admin) return <Navigate to="/" replace />
  const names = new Map(data?.rooms.map((r) => [r.id, r.name]))
  function recipients(m: Material) {
    return data!.orgs.filter((o) => available(o, m.bucket) && m.audience.includes(o.name)).map((o) => o.name)
  }
  const filtered =
    data?.files.filter((m) => {
      if (
        m.bucket !== bucket ||
        (photo && m.original !== photo) ||
        (floor && m.floor !== floor) ||
        (system && m.system !== system)
      )
        return false
      const visible = recipients(m)
      if (
        (mode === "visible" && !visible.length) ||
        (mode === "hidden" && visible.length) ||
        (mode.startsWith("org:") && !visible.includes(mode.slice(4)))
      )
        return false
      return [m.title, m.category, names.get(m.room), ...m.rooms.map((id) => names.get(id))]
        .join(" ")
        .toLowerCase()
        .includes(q.trim().toLowerCase())
    }) ?? []
  const chosen = filtered.filter((m) => selected.includes(m.source))
  const files = filtered.filter((m) => m.file)
  const reset = () => change("tab", bucket)
  return (
    <main className="portal admin-page library">
      <AdminNav
        active="media"
        action={
          data &&
          bucket !== "plans" && (
            <button className="btn btn-primary" onClick={() => open({ panel: "upload", items: [] })}>
              <Upload size={17} />
              Загрузить
            </button>
          )
        }
      />
      <Link className="btn" to="/objects">
        {project?.name || "Объекты"} · Сменить объект
      </Link>
      <nav className="publication-modes file-tabs">
        {(Object.keys(sections) as Bucket[]).map((b) => (
          <button key={b} aria-pressed={bucket === b} onClick={() => change("tab", b)}>
            {sections[b]}
          </button>
        ))}
      </nav>
      {message && (
        <p role="status" className="publication-feedback">
          {message}
        </p>
      )}
      {!data ? (
        message ? (
          <button
            className="btn"
            onClick={() => {
              tell("")
              retry((n) => n + 1)
            }}
          >
            Повторить
          </button>
        ) : (
          <p>Загрузка…</p>
        )
      ) : (
        <>
          <div className="file-search">
            <label>
              <Search size={18} />
              <input
                type="search"
                aria-label={bucket === "photos" ? "Поиск фото" : "Поиск файлов"}
                placeholder={bucket === "photos" ? "Помещение или работа" : "Поиск по названию"}
                value={q}
                onChange={(e) => change("q", e.target.value)}
              />
            </label>
            <button
              className="filter-toggle"
              aria-label="Фильтры"
              aria-expanded={filters}
              onClick={() => setFilters(!filters)}
            >
              <SlidersHorizontal size={20} />
            </button>
          </div>
          {filters && (
            <div className="library-filters">
              {" "}
              <select
                className="field"
                aria-label="Видимость"
                value={mode}
                onChange={(e) => change("mode", e.target.value)}
              >
                <option value="">Все файлы</option>
                <option value="hidden">Скрыты от всех</option>
                <option value="visible">Опубликованы</option>
                {data.orgs.map((o) => (
                  <option key={o.name} value={"org:" + o.name}>
                    Видит · {o.name}
                  </option>
                ))}
              </select>
              {bucket === "photos" && (
                <div className="file-filters">
                  <select aria-label="Этаж" value={floor} onChange={(e) => change("floor", e.target.value)}>
                    <option value="">Все этажи</option>
                    {data.floors.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                  <select aria-label="Система" value={system} onChange={(e) => change("system", e.target.value)}>
                    <option value="">Все системы</option>
                    {Object.entries(SYSTEM_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}
          <div className="library-tools">
            <span>Файлов · {files.length}</span>
            {(photo || q || floor || system || mode) && <button onClick={reset}>Сбросить</button>}
            {choosing && files.length > 0 && <button onClick={() => select(files.map((m) => m.source))}>Все</button>}
            {(files.length > 0 || choosing) && (
              <button
                onClick={() => {
                  select([])
                  setChoosing(!choosing)
                }}
              >
                {choosing ? "Отмена" : "Выбрать"}
              </button>
            )}
          </div>
          {menu && (
            <PhoneSheet title={menu.title} close={() => setMenu(undefined)}>
              <div className="sheet-links">
                <button
                  onClick={() => {
                    view({ file: menu.file!, title: menu.title, bucket })
                    setMenu(undefined)
                  }}
                >
                  <Eye />
                  Просмотреть
                </button>
                {(
                  ["access", ...(bucket === "documents" ? ["metadata" as const] : []), "upload", "history"] as const
                ).map((panel) => (
                  <button
                    key={panel}
                    onClick={() => {
                      open({ panel, items: [menu] })
                      setMenu(undefined)
                    }}
                  >
                    {{ access: <Users />, metadata: <MapPin />, upload: <RefreshCw />, history: <History /> }[panel]}
                    {
                      { access: "Доступ", metadata: "Помещения и категория", upload: "Заменить", history: "История" }[
                        panel
                      ]
                    }
                  </button>
                ))}
              </div>
            </PhoneSheet>
          )}
          {!filtered.length && <p>Нет файлов по этим условиям.</p>}
          <div className="file-list">
            {filtered.map((m) => {
              const visible = recipients(m)
              const toggleItem = () => select(toggle(selected, m.source))
              const previewItem = () => m.file && view({ file: m.file, bucket, title: m.title })
              return (
                <article key={m.source} className="file-main" data-checked={selected.includes(m.source)}>
                  {choosing && m.file && (
                    <input
                      type="checkbox"
                      aria-label={"Выбрать " + m.title}
                      checked={selected.includes(m.source)}
                      onChange={toggleItem}
                    />
                  )}
                  {m.file && (
                    <button
                      className="file-thumb"
                      aria-label={(choosing ? "Отметить " : "Просмотреть ") + m.title}
                      onClick={choosing ? toggleItem : previewItem}
                    >
                      {bucket === "documents" ? (
                        <span className="pdf-symbol">
                          <FileText size={25} strokeWidth={1.6} />
                          PDF
                        </span>
                      ) : (
                        <Media bucket={bucket} file={m.file} alt={m.title} />
                      )}
                    </button>
                  )}
                  <div className="file-caption">
                    <button
                      className="file-name"
                      onClick={
                        m.file ? (choosing ? toggleItem : previewItem) : () => open({ panel: "upload", items: [m] })
                      }
                    >
                      {m.title}
                    </button>
                    {(names.get(m.room) || (bucket === "documents" && m.category !== "Общие")) && (
                      <small>{names.get(m.room) || m.category}</small>
                    )}
                    {m.file && !choosing && (
                      <button
                        className="file-access"
                        data-shared={!!visible.length}
                        onClick={() => open({ panel: "access", items: [m] })}
                      >
                        {visible.length ? <Users size={15} /> : <LockKeyhole size={14} />}
                        <span>{visible.length ? "Видят · " + visible.join(", ") : "Скрыто от всех"}</span>
                        <ChevronRight size={15} />
                      </button>
                    )}
                  </div>
                  {!m.file ? (
                    <button className="btn" onClick={() => open({ panel: "upload", items: [m] })}>
                      Загрузить
                    </button>
                  ) : (
                    !choosing && (
                      <button
                        className="file-more"
                        aria-haspopup="dialog"
                        aria-label={"Действия · " + m.title}
                        onClick={() => setMenu(m)}
                      >
                        <Ellipsis size={22} />
                      </button>
                    )
                  )}
                </article>
              )
            })}
          </div>
          {chosen.length > 0 && (
            <div className="publication-actions flex gap-2" data-selected="true">
              <button
                className="btn"
                onClick={() => {
                  select([])
                  setChoosing(false)
                }}
              >
                Снять выбор
              </button>
              <button className="btn btn-primary" onClick={() => open({ panel: "access", items: chosen })}>
                Доступ · {chosen.length}
              </button>
            </div>
          )}
          {dialog && (
            <MaterialSheet
              dialog={dialog}
              data={data}
              bucket={bucket}
              close={() => open(undefined)}
              finish={(result, message) => {
                setChoosing(false)
                setData(result)
                select([])
                open(undefined)
                window.scrollTo(0, 0)
                if (dialog.panel === "upload") change("tab", bucket)
                tell(message)
              }}
            />
          )}
          {preview && <FilePreview asset={preview} bucket={bucket} close={() => view(undefined)} />}
        </>
      )}
    </main>
  )
}

function MaterialSheet({
  dialog,
  data,
  bucket,
  close,
  finish,
}: {
  dialog: Dialog
  data: Catalog
  bucket: Bucket
  close: () => void
  finish: (result: Catalog, message: string) => void
}) {
  const { items, panel } = dialog
  const first = items[0]
  const single = items.length === 1
  const [audience, setAudience] = useState(
    data.orgs
      .filter((o) => available(o, bucket) && items.length && items.every((m) => m.audience.includes(o.name)))
      .map((o) => o.name),
  )
  const [title, setTitle] = useState("")
  const [room, setRoom] = useState("")
  const [query, search] = useState("")
  const [ids, setIds] = useState(first?.rooms ?? [])
  const [category, setCategory] = useState(first?.category || "Общие")
  const [file, pick] = useState<File>()
  const [local, setLocal] = useState("")
  const [busy, wait] = useState(false)
  const [error, warn] = useState("")
  const [events, setEvents] = useState<Entry[]>()
  const [preview, view] = useState<Preview>()
  const targets = items.map(({ source, revision }) => ({ source, revision }))
  useEffect(() => {
    if (!file) return
    const url = URL.createObjectURL(file)
    setLocal(url)
    return () => URL.revokeObjectURL(url)
  }, [file])
  useEffect(() => {
    if (panel !== "history") return
    let active = true
    supabase.rpc("publications", { action: "history", payload: { source: first.source } }).then(({ data, error }) => {
      if (active) {
        if (error) warn("Не удалось получить историю.")
        else setEvents(data)
      }
    })
    return () => {
      active = false
    }
  }, [first, panel])
  async function send(action: string, extra: Record<string, unknown>, message: string) {
    if (busy) return
    wait(true)
    warn("")
    try {
      if (action === "upload" || action === "replace") {
        if (!file) return
        const ext = PLAN_FILE_TYPES[file.type]
        if (!file.size || !ext || (bucket === "documents" && ext !== "pdf") || (bucket === "photos" && ext === "pdf"))
          return warn("Формат файла не подходит.")
        const limit = bucket === "photos" ? 10 : 50
        if (file.size > limit * 1024 * 1024) return warn("Максимальный размер — " + limit + " МБ.")
        if (ext === "pdf") {
          const issue = await checkDocumentFile(file)
          if (issue) return warn(issue)
        }
        const path = "publications/" + newId() + "." + ext
        const upload = await supabase.storage.from(bucket).upload(path, file, { upsert: false })
        if (upload.error) return warn("Загрузка не удалась. Проверьте сеть и размер файла.")
        extra.path = path
      }
      const result = await supabase.rpc("publications", {
        action,
        payload: { project: activeProject() || null, items: targets, bucket, ...extra },
      })
      if (result.error || !result.data?.files)
        return warn(
          result.error?.message.includes("stale_revision")
            ? "Файл уже изменён. Обновите страницу."
            : "Не удалось подтвердить сохранение. Обновите список перед повтором.",
        )
      finish(result.data, message)
    } catch {
      warn("Нет ответа сервера. Проверьте подключение.")
    } finally {
      wait(false)
    }
  }
  function grant() {
    const summary = audience.length
      ? "Получат доступ: " + audience.join(", ") + ". Остальные организации не увидят файлы."
      : "Скрыть от всех организаций?"
    if (confirm("Файлов: " + items.length + ". " + summary))
      void send(
        "access",
        { audience },
        audience.length ? "Доступ обновлён · " + audience.join(", ") : "Файлы скрыты от всех организаций",
      )
  }
  function version(path: string) {
    return (
      <div className="file-row">
        <button onClick={() => view({ file: path, bucket, title: first.title })}>Просмотреть</button>
        {path === first.file ? (
          <small>Текущая версия</small>
        ) : (
          <button
            disabled={busy}
            onClick={() => {
              if (confirm("Вернуть эту версию и скрыть файл до выбора получателей?"))
                void send("restore", { path }, "Версия возвращена и скрыта от всех")
            }}
          >
            Вернуть версию
          </button>
        )}
      </div>
    )
  }
  if (preview) return <FilePreview asset={preview} bucket={bucket} close={() => view(undefined)} />
  return (
    <PhoneSheet
      title={
        {
          access: "Кто видит файлы",
          upload: single ? "Версия для организаций" : "Загрузка файла",
          history: "Версии и история",
          metadata: "Настройка документа",
        }[panel]
      }
      close={() => {
        if (!busy) close()
      }}
    >
      <div className="admin-editor file-editor">
        {single && <strong>{first.title}</strong>}
        {panel === "access" && (
          <>
            {!single && (
              <p>
                Файлов · {items.length}. Отмечены общие получатели. Сохранение заменит список для каждого выбранного
                файла.
              </p>
            )}
            {data.orgs.map((o) => (
              <label key={o.name} className="admin-check">
                <input
                  type="checkbox"
                  disabled={busy || !available(o, bucket)}
                  checked={audience.includes(o.name)}
                  onChange={() => setAudience(toggle(audience, o.name))}
                />
                {o.name}
                {!o.enabled ? " · доступ отключён" : !o[bucket] ? " · раздел отключён" : ""}
              </label>
            ))}
            <button disabled={busy} className="btn" onClick={() => setAudience([])}>
              Снять все отметки
            </button>
            <p>{audience.length ? "Получателей · " + audience.length : "Файл будет скрыт от всех организаций."}</p>
          </>
        )}
        {panel === "upload" && (
          <>
            <p>Файл будет скрыт до выбора организаций. Рабочие оригиналы бригады сохранятся.</p>
            <input
              aria-label="Выбрать файл"
              type="file"
              accept={
                bucket === "documents"
                  ? "application/pdf"
                  : bucket === "photos"
                    ? "image/jpeg,image/png,image/webp"
                    : "application/pdf,image/jpeg,image/png,image/webp"
              }
              disabled={busy}
              onChange={(e) => {
                const chosen = e.target.files?.[0]
                pick(chosen)
                warn("")
                if (chosen && !title) setTitle(chosen.name.replace(/\.[^.]+$/, "").slice(0, 150))
              }}
            />
            {file &&
              local &&
              (file.type === "application/pdf" ? (
                <>
                  <iframe className="w-full h-48" title="Просмотр PDF" src={local} />
                  <a href={local} target="_blank" rel="noopener" className="btn">
                    Открыть PDF
                  </a>
                </>
              ) : (
                <img src={local} className="max-h-52 object-contain" alt="Предпросмотр" />
              ))}
            {!single && (
              <label>
                Название
                <input className="field" maxLength={150} value={title} onChange={(e) => setTitle(e.target.value)} />
              </label>
            )}
            {!single && bucket === "photos" && (
              <label>
                Помещение
                <select className="field" value={room} onChange={(e) => setRoom(e.target.value)}>
                  <option value="">Весь объект</option>
                  {data.rooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.floor} · {r.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </>
        )}
        {panel === "history" && (
          <>
            {!events && !error && <p>Загрузка…</p>}
            {events?.map((e, i) => (
              <section key={i}>
                <strong>{actions[e.action]}</strong>
                <p>
                  {e.by} · {new Date(e.when).toLocaleString("ru")}
                </p>
                <p>{e.audience.join(", ") || "Скрыто от всех"}</p>
                {version(e.file)}
              </section>
            ))}
            {first.original && (
              <section>
                <strong>Исходный файл</strong>
                {version(first.original)}
              </section>
            )}
          </>
        )}
        {panel === "metadata" && (
          <>
            <label>
              Категория
              <input className="field" value={category} maxLength={80} onChange={(e) => setCategory(e.target.value)} />
            </label>
            <p>Помещения · {ids.length}. Привязка не меняет список получателей.</p>
            <input
              type="search"
              className="field"
              placeholder="Помещение или этаж"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            {data.rooms
              .filter((r) => (r.floor + " " + r.name).toLowerCase().includes(query.toLowerCase()))
              .map((r) => (
                <label key={r.id} className="admin-check">
                  <input type="checkbox" checked={ids.includes(r.id)} onChange={() => setIds(toggle(ids, r.id))} />
                  {r.floor} · {r.name}
                </label>
              ))}
          </>
        )}
        <div className="file-submit">
          {error && <p role="alert">{error}</p>}
          {busy ? (
            <p role="status">Сохранение…</p>
          ) : panel === "access" ? (
            <button className="btn btn-primary w-full" onClick={grant}>
              Сохранить доступ
            </button>
          ) : panel === "upload" ? (
            <button
              className="btn btn-primary w-full"
              disabled={!file || (!single && !title.trim())}
              onClick={() => {
                if (
                  !first?.audience.length ||
                  confirm("Заменить файл и закрыть доступ всем организациям до новой публикации?")
                )
                  void send(
                    single ? "replace" : "upload",
                    { title: title.trim(), room },
                    "Файл загружен. Выберите получателей в разделе «Доступ».",
                  )
              }}
            >
              Загрузить скрытым
            </button>
          ) : panel === "metadata" ? (
            <button
              className="btn btn-primary w-full"
              disabled={!category.trim()}
              onClick={() => void send("metadata", { category, rooms: ids }, "Настройки сохранены")}
            >
              Сохранить
            </button>
          ) : null}
        </div>
      </div>
    </PhoneSheet>
  )
}
