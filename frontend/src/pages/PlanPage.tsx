import { HideDone, useHideDone } from "../components/HideDone"
import { importOutlines } from "../lib/roomOutline"
import { useCurrentUser } from "../lib/auth"
import { RoomPassport } from "../components/RoomPassport"
import { useCablePaths } from "../hooks/useCablePaths"
import { Download, Layers3, Zap, Camera, KeyRound, Siren, Network, LayoutGrid, Plug } from "lucide-react"
import { useRef, useState } from "react"
import { Link, useNavigate, useParams, useSearchParams } from "react-router"
import { LoadStatus } from "../components/LoadStatus"
import { PageHeader } from "../components/PageHeader"
import { PROGRESS_STYLES, PlanViewer, type CableProgress } from "../components/PlanViewer"
import { BlockedNote, MarkingTag, StatusBadge } from "../components/taskBits"
import { CloseIcon } from "../components/icons"
import { useGoBack } from "../hooks/useGoBack"
import { useLoad } from "../hooks/useLoad"
import { usePlanImage } from "../hooks/usePlanImage"
import { getPlanData, setRoomPoint, updateTask } from "../lib/data"
import { hasPlanPoint, nameById, roomLabel } from "../lib/format"
import { useSyncState } from "../lib/sync"
import { SYSTEM_LABELS, TASK_SYSTEMS, isTaskSystem } from "../types"

const icons = {
  electric: Zap,
  video: Camera,
  skud: KeyRound,
  emergency_light: Siren,
  scs: Network,
  panels: LayoutGrid,
  grounding: Plug,
}
const colors = {
  skud: "#7c48c6",
  video: "#1671df",
  emergency_light: "#d73b49",
  scs: "#099a88",
  electric: "#df8707",
  panels: "#475c87",
  grounding: "#58a03a",
}
// План этажа. Режимы задаются адресом страницы:
// ?task=ID показать точку задачи, ?place=ID поставить точку существующей задаче,
// ?room=ID указать, где помещение, ?showRoom=ID показать помещение (из кабельного журнала).
export default function PlanPage() {
  const { id = "" } = useParams()
  return <FloorPlan key={id} id={id} />
}
function FloorPlan({ id }: { id: string }) {
  const navigate = useNavigate()
  const [hidden, setHidden] = useHideDone()
  const [muted, mute] = useState<string[]>([])
  const admin = useCurrentUser()?.is_admin
  const [importResult, setResult] = useState("")
  const legend = useRef<HTMLDetailsElement>(null)
  const [routes, showRoutes] = useState(true)
  const [numbers, showNumbers] = useState(true)
  const [params, setParams] = useSearchParams()
  const { online } = useSyncState()

  const { data, error, reload } = useLoad(() => getPlanData(id), [id])
  const { url, failed } = usePlanImage(data?.plan)

  const paths = useCablePaths(id, data?.floor.plan)
  const [selectedId, setSelectedId] = useState(params.get("task"))
  const [draft, setDraft] = useState<{ x: number; y: number } | null>(null)
  const [saving, setSaving] = useState(false)

  const placeId = params.get("place")
  const placeRoomId = params.get("room")
  const showRoomId = params.get("showRoom")
  const backTo = placeId ? `/tasks/${placeId}` : placeRoomId ? "/directories" : "/objects"
  const backFromPlacing = useGoBack(backTo)

  const system = params.get("system") ?? ""
  const tasks = data?.tasks ?? []
  const placingTask = tasks.find((task) => task.id === placeId)
  const selectedTask = tasks.find((task) => task.id === selectedId)
  const floorRooms = (data?.directories.rooms ?? []).filter((room) => room.floor === id)
  const placingRoom = floorRooms.find((room) => room.id === placeRoomId)
  const shownRoom = floorRooms.find((room) => room.id === showRoomId)
  const placing = Boolean(placeId || placeRoomId)

  // Ход прокладки по помещениям: серый — ничего не проведено, жёлтый — работа идёт,
  // зелёный — все линии выведены в подрозетники. Помещения без линий остаются белыми.
  const progressByRoom = new Map<string, CableProgress>()
  for (const room of floorRooms) {
    const lines = (data?.cableLines ?? []).filter((line) => line.room === room.id)
    if (lines.length === 0) continue
    const progress = lines.every((line) => line.box_at)
      ? "done"
      : lines.some((line) => line.laid_at)
        ? "partial"
        : "none"
    progressByRoom.set(room.id, progress)
  }

  // Номера помещений. Помещение, которое сейчас переставляют, после нажатия показывается новой точкой.
  const labels = floorRooms
    .filter((room) => hasPlanPoint(room) && !(room.id === placeRoomId && draft))
    .map((room) => ({
      id: room.id,
      x: room.plan_x,
      y: room.plan_y,
      text: roomLabel(room.name),
      highlighted: room.id === showRoomId || room.id === placeRoomId,
      progress: progressByRoom.get(room.id),
    }))

  // Куда приблизиться при открытии: выбранная задача или нужное помещение.
  const focusRoom = shownRoom ?? placingRoom
  const focus =
    selectedTask && hasPlanPoint(selectedTask)
      ? { x: selectedTask.plan_x, y: selectedTask.plan_y }
      : focusRoom && hasPlanPoint(focusRoom)
        ? { x: focusRoom.plan_x, y: focusRoom.plan_y }
        : null

  const markers = tasks
    .filter(
      (task) =>
        (!hidden || task.status !== "done" || task.id === selectedId) &&
        hasPlanPoint(task) &&
        !muted.includes(task.system) &&
        (!system || task.system === system) &&
        task.id !== placeId,
    )
    .map((task) => ({
      id: task.id,
      x: task.plan_x,
      y: task.plan_y,
      title: task.title,
      status: task.status,
      blocked: task.blocked,
      color: colors[task.system],
      icon: icons[task.system],
    }))

  function handleTapMarker(taskId: string) {
    setDraft(null)
    setSelectedId(taskId)
  }

  function handleTapPlan(x: number, y: number) {
    // Первое нажатие мимо точки просто закрывает её карточку.
    if (selectedId) {
      setSelectedId(null)
      return
    }
    setDraft({ x, y })
  }

  // Нажали на номер помещения: подсвечиваем его и показываем ссылку на экран помещения.
  function showRoom(roomId: string) {
    if (legend.current && window.matchMedia("(max-width:980px)").matches) legend.current.open = false
    showNumbers(true)
    setSelectedId(null)
    setDraft(null)
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        next.set("showRoom", roomId)
        return next
      },
      { replace: true },
    )
  }

  function setSystem(value: string) {
    mute([])
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        if (value) next.set("system", value)
        else next.delete("system")
        return next
      },
      { replace: true },
    )
    setSelectedId(null)
  }

  function createTaskHere() {
    if (!draft) return
    const query = new URLSearchParams({ floor: id, x: String(draft.x), y: String(draft.y) })
    if (isTaskSystem(system)) query.set("system", system)
    navigate(`/tasks/new?${query}`)
  }

  async function saveRoomPoint() {
    if (!draft || !placingRoom) return
    setSaving(true)
    try {
      await setRoomPoint(placingRoom, draft.x, draft.y)
      backFromPlacing()
    } finally {
      setSaving(false)
    }
  }

  async function saveTaskPoint() {
    if (!draft || !placingTask || !data) return
    setSaving(true)
    try {
      await updateTask(placingTask, { plan_x: draft.x, plan_y: draft.y }, data.directories)
      backFromPlacing()
    } finally {
      setSaving(false)
    }
  }

  // Что показать вместо плана, если его пока нельзя показать.
  function renderMessage() {
    if (!data) return <LoadStatus error={error} onRetry={reload} />
    if (!data.floor.plan) {
      return (
        <div className="panel space-y-3">
          <p>Для этого этажа план не загружен.</p>
          <Link to="/directories" className="btn w-full">
            Этажи и помещения
          </Link>
        </div>
      )
    }
    if (failed) {
      return (
        <div className="panel space-y-3">
          <p role="alert" className="font-semibold text-red-800">
            Не удалось открыть файл плана. Загрузите другой файл.
          </p>
          <Link to="/directories" className="btn w-full">
            Этажи и помещения
          </Link>
        </div>
      )
    }
    if (!data.plan) {
      return (
        <p className="panel" role={online ? undefined : "alert"}>
          {online ? "Загружаем план на устройство…" : "План ещё не загружен на это устройство. Нужна связь с сервером."}
        </p>
      )
    }
    return <p className="panel">Открываем план…</p>
  }

  return (
    <div className="cp-plan flex h-dvh flex-col">
      <PageHeader
        title={
          <>
            <span className="desktop-only">Планы и схемы</span>
            <span className="phone-only">Планы</span>
          </>
        }
        backTo={backTo}
        right={
          <>
            {data?.plan && (
              <button
                className="btn btn-header download-plan"
                aria-label="Скачать план"
                onClick={() => {
                  if (!data.plan) return
                  const link = document.createElement("a")
                  link.href = URL.createObjectURL(data.plan.file)
                  link.download =
                    data.floor.name +
                    "." +
                    (data.plan.file.type === "application/pdf" ? "pdf" : data.plan.fileName.split(".").pop())
                  link.click()
                  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
                }}
              >
                <Download size={18} />
              </button>
            )}
            <Link className="btn btn-header" to={`/floors/${id}/layers`}>
              <Layers3 size={17} /> Слои
            </Link>
          </>
        }
      />

      <div className="map-toolbar">
        {data && !placing && (
          <select
            className="field"
            aria-label="Этаж"
            value={id}
            onChange={(e) => navigate("/floors/" + e.target.value + "/plan", { replace: true })}
          >
            {data.directories.floors
              .filter((f) => f.object === data.floor.object)
              .map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
          </select>
        )}
        {placing && <b>{data?.floor.name}</b>}
        <nav aria-label="Инженерные системы">
          <button aria-pressed={!system} onClick={() => setSystem("")}>
            План этажа
          </button>
          {TASK_SYSTEMS.map((k) => (
            <button key={k} aria-pressed={system === k} onClick={() => setSystem(k)}>
              <i style={{ background: colors[k] }} />
              {SYSTEM_LABELS[k]}
            </button>
          ))}
        </nav>
      </div>
      <main className="map-canvas relative min-h-0 flex-1 bg-gray-300">
        {url && (
          <details className="map-legend" ref={legend}>
            <summary>Слои плана</summary>
            <HideDone
              hidden={hidden}
              change={(v) => {
                if (v && selectedTask?.status === "done") setSelectedId(null)
                setHidden(v)
              }}
            />
            <label>
              <input type="checkbox" checked={numbers} onChange={() => showNumbers(!numbers)} />
              Помещения
            </label>
            {paths.length > 0 && (
              <label>
                <input type="checkbox" checked={routes} onChange={() => showRoutes(!routes)} />
                Кабельные трассы
              </label>
            )}
            {TASK_SYSTEMS.filter((k) => !system || system === k).map((k) => (
              <label key={k}>
                <input
                  type="checkbox"
                  style={{ accentColor: colors[k] }}
                  checked={!muted.includes(k)}
                  onChange={() => {
                    mute((prev) => (prev.includes(k) ? prev.filter((v) => v !== k) : [...prev, k]))
                    if (selectedTask?.system === k) setSelectedId(null)
                  }}
                />
                {SYSTEM_LABELS[k]}
              </label>
            ))}
            {admin && (
              <>
                <label className="outline-import">
                  Загрузить контуры
                  <input
                    className="sr-only"
                    type="file"
                    accept=".json"
                    onChange={async (e) => {
                      const file = e.target.files?.[0]
                      e.target.value = ""
                      if (!file) return
                      try {
                        if (file.size > 1000000) throw Error()
                        importOutlines(await file.text(), id)
                        setResult("Контуры сохранены в этом браузере")
                      } catch {
                        setResult("Не удалось загрузить контуры для этажа")
                      }
                    }}
                  />
                </label>
                {importResult && <p role="status">{importResult}</p>}
              </>
            )}
          </details>
        )}
        {url ? (
          <PlanViewer
            // Новый файл плана: начинаем показ заново.
            key={url}
            imageUrl={url}
            floorId={placing ? undefined : id}
            markers={markers}
            labels={numbers ? labels : []}
            paths={routes ? paths : []}
            selectedId={selectedId}
            draft={draft}
            focus={focus}
            // При расстановке точка может оказаться рядом с чужой, поэтому чужие не нажимаются.
            onTapMarker={placing ? undefined : handleTapMarker}
            onTapLabel={placing ? undefined : showRoom}
            onTapPlan={handleTapPlan}
          />
        ) : (
          <div className="p-3">{renderMessage()}</div>
        )}
      </main>

      {data && (url || !placing) && (
        <div
          key={shownRoom?.id ?? selectedId ?? "list"}
          className="cp-inspector border-t-2 border-gray-950 bg-white p-2"
        >
          {/* Минимальная высота одна для всех режимов: иначе план подпрыгивал бы при каждом нажатии.
              На низком экране (телефон повёрнут) её нет: там каждый пиксель нужен самому плану. */}
          <div className="mx-auto max-w-3xl space-y-2 [@media(min-height:500px)]:min-h-34">
            <h2 className="cp-plan-title">
              {selectedTask ? "Задача на плане" : shownRoom ? "Паспорт помещения" : "План этажа"}
            </h2>
            {placeRoomId ? (
              <>
                <p className="leading-snug font-semibold break-words">
                  {draft ? "Помещение здесь:" : "Нажмите на план, где находится помещение:"} {placingRoom?.name}
                </p>
                <div className="flex gap-2">
                  <button type="button" className="btn" onClick={backFromPlacing}>
                    Отмена
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary min-w-0 flex-1 px-2"
                    disabled={!draft || saving || !placingRoom}
                    onClick={() => void saveRoomPoint()}
                  >
                    Сохранить
                  </button>
                </div>
              </>
            ) : placeId ? (
              <>
                <p className="leading-snug font-semibold break-words">
                  {draft ? "Точка задачи:" : "Нажмите на план, где находится задача:"} {placingTask?.title}
                </p>
                <div className="flex gap-2">
                  <button type="button" className="btn" onClick={backFromPlacing}>
                    Отмена
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary min-w-0 flex-1 px-2"
                    disabled={!draft || saving}
                    onClick={() => void saveTaskPoint()}
                  >
                    Сохранить точку
                  </button>
                </div>
              </>
            ) : selectedTask ? (
              <>
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="leading-snug font-semibold break-words">{selectedTask.title}</p>
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge status={selectedTask.status} />
                      {selectedTask.marking && <MarkingTag marking={selectedTask.marking} />}
                    </div>
                    <p className="text-base leading-snug text-gray-800">
                      {[SYSTEM_LABELS[selectedTask.system], nameById(data.directories.rooms, selectedTask.room)]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                    {selectedTask.blocked && <BlockedNote reason={selectedTask.blocked_reason} />}
                  </div>
                  <button
                    type="button"
                    className="btn w-14 shrink-0 px-0"
                    aria-label="Закрыть карточку точки"
                    onClick={() => setSelectedId(null)}
                  >
                    <CloseIcon />
                  </button>
                </div>
                <Link to={`/tasks/${selectedTask.id}`} className="btn btn-primary w-full">
                  Открыть задачу
                </Link>
              </>
            ) : draft ? (
              <>
                <p className="font-semibold">Новая задача в этой точке</p>
                <div className="flex gap-2">
                  <button type="button" className="btn" onClick={() => setDraft(null)}>
                    Отмена
                  </button>
                  <button type="button" className="btn btn-primary min-w-0 flex-1 px-2" onClick={createTaskHere}>
                    Создать задачу
                  </button>
                </div>
              </>
            ) : shownRoom ? (
              <RoomPassport
                hideDone={hidden}
                key={shownRoom.id}
                room={shownRoom}
                close={() => {
                  const next = new URLSearchParams(params)
                  next.delete("showRoom")
                  setParams(next, { replace: true })
                }}
              />
            ) : (
              <>
                {labels.some((label) => label.progress) && (
                  // Расшифровка цветов номеров помещений. На низком экране прячем: там место нужно плану.
                  <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-gray-800 [@media(max-height:499px)]:hidden">
                    <span className="font-semibold">Кабели:</span>
                    <Swatch progress="none" text="не начато" />
                    <Swatch progress="partial" text="идёт" />
                    <Swatch progress="done" text="всё в подрозетниках" />
                  </p>
                )}
                {url && (
                  <p className="text-base leading-snug text-gray-800 [@media(max-height:499px)]:hidden">
                    Нажмите на план: новая задача. На точку: её карточка.
                    {(data.plan?.pages ?? 1) > 1 && ` В файле страниц: ${data.plan?.pages}, показана первая.`}
                  </p>
                )}
                <Link to="/directories" className="manage-plan">
                  Этажи и загрузка планов
                </Link>
              </>
            )}
            {!placing && !draft && !selectedTask && !shownRoom && (
              <div className="cp-rooms">
                <h3>Помещения · {floorRooms.length}</h3>
                {floorRooms.map((r) => (
                  <button key={r.id} onClick={() => showRoom(r.id)}>
                    {r.name}
                    <span>{tasks.filter((t) => t.room === r.id && (!hidden || t.status !== "done")).length} зад.</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function Swatch({ progress, text }: { progress: CableProgress; text: string }) {
  return (
    <span className="flex items-center gap-1">
      <span className={`inline-block h-4 w-5 border-2 border-gray-950 ${PROGRESS_STYLES[progress]}`} />
      {text}
    </span>
  )
}
