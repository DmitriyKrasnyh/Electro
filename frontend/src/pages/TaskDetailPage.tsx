import { PhoneSheet } from "../components/PhoneSheet"
import { useState, type ChangeEvent } from "react"
import { Link, useParams } from "react-router"
import { BlockPanel } from "../components/BlockPanel"
import { ChainPanel } from "../components/ChainPanel"
import { ChecklistPanel } from "../components/ChecklistPanel"
import { Collapsible } from "../components/Collapsible"
import { HistoryList } from "../components/HistoryList"
import { CameraIcon, PencilIcon } from "../components/icons"
import { LoadStatus } from "../components/LoadStatus"
import { MarkingPanel } from "../components/MarkingPanel"
import { PageHeader } from "../components/PageHeader"
import { PhotoGallery } from "../components/PhotoGallery"
import { PlanPointPanel } from "../components/PlanPointPanel"
import { SaveErrorBanner } from "../components/SaveErrorBanner"
import { StatusPicker } from "../components/StatusPicker"
import { StepsPanel } from "../components/StepsPanel"
import { useLoad } from "../hooks/useLoad"
import { useRestoreScroll } from "../hooks/useRestoreScroll"
import {
  getDirectories,
  getHistory,
  getPhotos,
  getTask,
  getTasks,
  updateTask,
  waitingOn,
  type TaskChanges,
} from "../lib/data"
import { formatDate, hasPlanPoint, isOverdue, nameById } from "../lib/format"
import { PRIORITY_LABELS, STATUS_LABELS, SYSTEM_LABELS, TASK_STATUSES } from "../types"

export default function TaskDetailPage() {
  const { id = "" } = useParams()
  const [statusOpen, setStatusOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<unknown>(null)
  const [pickedPhoto, setPickedPhoto] = useState<File | null>(null)

  const { data, error, reload } = useLoad(async () => {
    const [task, directories, history, photos, tasks] = await Promise.all([
      getTask(id),
      getDirectories(),
      getHistory(id),
      getPhotos(id),
      getTasks(),
    ])
    return { task, directories, history, photos, tasks }
  }, [id])

  useRestoreScroll(Boolean(data))

  // Единая точка сохранения для всех панелей карточки. Экран обновится сам.
  // Возвращает true при успехе, чтобы панель могла закрыть свою форму.
  async function save(changes: TaskChanges): Promise<boolean> {
    if (!data) return false
    setSaving(true)
    setSaveError(null)
    try {
      await updateTask(data.task, changes, data.directories)
      return true
    } catch (updateError) {
      setSaveError(updateError)
      return false
    } finally {
      setSaving(false)
    }
  }

  const task = data?.task
  const tasksById = new Map((data?.tasks ?? []).map((item) => [item.id, item]))
  const waiting = task ? waitingOn(task, tasksById) : null
  const next = task ? TASK_STATUSES[TASK_STATUSES.indexOf(task.status) + 1] : undefined
  const previous = task?.depends_on ? tasksById.get(task.depends_on) : undefined
  const followers = task ? (data?.tasks ?? []).filter((item) => item.depends_on === task.id).length : 0
  const chainSummary =
    [previous ? `после: ${previous.title}` : "", followers ? `ждут её: ${followers}` : ""]
      .filter(Boolean)
      .join(" · ") || "не связана"

  // Снимок с кнопки «Фото»: форма подписи открывается в блоке фото.
  function handleQuickPhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (!file) return
    setPickedPhoto(file)
  }

  return (
    <>
      <PageHeader
        title={task ? SYSTEM_LABELS[task.system] : "Задача"}
        backTo={task ? `/systems/${task.system}` : "/"}
        right={
          task && (
            // Значок вместо текста: иначе длинное название системы не помещается в шапке.
            <Link
              to={`/tasks/${task.id}/edit`}
              className="btn btn-header w-14 shrink-0 px-0"
              aria-label="Изменить задачу"
            >
              <PencilIcon />
            </Link>
          )
        }
      />
      <main className={`page ${saveError != null ? "pb-36" : ""}`}>
        {!data || !task ? (
          <LoadStatus error={error} onRetry={reload} />
        ) : (
          <>
            <section className="panel space-y-3">
              <h2 className="text-2xl leading-tight font-bold break-words">{task.title}</h2>
              {hasPlanPoint(task) && data.directories.floors.some((f) => f.id === task.floor && f.plan) && (
                <Link className="phone-only plan-link" to={`/floors/${task.floor}/plan?task=${task.id}`}>
                  Показать на плане
                </Link>
              )}
              <p className="leading-snug font-semibold">
                {nameById(data.directories.floors, task.floor)}
                {task.room && (
                  <>
                    {" · "}
                    <Link to={`/rooms/${task.room}`} className="underline decoration-2 underline-offset-4">
                      {nameById(data.directories.rooms, task.room)}
                    </Link>
                  </>
                )}
              </p>
              <dl className="space-y-1 text-base">
                <Detail label="Исполнитель" value={nameById(data.directories.users, task.assignee) || "Не назначен"} />
                <Detail label="Приоритет" value={PRIORITY_LABELS[task.priority]} />
                {task.due_date && (
                  <Detail
                    label="Срок"
                    value={`${formatDate(task.due_date)}${isOverdue(task) ? ", просрочено" : ""}`}
                    alert={isOverdue(task)}
                  />
                )}
              </dl>
              {waiting && (
                <p className="leading-snug font-semibold break-words text-amber-800">Ждёт: {waiting.title}</p>
              )}
              {task.description && <p className="leading-snug break-words whitespace-pre-line">{task.description}</p>}
            </section>

            {/* Два самых частых действия на объекте: следующий статус и фото. */}
            <div className={`grid grid-cols-[1fr_auto] gap-2 ${!pickedPhoto && saveError == null ? "task-tools" : ""}`}>
              <button
                type="button"
                className="btn phone-only status-open"
                aria-haspopup="dialog"
                onClick={() => setStatusOpen(true)}
              >
                {STATUS_LABELS[task.status]} ⌄
              </button>
              {statusOpen && (
                <PhoneSheet title="Статус задачи" close={() => setStatusOpen(false)}>
                  <StatusPicker
                    status={task.status}
                    disabled={saving}
                    onChange={(status) => {
                      setStatusOpen(false)
                      void save({ status })
                    }}
                  />
                </PhoneSheet>
              )}
              {next ? (
                <button
                  type="button"
                  className="btn btn-primary px-2"
                  disabled={saving}
                  onClick={() => void save({ status: next })}
                >
                  <span className="desktop-only">Дальше: {STATUS_LABELS[next]}</span>
                  <span className="phone-only">
                    {next === "in_progress" ? "Начать" : next === "done" ? "Сдать" : STATUS_LABELS[next]}
                  </span>
                </button>
              ) : (
                <p className="desktop-only flex min-h-14 items-center justify-center border-2 border-green-700 bg-green-50 px-2 font-semibold text-green-900">
                  Задача сдана
                </p>
              )}
              <label className="btn px-3">
                <CameraIcon />
                Фото
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="sr-only"
                  onChange={handleQuickPhoto}
                />
              </label>
            </div>

            <div className={pickedPhoto || saveError != null ? "" : "desktop-only"}>
              <Collapsible title="Статус" value={`${STATUS_LABELS[task.status]} · выбрать другой`}>
                <StatusPicker status={task.status} disabled={saving} onChange={(status) => void save({ status })} />
              </Collapsible>
            </div>
            <BlockPanel task={task} disabled={saving} onSave={save} />
            <StepsPanel task={task} users={data.directories.users} disabled={saving} onSave={save} />

            {/* Чек-лист нужен в первую очередь для щитов. У других систем показываем его, если он уже заполнен. */}
            {(task.system === "panels" || (task.checklist?.length ?? 0) > 0) && (
              <ChecklistPanel checklist={task.checklist} disabled={saving} onSave={save} />
            )}

            <PhotoGallery
              taskId={task.id}
              photos={data.photos}
              users={data.directories.users}
              pickedFile={pickedPhoto}
              onPickedFileChange={setPickedPhoto}
            />

            {/* Редкие блоки свёрнуты: в строке видно главное, чтобы не открывать без нужды. */}
            <Collapsible title="Маркировка" value={task.marking || "не указана"}>
              <MarkingPanel marking={task.marking} disabled={saving} onSave={save} />
            </Collapsible>
            <Collapsible title="Точка на плане" value={hasPlanPoint(task) ? "поставлена" : "не поставлена"}>
              <PlanPointPanel task={task} floor={data.directories.floors.find((floor) => floor.id === task.floor)} />
            </Collapsible>
            <Collapsible title="Цепочка работ" value={chainSummary} defaultOpen={Boolean(waiting)}>
              <ChainPanel task={task} tasks={data.tasks} disabled={saving} onSave={save} />
            </Collapsible>
            <Collapsible
              title="История изменений"
              value={`записей: ${data.history.filter((row) => row.field !== "created").length}`}
            >
              <HistoryList task={task} history={data.history} users={data.directories.users} />
            </Collapsible>
          </>
        )}
      </main>
      {saveError != null && <SaveErrorBanner error={saveError} />}
    </>
  )
}

function Detail({ label, value, alert = false }: { label: string; value: string; alert?: boolean }) {
  return (
    <div className="flex gap-2">
      <dt className="text-gray-700">{label}:</dt>
      <dd className={`font-semibold ${alert ? "text-red-800" : ""}`}>{value}</dd>
    </div>
  )
}
