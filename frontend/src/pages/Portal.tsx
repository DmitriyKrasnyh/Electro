import { readIds, saveIds } from "../lib/preferences"
import { useRestoreScroll } from "../hooks/useRestoreScroll"
import { Cross, DoorOpen, Map, FolderOpen, Images } from "lucide-react"
import { Theme } from "../components/Workspace"
import { useEffect, useState } from "react"
import { Link, Navigate, useLocation, useNavigate, useNavigationType, useSearchParams } from "react-router"
import { FilePreview, Media } from "../components/PortalMedia"
import { PlanViewer } from "../components/PlanViewer"
import { currentUserId, useCurrentUser } from "../lib/auth"
import { supabase } from "../lib/supabase"
import { portalRooms, type Asset, type Snapshot } from "../lib/portal"
import { SYSTEM_LABELS } from "../types"
import "./portal.css"

export default function Portal({ organization, preview }: { organization: string; preview?: boolean }) {
  const admin = useCurrentUser()?.is_admin
  const seenKey = "portal-seen:" + currentUserId()
  const [seen, setSeen] = useState<string[]>(() => readIds(seenKey))
  const [data, setData] = useState<Snapshot>()
  const [params, setParams] = useSearchParams()
  const [asset, setAsset] = useState<Asset>()
  const [failed, setFailed] = useState(false)
  const [revision, setRevision] = useState(0)
  const location = useLocation()
  const orgName = preview ? location.state?.organization : undefined
  const fromAdmin = preview && location.state?.fromAdmin
  const tabs = [
    "Помещения",
    ...(data?.permissions?.plans === false ? [] : ["Планы"]),
    ...(data?.permissions?.documents === false ? [] : ["Документы"]),
    ...(data?.permissions?.photos === false ? [] : ["Фотографии"]),
  ]
  const section = tabs.find((t) => t === params.get("tab")) || "Помещения"
  const query = params.get("q") || ""
  const category = params.get("category") || ""
  const floor = params.get("floor") || ""
  function change(key: string, value: string) {
    const next = new URLSearchParams(params)
    next.set(key, value)
    setParams(next, { replace: key !== "room", state: { ...location.state, fromList: key === "room" } })
  }
  useEffect(() => {
    let active = true
    let loading = false
    const refresh = async () => {
      if (document.hidden || loading) return
      loading = true
      try {
        const snapshot = orgName
          ? await supabase.rpc("publications", { action: "preview", payload: { org: orgName } })
          : await supabase.rpc("portal_data")
        const data: Snapshot = snapshot.data
        if (snapshot.error || !data) throw Error()
        if (orgName) data.organization = "Предпросмотр · " + orgName
        if (!active) return
        setFailed(false)
        setData(data ?? undefined)
        setAsset((old) =>
          old && data && [...data.photos, ...data.documents].some((a) => a.file === old.file) ? old : undefined,
        )
      } catch {
        if (active) {
          setFailed(true)
          setAsset(undefined)
          setData(undefined)
        }
      } finally {
        loading = false
      }
    }
    void refresh()
    const timer = window.setInterval(refresh, 60000)
    window.addEventListener("online", refresh)
    document.addEventListener("visibilitychange", refresh)
    return () => {
      active = false
      clearInterval(timer)
      window.removeEventListener("online", refresh)
      document.removeEventListener("visibilitychange", refresh)
    }
  }, [revision, orgName])
  const roomId = params.get("room")
  const navigate = useNavigate()
  const navigation = useNavigationType()
  useRestoreScroll(!!data)
  useEffect(() => {
    if (navigation === "PUSH") window.scrollTo(0, 0)
  }, [roomId, section, navigation])
  if (preview && admin === undefined) return <p>Проверяем права…</p>
  if (preview && !admin) return <Navigate to="/" replace />

  const rooms = data ? portalRooms(data) : []
  const room = rooms.find((r) => r.id === params.get("room"))
  const level = data?.floors.find((f) => f.id === floor) ?? data?.floors[0]
  const onFloor = rooms.filter((r) => r.level === level?.id)
  const planRoom = onFloor.find((r) => r.id === params.get("inspect"))
  const labels = onFloor
    .filter((r) => r.x || r.y)
    .map((r) => ({
      ...r,
      text: r.name.split(" ")[0],
      highlighted: r.id === planRoom?.id,
    }))
  const updates = data ? [...data.documents, ...data.photos].filter((a) => !seen.includes(a.file)) : []
  const matches = (name: string) => name.toLowerCase().includes(query.trim().toLowerCase())
  const filtered = rooms
    .filter((r) => (!floor || r.level === floor) && matches(r.floor + " " + r.name))
    .sort((a, b) => a.name.localeCompare(b.name, "ru", { numeric: true }))
  const docs = data?.documents.filter((d) => (!category || category === d.category) && matches(d.title)) ?? []
  const selectFloor = (
    <select
      aria-label="Этаж"
      value={floor || (section === "Планы" ? level?.id : "")}
      onChange={(e) => change("floor", e.target.value)}
    >
      {section !== "Планы" && <option value="">Все этажи</option>}
      {data?.floors.map((f) => (
        <option key={f.id} value={f.id}>
          {f.name}
        </option>
      ))}
    </select>
  )
  function gallery(items: Asset[], photo: boolean) {
    return items.length ? (
      <div className="tiles">
        {items.map((a) => (
          <button key={a.file} onClick={() => setAsset(a)}>
            <div className="h-36">
              <Media bucket={photo ? "photos" : "documents"} file={a.file} alt={a.title} />
            </div>
            <div className="p-3">
              <strong>{a.title}</strong>
              <small>
                {photo
                  ? (rooms.find((r) => r.id === (a as Snapshot["photos"][number]).room)?.name ?? "Объект")
                  : data?.documents.find((d) => d.file === a.file)?.category}
              </small>
            </div>
          </button>
        ))}
      </div>
    ) : (
      <p>{photo ? "Опубликованных фотографий нет." : "Документы не найдены."}</p>
    )
  }
  function list(items: typeof rooms) {
    return items.length ? (
      <div className="space-y-2">
        {items.map((r) => (
          <button className="room" key={r.id} onClick={() => change(section === "Планы" ? "inspect" : "room", r.id)}>
            <div>
              <strong>{r.name}</strong>
              <small>
                {r.floor} {data?.permissions?.photos !== false && " · Фото " + r.photos.length}{" "}
                {data?.permissions?.documents !== false && " · PDF " + r.documents.length}
              </small>
            </div>
          </button>
        ))}
      </div>
    ) : (
      <p>Помещения не найдены.</p>
    )
  }
  return (
    <main className="portal cp-portal">
      <div className="cp-brand">
        <Cross size={24} strokeWidth={3} />
        ClinicPass
      </div>
      <header>
        <div className="flex items-center justify-between gap-3">
          <div>
            <div className="text-sm text-teal-200">{data?.organization || organization} · Только просмотр</div>
            <h1>{data?.name ?? "Электромонтаж"}</h1>
          </div>
          <Theme />
          {preview ? (
            fromAdmin ? (
              <button onClick={() => navigate(location.state?.fromList ? -2 : -1)}>К управлению</button>
            ) : (
              <Link to="/">К бригаде</Link>
            )
          ) : (
            <button onClick={() => void supabase.auth.signOut({ scope: "local" })}>Выйти</button>
          )}
        </div>
      </header>
      {data && !preview && !room && updates.length > 0 && (
        <details className="panel">
          <summary className="cursor-pointer">Новые материалы · {updates.length}</summary>
          {updates.map((a) => (
            <button key={a.file} className="block p-2 text-left" onClick={() => setAsset(a)}>
              {"room" in a ? "Фото" : "PDF"} · {a.title}
            </button>
          ))}
          <button
            className="btn"
            onClick={() => {
              const files = [...data.documents, ...data.photos].map((a) => a.file)
              setSeen(files)
              saveIds(seenKey, files)
            }}
          >
            Отметить прочитанными
          </button>
        </details>
      )}
      {failed ? (
        <p role="alert">Нет доступа к данным. Проверьте сеть.</p>
      ) : !data ? (
        <p>Загружаем…</p>
      ) : room ? (
        <>
          <button
            onClick={() => {
              if (location.state?.fromList) return navigate(-1)
              params.delete("room")
              setParams(params, { replace: true })
            }}
          >
            ← {section}
          </button>
          <section>
            <small>{room.floor}</small>
            <h1>{room.name}</h1>
            {room.works.length > 0 && <h2 className="mt-4">Работы</h2>}
            {room.works.map((w) => (
              <div className="mt-3 border-t border-slate-200 pt-3" key={w.id}>
                <strong>{w.title}</strong>
                <small>{SYSTEM_LABELS[w.system]}</small>
              </div>
            ))}
          </section>
          {data.permissions?.photos !== false && (
            <>
              <h2>Фотографии</h2>
              {gallery(room.photos, true)}
            </>
          )}
          {data.permissions?.documents !== false && (
            <>
              <h2>Документы помещения</h2>
              {gallery(room.documents, false)}
            </>
          )}
        </>
      ) : (
        <>
          <nav className="portal-tabs">
            {tabs.map((tab) => (
              <button
                key={tab}
                aria-pressed={section === tab}
                onClick={() => setParams({ tab }, fromAdmin ? { replace: true, state: location.state } : {})}
              >
                <span className="phone-only">
                  {tab === "Помещения" ? (
                    <DoorOpen />
                  ) : tab === "Планы" ? (
                    <Map />
                  ) : tab === "Документы" ? (
                    <FolderOpen />
                  ) : (
                    <Images />
                  )}
                </span>
                {tab === "Планы" ? (
                  <>
                    <span className="desktop-only">Планы и схемы</span>
                    <span className="phone-only">Планы</span>
                  </>
                ) : (
                  tab
                )}
              </button>
            ))}
          </nav>
          {section === "Планы" ? (
            <>
              <div className="portal-map">
                <div>
                  {selectFloor}
                  {level?.plan ? (
                    <div className="map-canvas relative h-[60dvh] overflow-hidden rounded-xl border border-slate-300">
                      <Media key={level.plan} bucket="plans" file={level.plan} alt={level.name}>
                        {(url) => (
                          <PlanViewer
                            imageUrl={url}
                            floorId={level.id}
                            labels={labels}
                            markers={[]}
                            selectedId={null}
                            draft={null}
                            focus={planRoom && (planRoom.x || planRoom.y) ? planRoom : null}
                            onTapLabel={(id) => change("inspect", id)}
                            onTapPlan={() => {}}
                          />
                        )}
                      </Media>
                    </div>
                  ) : (
                    <p>План ещё не загружен.</p>
                  )}
                </div>
                <aside className="cp-card">
                  {planRoom ? (
                    <div className="passport">
                      <div className="cp-heading">
                        <h2>{planRoom.name}</h2>
                        <button aria-label="Закрыть паспорт" onClick={() => change("inspect", "")}>
                          ✕
                        </button>
                      </div>
                      <small>{planRoom.floor}</small>
                      <h3>Работы · {planRoom.works.length}</h3>
                      {planRoom.works.map((w) => (
                        <div key={w.id} className="cp-row">
                          <span>
                            {w.title}
                            <small>{SYSTEM_LABELS[w.system]}</small>
                          </span>
                        </div>
                      ))}
                      {data.permissions?.documents !== false && (
                        <>
                          <h3>Документы · {planRoom.documents.length}</h3>
                          {planRoom.documents.map((d) => (
                            <button className="cp-row" key={d.id} onClick={() => setAsset(d)}>
                              {d.title}
                            </button>
                          ))}
                        </>
                      )}
                      {data.permissions?.photos !== false && planRoom.photos.length > 0 && (
                        <>
                          <h3>Фото · {planRoom.photos.length}</h3>
                          {gallery(planRoom.photos, true)}
                        </>
                      )}
                      <button className="btn w-full" onClick={() => change("room", planRoom.id)}>
                        Открыть помещение
                      </button>
                    </div>
                  ) : (
                    <>
                      <h2>Помещения · {onFloor.length}</h2>
                      {list(onFloor)}
                    </>
                  )}
                </aside>
              </div>
            </>
          ) : section === "Фотографии" ? (
            gallery(data.photos, true)
          ) : (
            <>
              <div className="grid gap-2 sm:grid-cols-2">
                <input
                  type="search"
                  placeholder={section === "Помещения" ? "Этаж или помещение" : "Название документа"}
                  value={query}
                  onChange={(e) => change("q", e.target.value)}
                />
                {section === "Помещения" ? (
                  selectFloor
                ) : (
                  <select aria-label="Категория" value={category} onChange={(e) => change("category", e.target.value)}>
                    <option value="">Все категории</option>
                    {[...new Set(data.documents.map((d) => d.category))].map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                )}
              </div>
              {section === "Помещения" ? list(filtered) : gallery(docs, false)}
            </>
          )}
        </>
      )}
      <button onClick={() => setRevision((n) => n + 1)}>Обновить</button>
      {asset && <FilePreview asset={asset} close={() => setAsset(undefined)} />}
    </main>
  )
}
