import { useEffect, useState, type ChangeEvent, type FormEvent } from "react"
import { useLocation, useNavigate, useSearchParams } from "react-router"
import { CameraIcon, ImageIcon } from "../components/icons"
import { LoadStatus } from "../components/LoadStatus"
import { PageHeader } from "../components/PageHeader"
import { PhotoViewer } from "../components/PhotoViewer"
import { useGoBack } from "../hooks/useGoBack"
import { useLoad } from "../hooks/useLoad"
import { useRememberedFilters } from "../hooks/useRememberedFilters"
import { useRestoreScroll } from "../hooks/useRestoreScroll"
import { compressPhoto } from "../lib/compressPhoto"
import {
  createSitePhoto,
  getSitePhotos,
  type Directories,
  type SitePhotoFields,
  type SitePhotoWithUrls,
} from "../lib/data"
import { errorMessage, formatDateTime, nameById } from "../lib/format"
import { SYSTEM_LABELS, TASK_SYSTEMS, isTaskSystem, type TaskSystem } from "../types"

// Фото скрытых работ: провода, короба и закладные, пока их не закрыли стеной или потолком.
// Снимаются по месту (этаж, помещение), без задачи. Работает без сети, как фото задач.

// Обычно снимают подряд в одном помещении: запоминаем последнее место на этом устройстве.
const PLACE_KEY = "electro:hidden-works-place"

function readPlace(): Pick<SitePhotoFields, "floor" | "room" | "system"> {
  try {
    const saved = JSON.parse(localStorage.getItem(PLACE_KEY) ?? "{}")
    return {
      floor: typeof saved.floor === "string" ? saved.floor : "",
      room: typeof saved.room === "string" ? saved.room : "",
      system: isTaskSystem(saved.system) ? saved.system : "",
    }
  } catch {
    return { floor: "", room: "", system: "" }
  }
}

function placeText(photo: Pick<SitePhotoWithUrls, "floor" | "room">, directories: Directories): string {
  return (
    [nameById(directories.floors, photo.floor), nameById(directories.rooms, photo.room)].filter(Boolean).join(" · ") ||
    "Место не указано"
  )
}

export default function HiddenWorksPage() {
  const { data, error, reload } = useLoad(getSitePhotos, [])
  const location = useLocation()
  const navigate = useNavigate()
  // Снимок могли сделать на другом экране (помещение, кнопка «+»): он приходит сюда готовым.
  const [pickedFile, setPickedFile] = useState<File | null>(() => (location.state as { file?: File } | null)?.file ?? null)
  const [params, setParams] = useSearchParams()
  const closeViewer = useGoBack("/hidden-works")
  useRememberedFilters("hidden-works", ["floor", "room", "system"], ["photo"])

  // Файл из перехода забираем один раз: после «Назад» форма не должна открыться снова.
  useEffect(() => {
    if ((location.state as { file?: File } | null)?.file) {
      navigate(`${location.pathname}${location.search}`, { replace: true, state: null })
    }
  }, [])

  useRestoreScroll(Boolean(data))

  const floor = params.get("floor") ?? ""
  const room = params.get("room") ?? ""
  const system = params.get("system") ?? ""

  function setFilter(changes: Record<string, string>) {
    const next = new URLSearchParams(params)
    for (const [key, value] of Object.entries(changes)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    next.delete("photo")
    setParams(next, { replace: true })
  }

  function handlePick(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = "" // иначе повторный выбор того же файла не сработает
    if (file) setPickedFile(file)
  }

  if (!data) {
    return (
      <>
        <PageHeader title="Скрытые работы" backTo="/" />
        <main className="page">
          <LoadStatus error={error} onRetry={reload} />
        </main>
      </>
    )
  }

  const { directories } = data
  const shown = data.photos.filter(
    (photo) =>
      (!floor || photo.floor === floor) && (!room || photo.room === room) && (!system || photo.system === system),
  )

  // Группы по месту в порядке этажей и помещений. Фото без места в конце.
  const groups: { key: string; title: string; photos: SitePhotoWithUrls[] }[] = []
  const placeKeys = [
    ...directories.floors.flatMap((item) => [
      ...directories.rooms.filter((r) => r.floor === item.id).map((r) => `${item.id}|${r.id}`),
      `${item.id}|`,
    ]),
  ]
  const byPlace = new Map<string, SitePhotoWithUrls[]>()
  for (const photo of shown) {
    const key = `${photo.floor}|${photo.room}`
    byPlace.set(key, [...(byPlace.get(key) ?? []), photo])
  }
  for (const key of [...placeKeys, ...[...byPlace.keys()].filter((k) => !placeKeys.includes(k))]) {
    const photos = byPlace.get(key)
    if (photos) groups.push({ key, title: placeText(photos[0], directories), photos })
  }
  // В просмотре листаем в том же порядке, что на экране.
  const ordered = groups.flatMap((group) => group.photos)
  const openIndex = ordered.findIndex((photo) => photo.id === params.get("photo"))
  const floorRooms = directories.rooms.filter((item) => item.floor === floor)

  return (
    <>
      <PageHeader title="Скрытые работы" subtitle={data.object?.name} backTo="/" />
      <main className="page">
        {!data.object ? (
          <p className="panel">Объект ещё не создан.</p>
        ) : (
          <>
            <section className="panel">
              <h2 className="panel-title">Новое фото</h2>
              {pickedFile ? (
                <SitePhotoForm
                  file={pickedFile}
                  defaultFloor={floor}
                  defaultRoom={room}
                  objectId={data.object.id}
                  directories={directories}
                  onDone={() => setPickedFile(null)}
                />
              ) : (
                <>
                  <p className="mb-3 text-base text-gray-700">
                    Снимайте провода и короба до того, как их закроют. Фото уйдёт на сервер само, когда будет связь.
                  </p>
                  {/* Подпись к скрытому полю работает как кнопка выбора файла. */}
                  <div className="grid grid-cols-2 gap-2">
                    <label className="btn btn-primary px-2">
                      <CameraIcon />
                      Снять
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        className="sr-only"
                        onChange={handlePick}
                      />
                    </label>
                    <label className="btn px-2">
                      <ImageIcon />
                      Галерея
                      <input type="file" accept="image/*" className="sr-only" onChange={handlePick} />
                    </label>
                  </div>
                </>
              )}
            </section>

            <section className="panel grid gap-3 sm:grid-cols-3">
              <label className="block">
                <span className="label">Этаж</span>
                <select
                  className="field"
                  value={floor}
                  onChange={(event) => setFilter({ floor: event.target.value, room: "" })}
                >
                  <option value="">Все этажи</option>
                  {directories.floors.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="label">Помещение</span>
                <select
                  className="field"
                  value={room}
                  disabled={!floor}
                  onChange={(event) => setFilter({ room: event.target.value })}
                >
                  <option value="">{floor ? "Все помещения" : "Сначала этаж"}</option>
                  {floorRooms.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="label">Система</span>
                <select className="field" value={system} onChange={(event) => setFilter({ system: event.target.value })}>
                  <option value="">Все системы</option>
                  {TASK_SYSTEMS.map((value) => (
                    <option key={value} value={value}>
                      {SYSTEM_LABELS[value]}
                    </option>
                  ))}
                </select>
              </label>
            </section>

            <section className="space-y-4">
              <h2 className="pt-2 text-xl font-bold">
                Фото <span className="font-semibold text-gray-700 tabular-nums">{shown.length}</span>
              </h2>
              {shown.length === 0 && (
                <p className="text-gray-700">
                  {data.photos.length === 0 ? "Фото пока нет." : "По этим условиям фото нет."}
                </p>
              )}
              {groups.map((group) => (
                <div key={group.key}>
                  <h3 className="mb-2 text-lg leading-snug font-bold break-words">
                    {group.title}{" "}
                    <span className="font-semibold text-gray-700 tabular-nums">{group.photos.length}</span>
                  </h3>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {group.photos.map((photo) => (
                      <button
                        key={photo.id}
                        type="button"
                        onClick={() => setParams((current) => {
                          const next = new URLSearchParams(current)
                          next.set("photo", photo.id)
                          return next
                        })}
                        className="block cursor-pointer border-2 border-gray-300 bg-white text-left active:border-gray-950"
                      >
                        {/* crossOrigin нужен, чтобы service worker мог сохранить снимок в кэш. */}
                        <img
                          src={photo.thumbUrl}
                          crossOrigin="anonymous"
                          alt={`${group.title}. ${photo.comment}`}
                          loading="lazy"
                          className="aspect-square w-full bg-gray-200 object-cover text-sm"
                        />
                        <span className="block px-2 pt-1 text-base leading-tight font-semibold">
                          {photo.system ? SYSTEM_LABELS[photo.system] : "Без системы"}
                        </span>
                        <span className="block px-2 pb-1 text-sm leading-tight text-gray-700">
                          {formatDateTime(photo.taken_at)}
                          {photo.comment && <span className="block break-words text-gray-950">{photo.comment}</span>}
                          {photo.pending && <span className="block font-semibold text-gray-950">Ждёт отправки</span>}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </section>
          </>
        )}
      </main>

      {openIndex !== -1 && (
        <PhotoViewer
          photos={ordered}
          index={openIndex}
          users={directories.users}
          onClose={closeViewer}
          onSelect={(photoId) =>
            setParams(
              (current) => {
                const next = new URLSearchParams(current)
                next.set("photo", photoId)
                return next
              },
              { replace: true },
            )
          }
          titleOf={(photo) =>
            [placeText(photo, directories), photo.system ? SYSTEM_LABELS[photo.system] : ""].filter(Boolean).join(" · ")
          }
        />
      )}
    </>
  )
}

// --- Подпись к новому фото: место, система, комментарий ---

interface SitePhotoFormProps {
  file: File
  // Место из фильтра экрана: если снимают из помещения, оно важнее запомненного.
  defaultFloor: string
  defaultRoom: string
  objectId: string
  directories: Directories
  onDone: () => void
}

type Step = "idle" | "compressing" | "saving"

function SitePhotoForm({ file, defaultFloor, defaultRoom, objectId, directories, onDone }: SitePhotoFormProps) {
  const [initial] = useState(() => (defaultFloor ? { ...readPlace(), floor: defaultFloor, room: defaultRoom } : readPlace()))
  // Сохранённое место могли удалить: тогда начинаем с пустого.
  const [floor, setFloor] = useState(directories.floors.some((item) => item.id === initial.floor) ? initial.floor : "")
  const [room, setRoom] = useState(
    directories.rooms.some((item) => item.id === initial.room && item.floor === initial.floor) ? initial.room : "",
  )
  const [system, setSystem] = useState<TaskSystem | "">(initial.system)
  const [comment, setComment] = useState("")
  const [previewUrl, setPreviewUrl] = useState("")
  const [step, setStep] = useState<Step>("idle")
  const [error, setError] = useState("")

  // Временный адрес для предпросмотра. Освобождаем его, чтобы не занимать память телефона.
  useEffect(() => {
    const url = URL.createObjectURL(file)
    setPreviewUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (!floor) {
      setError("Выберите этаж: без места фото потом не найти.")
      return
    }
    setError("")

    let compressed: File
    try {
      setStep("compressing")
      compressed = await compressPhoto(file)
    } catch {
      setError("Не удалось обработать этот файл. Выберите другое фото.")
      setStep("idle")
      return
    }

    try {
      setStep("saving")
      // Время съёмки берём из исходного файла: фото из галереи могло быть снято раньше.
      const takenAt = new Date(file.lastModified || Date.now())
      await createSitePhoto(objectId, compressed, { floor, room, system, comment: comment.trim() }, takenAt)
      try {
        localStorage.setItem(PLACE_KEY, JSON.stringify({ floor, room, system }))
      } catch {
        // Без сохранения место просто придётся выбрать снова
      }
      onDone()
    } catch (saveError) {
      setError(`Не сохранено. ${errorMessage(saveError)}`)
      setStep("idle")
    }
  }

  const busy = step !== "idle"
  const floorRooms = directories.rooms.filter((item) => item.floor === floor)

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      {previewUrl && <img src={previewUrl} alt="Выбранное фото" className="max-h-64 w-full bg-gray-200 object-contain" />}

      <fieldset disabled={busy} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="label">Этаж</span>
            <select
              className="field"
              value={floor}
              onChange={(event) => {
                setFloor(event.target.value)
                setRoom("")
              }}
            >
              <option value="">Выберите этаж</option>
              {directories.floors.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="label">Помещение</span>
            <select className="field" value={room} disabled={!floor} onChange={(event) => setRoom(event.target.value)}>
              <option value="">{floor ? "Не указано" : "Сначала выберите этаж"}</option>
              {floorRooms.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className="block">
          <span className="label">Система</span>
          <select
            className="field"
            value={system}
            onChange={(event) => setSystem(isTaskSystem(event.target.value) ? event.target.value : "")}
          >
            <option value="">Не указана</option>
            {TASK_SYSTEMS.map((value) => (
              <option key={value} value={value}>
                {SYSTEM_LABELS[value]}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="label">Комментарий</span>
          <textarea
            className="field py-3"
            rows={2}
            placeholder="Например, стена у окна, кабели СКУД"
            value={comment}
            onChange={(event) => setComment(event.target.value)}
          />
        </label>
      </fieldset>

      {error && (
        <p role="alert" className="font-semibold text-red-800">
          {error}
        </p>
      )}

      <div className="flex gap-2">
        <button type="button" className="btn" disabled={busy} onClick={onDone}>
          Отмена
        </button>
        <button type="submit" className="btn btn-primary min-w-0 flex-1 px-2" disabled={busy}>
          {step === "compressing" && "Сжимаем…"}
          {step === "saving" && "Сохраняем…"}
          {step === "idle" && "Сохранить фото"}
        </button>
      </div>
    </form>
  )
}
