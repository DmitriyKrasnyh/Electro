import { useRestoreScroll } from "../hooks/useRestoreScroll"
import { Cross, Building2, FileText, ChevronRight, FolderOpen, Images } from "lucide-react"
import { Theme } from "../components/Workspace"
import { useEffect, useState } from "react"
import { Link, Navigate, useLocation, useNavigate, useNavigationType, useSearchParams } from "react-router"
import { FilePreview, Media } from "../components/PortalMedia"
import { PlanViewer } from "../components/PlanViewer"
import { useCurrentUser } from "../lib/auth"
import { supabase } from "../lib/supabase"
import { portalRooms, type Asset, type Snapshot } from "../lib/portal"
import { SYSTEM_LABELS } from "../types"
import "./portal.css"

export default function Portal({ organization, preview }: { organization: string; preview?: boolean }) {
  const admin = useCurrentUser()?.is_admin
  const [data, setData] = useState<Snapshot>()
  const [params, setParams] = useSearchParams()
  const [asset, setAsset] = useState<Asset>()
  const [failed, setFailed] = useState(false)
  const [revision, setRevision] = useState(0)
  const location = useLocation()
  const orgName = preview ? location.state?.organization : undefined
  const fromAdmin = preview && location.state?.fromAdmin
  const tabs = [
    "Проекты",
    ...(data?.permissions?.photos === false ? [] : ["Фото"]),
    ...(data?.permissions?.documents === false ? [] : ["Документы"]),
  ]
  const requested = params.get("tab")
  const section = tabs.find((t) => t === (requested === "Фотографии" ? "Фото" : requested)) ?? "Проекты"
  const query = params.get("q") || ""
  const category = params.get("category") || ""
  const project = params.get("project")
  const initialRoom = params.get("room") || params.get("inspect")
  // Без параметра открываем первый доступный план. Пустой floor означает «Все этажи».
  const defaultFloor =
    section === "Проекты" && data?.permissions?.plans !== false ? data?.floors.find((f) => f.plan)?.id : undefined
  const floor = params.get("floor") ?? defaultFloor ?? ""
  function change(key: string, value: string) {
    const next = new URLSearchParams(params)
    if (data?.id) next.set("project", data.id)
    if (value || (key === "floor" && section === "Проекты")) next.set(key, value)
    else next.delete(key)
    if (key === "floor") {
      next.delete("photoRoom")
      next.delete("inspect")
      next.delete("q")
    }
    if (key === "category") next.delete("q")
    setParams(next, {
      replace: !!fromAdmin || key !== "room",
      state: { ...location.state, fromList: !fromAdmin && key === "room" },
    })
  }
  useEffect(() => {
    let active = true
    let loading = false
    const refresh = async () => {
      if (document.hidden || loading) return
      loading = true
      try {
        const snapshot = orgName
          ? await supabase.rpc("publications", { action: "preview", payload: { org: orgName, project } })
          : project || initialRoom
            ? await supabase.rpc("project_portal", { project_id: project, room_id: initialRoom })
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
  }, [revision, orgName, project, initialRoom])
  const roomId = params.get("room") || params.get("inspect")
  const navigate = useNavigate()
  const navigation = useNavigationType()
  useRestoreScroll(!!data)
  useEffect(() => {
    if (navigation === "PUSH" || roomId) window.scrollTo(0, 0)
  }, [roomId, section, navigation])
  if (preview && admin === undefined) return <p>Проверяем права…</p>
  if (preview && !admin) return <Navigate to="/" replace />

  const rooms = data ? portalRooms(data) : []
  const room = rooms.find((r) => r.id === roomId)
  const level = data?.floors.find((f) => f.id === (room?.level ?? floor))
  const onFloor = rooms.filter((r) => r.level === level?.id)
  const labels = onFloor
    .filter((r) => r.x || r.y)
    .map((r) => ({
      ...r,
      text: r.name.split(" ")[0],
      highlighted: room?.id === r.id,
    }))
  const matches = (name: string) => name.toLowerCase().includes(query.trim().toLowerCase())
  const filtered = rooms
    .filter((r) => (!floor || r.level === floor) && matches(r.floor + " " + r.name))
    .sort((a, b) => a.name.localeCompare(b.name, "ru", { numeric: true }))
  const docs =
    data?.documents.filter((d) => (!category || category === (d.category || "Общие")) && matches(d.title)) ?? []
  const photoRoom = params.get("photoRoom")
  const photos =
    data?.photos.filter(
      (p) =>
        (!floor || p.floor === floor || onFloor.some((r) => r.id === p.room)) && (!photoRoom || p.room === photoRoom),
    ) ?? []
  const categories = [...new Set(data?.documents.map((d) => d.category || "Общие"))]
  function gallery(items: Asset[], photo: boolean) {
    if (!items.length) return <p>{photo ? "Нет доступных фотографий." : "Документы не найдены."}</p>
    return (
      <div className={photo ? "tiles" : "visitor-list"}>
        {items.map((a) => (
          <button key={a.file} className={photo ? "" : "visitor-row"} onClick={() => setAsset(a)}>
            {photo ? (
              <div className="h-44">
                <Media bucket="photos" file={a.file} alt={a.title} />
              </div>
            ) : (
              <FileText />
            )}
            <div className={photo ? "p-3" : ""}>
              <strong>{a.title}</strong>
              {photo && a.taken_on && <small>{a.taken_on.split("-").reverse().join(".")}</small>}
              {photo && <small>{rooms.find((r) => r.id === ("room" in a ? a.room : null))?.name ?? "Объект"}</small>}
            </div>
            {!photo && <ChevronRight />}
          </button>
        ))}
      </div>
    )
  }
  const galleryPhotos = room ? room.photos : photos
  const index = galleryPhotos.findIndex((p) => p.file === asset?.file)
  const back = () => {
    if (location.state?.fromList) return navigate(-1)
    const next = new URLSearchParams(params)
    next.delete("room")
    next.delete("inspect")
    setParams(next, { replace: true, state: location.state })
  }
  return (
    <main className="portal cp-portal visitor">
      <div className="cp-brand">
        <Cross size={24} strokeWidth={3} />
        ClinicPass
      </div>
      <header>
        <div className="flex items-center justify-between gap-2">
          <div>
            <small>{data?.organization || organization}</small>
            <h1>{data?.name ?? "ClinicPass"}</h1>
          </div>
          <Theme />
          {preview ? (
            fromAdmin ? (
              <button onClick={() => navigate(-1)}>К управлению</button>
            ) : (
              <Link to="/">К бригаде</Link>
            )
          ) : (
            <button onClick={() => void supabase.auth.signOut({ scope: "local" })}>Выйти</button>
          )}
        </div>
      </header>
      {failed ? (
        <>
          <p role="alert">Нет доступа к данным. Проверьте сеть.</p>
          <button onClick={() => setRevision((n) => n + 1)}>Повторить</button>
        </>
      ) : !data ? (
        <p>Загружаем…</p>
      ) : (
        <>
          <nav className="portal-tabs">
            {tabs.map((tab) => (
              <button
                key={tab}
                aria-pressed={section === tab}
                onClick={() => {
                  setParams(
                    { tab, ...(data.id ? { project: data.id } : {}) },
                    { replace: true, state: { ...location.state, fromList: false } },
                  )
                  window.scrollTo(0, 0)
                }}
              >
                {tab === "Проекты" ? <Building2 /> : tab === "Фото" ? <Images /> : <FolderOpen />}
                {tab}
              </button>
            ))}
          </nav>
          {data.projects && data.projects.length > 1 && (
            <label className="block">
              Объект
              <select
                className="field"
                value={data.id}
                onChange={(e) => {
                  setAsset(undefined)
                  setData(undefined)
                  setParams(
                    { project: e.target.value, tab: section },
                    { replace: true, state: { ...location.state, fromList: false } },
                  )
                }}
              >
                {data.projects.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {data.projects?.length === 0 ? (
            <section>Пока нет доступных объектов. Обратитесь к администратору.</section>
          ) : room ? (
            <>
              <button onClick={back}>← Назад</button>
              <section>
                <small>{room.floor}</small>
                <h2>{room.name}</h2>
                {level?.plan && data.permissions?.plans !== false && (room.x || room.y) ? (
                  <div className="map-canvas relative mt-3 h-56 overflow-hidden rounded-lg">
                    <Media key={level.plan} bucket="plans" file={level.plan} alt={level.name}>
                      {(url) => (
                        <PlanViewer
                          imageUrl={url}
                          floorId={level.id}
                          labels={labels}
                          markers={[]}
                          selectedId={null}
                          draft={null}
                          focus={room}
                          onTapPlan={() => {}}
                        />
                      )}
                    </Media>
                  </div>
                ) : null}
                {!!room.works.length && <h3>Работы</h3>}
                {room.works.map((w) => (
                  <div className="border-t py-3" key={w.id}>
                    <strong>{w.title}</strong>
                    <small>{SYSTEM_LABELS[w.system]}</small>
                  </div>
                ))}
                {!room.works.length && !room.photos.length && !room.documents.length && (
                  <p>Материалов по помещению пока нет.</p>
                )}
              </section>
              {tabs.includes("Фото") && room.photos.length > 0 && (
                <>
                  <h2>Фото</h2>
                  {gallery(room.photos, true)}
                </>
              )}
              {tabs.includes("Документы") && room.documents.length > 0 && (
                <>
                  <h2>Документы</h2>
                  {gallery(room.documents, false)}
                </>
              )}
            </>
          ) : section === "Проекты" ? (
            <>
              <div className="visitor-floors">
                {data.floors.map((f) => (
                  <button
                    key={f.id}
                    aria-pressed={floor === f.id}
                    onClick={() => change("floor", floor === f.id ? "" : f.id)}
                  >
                    {f.name}
                  </button>
                ))}
              </div>
              {floor && <button onClick={() => change("floor", "")}>← Все этажи</button>}
              <div className={level?.plan && data.permissions?.plans !== false ? "visitor-grid" : ""}>
                {level?.plan && data.permissions?.plans !== false && (
                  <div>
                    <p>Нажмите на номер помещения</p>
                    <div className="map-canvas relative h-[48dvh] overflow-hidden rounded-xl border border-slate-300">
                      <Media key={level.plan} bucket="plans" file={level.plan} alt={level.name}>
                        {(url) => (
                          <PlanViewer
                            imageUrl={url}
                            floorId={level.id}
                            labels={labels}
                            markers={[]}
                            selectedId={null}
                            draft={null}
                            focus={null}
                            onTapLabel={(id) => change("room", id)}
                            onTapPlan={() => {}}
                          />
                        )}
                      </Media>
                    </div>
                  </div>
                )}
                <div>
                  <input
                    className="w-full"
                    type="search"
                    aria-label="Поиск помещения"
                    placeholder="Номер или название помещения"
                    value={query}
                    onChange={(e) => change("q", e.target.value)}
                  />
                  <div className="visitor-list">
                    {filtered.map((r) => (
                      <button className="visitor-row" key={r.id} onClick={() => change("room", r.id)}>
                        <div>
                          <strong>{r.name}</strong>
                          <small>
                            {[
                              r.floor,
                              r.photos.length && tabs.includes("Фото") ? "Фото · " + r.photos.length : "",
                              r.documents.length && tabs.includes("Документы")
                                ? "Документы · " + r.documents.length
                                : "",
                            ]
                              .filter(Boolean)
                              .join("　")}
                          </small>
                        </div>
                        <ChevronRight />
                      </button>
                    ))}
                    {!filtered.length && <p>Помещения не найдены.</p>}
                  </div>
                </div>
              </div>
            </>
          ) : section === "Фото" ? (
            <>
              <div className="grid gap-3 sm:grid-cols-2">
                <select aria-label="Этаж" value={floor} onChange={(e) => change("floor", e.target.value)}>
                  <option value="">Все этажи</option>
                  {data.floors
                    .filter(
                      (f) =>
                        data.photos.some((p) => p.floor === f.id) ||
                        rooms.some((r) => r.level === f.id && r.photos.length),
                    )
                    .map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                </select>
                <select
                  aria-label="Помещение"
                  value={photoRoom ?? ""}
                  onChange={(e) => change("photoRoom", e.target.value)}
                >
                  <option value="">Все помещения</option>
                  {filtered
                    .filter((r) => r.photos.length)
                    .map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                </select>
              </div>
              {gallery(photos, true)}
            </>
          ) : (
            <>
              {category && <button onClick={() => change("category", "")}>← Все папки</button>}
              <input
                type="search"
                className="w-full"
                placeholder="Название документа"
                value={query}
                onChange={(e) => change("q", e.target.value)}
              />
              {category && <h2>{category}</h2>}
              {category || query || !categories.length ? (
                gallery(docs, false)
              ) : (
                <div className="visitor-list">
                  {categories.map((c) => (
                    <button className="visitor-row" key={c} onClick={() => change("category", c)}>
                      <FolderOpen />
                      <strong>{c}</strong>
                      <ChevronRight />
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
          {asset && (
            <FilePreview
              key={asset.file}
              asset={asset}
              close={() => setAsset(undefined)}
              previous={index > 0 ? () => setAsset(galleryPhotos[index - 1]) : undefined}
              next={
                index >= 0 && index + 1 < galleryPhotos.length ? () => setAsset(galleryPhotos[index + 1]) : undefined
              }
            />
          )}
        </>
      )}
    </main>
  )
}
