import type { ChangeEvent, ReactNode } from "react"
import { Link, useNavigate, useParams } from "react-router"
import { CameraIcon, PinIcon, PlusIcon } from "../components/icons"
import { LoadStatus } from "../components/LoadStatus"
import { PageHeader } from "../components/PageHeader"
import { TaskCard } from "../components/TaskCard"
import { useLoad } from "../hooks/useLoad"
import { useRestoreScroll } from "../hooks/useRestoreScroll"
import { getRoomData, waitingOn } from "../lib/data"
import { formatDateTime, hasPlanPoint, sortTasks } from "../lib/format"
import { CABLE_STAGES, CABLE_STAGE_LABELS, SYSTEM_LABELS } from "../types"

// Всё по одному помещению: задачи, кабели, фото скрытых работ, замеры, щиты.
// Наверху ответ на главный вопрос на объекте: можно ли уже закрывать стены и потолок.
export default function RoomPage() {
  const { id = "" } = useParams()
  const navigate = useNavigate()
  const { data, error, reload } = useLoad(() => getRoomData(id), [id])
  useRestoreScroll(Boolean(data))

  if (!data) {
    return (
      <>
        <PageHeader title="Помещение" backTo="/" />
        <main className="page">
          <LoadStatus error={error} onRetry={reload} />
        </main>
      </>
    )
  }

  const { room, floor, directories, tasks, cableLines, sitePhotos, measurements, panels } = data
  const placeQuery = new URLSearchParams({ floor: room.floor, room: room.id })
  const openTasks = sortTasks(tasks.filter((task) => task.status !== "done"))
  const doneTasks = tasks.length - openTasks.length
  const laid = cableLines.filter((line) => line.laid_at).length
  const notLaid = cableLines.length - laid

  // Можно закрывать, когда все линии проведены и проводка сфотографирована.
  const reasons = [
    notLaid > 0 ? `не проведено линий: ${notLaid} из ${cableLines.length}` : "",
    sitePhotos.length === 0 ? "нет фото скрытых работ" : "",
  ].filter(Boolean)
  const canClose = reasons.length === 0

  // Снимок сразу с камеры: файл передаём экрану скрытых работ, там остаётся подписать.
  function handlePhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (file) navigate(`/hidden-works?${placeQuery}`, { state: { file } })
  }

  return (
    <>
      <PageHeader title={room.name} subtitle={floor?.name} backTo="/" />
      <main className="page">
        <section className={`border-2 p-4 ${canClose ? "border-green-700 bg-green-50" : "border-amber-600 bg-amber-50"}`}>
          <p className={`text-xl font-bold ${canClose ? "text-green-900" : "text-amber-900"}`}>
            {canClose ? "Можно закрывать стены" : "Пока рано закрывать стены"}
          </p>
          {!canClose && <p className="mt-1 leading-snug text-amber-900">Осталось: {reasons.join(", ")}.</p>}
          <dl className="mt-2 space-y-0.5 text-base">
            <Fact label="Линии журнала" value={cableLines.length ? `проведено ${laid} из ${cableLines.length}` : "нет"} />
            <Fact label="Фото скрытых работ" value={String(sitePhotos.length)} />
            <Fact label="Открытые задачи" value={`${openTasks.length}${openTasks.some((task) => task.blocked) ? ", есть блокировки" : ""}`} />
          </dl>
        </section>

        <div className="grid grid-cols-2 gap-2">
          <label className="btn btn-primary px-2">
            <CameraIcon />
            Фото проводки
            <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={handlePhoto} />
          </label>
          <Link to={`/tasks/new?${placeQuery}`} className="btn px-2">
            <PlusIcon />
            Задача здесь
          </Link>
          {floor?.plan && hasPlanPoint(room) && (
            <Link to={`/floors/${room.floor}/plan?showRoom=${room.id}`} className="btn col-span-2 px-2">
              <PinIcon />
              Показать на плане
            </Link>
          )}
        </div>

        <Section title="Задачи" count={openTasks.length} note={doneTasks > 0 ? `сдано ещё ${doneTasks}` : ""}>
          {openTasks.length === 0 && <p className="text-gray-700">Открытых задач нет.</p>}
          {openTasks.map((task) => (
            <TaskCard key={task.id} task={task} directories={directories} showSystem waitingOn={waitingOn(task, data.tasksById)} />
          ))}
        </Section>

        <Section title="Кабели" count={cableLines.length} link={cableLines.length ? { to: `/cables?q=${encodeURIComponent(room.name)}`, text: "В журнале" } : undefined}>
          {cableLines.length === 0 && <p className="text-gray-700">Линий журнала в этом помещении нет.</p>}
          {cableLines.map((line) => (
            <div key={line.id} className="border-2 border-gray-300 bg-white p-3">
              <p className="font-mono font-bold break-words">{line.marking}</p>
              <p className="text-base leading-snug text-gray-800">
                {SYSTEM_LABELS[line.system]} · {line.laid_brand || line.cable_brand} {line.cores}
                {line.to_point && ` · ${line.to_point}`}
              </p>
              <div className="mt-2 flex flex-wrap gap-1">
                {CABLE_STAGES.map((stage) => (
                  <span
                    key={stage}
                    className={`px-2 py-0.5 text-sm font-semibold ${line[`${stage}_at`] ? "bg-green-700 text-white" : "bg-gray-200 text-gray-600"}`}
                  >
                    {CABLE_STAGE_LABELS[stage]}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </Section>

        <Section title="Фото скрытых работ" count={sitePhotos.length} link={{ to: `/hidden-works?${placeQuery}`, text: "Все фото" }}>
          {sitePhotos.length === 0 ? (
            <p className="text-gray-700">Фото пока нет. Снимите проводку до того, как её закроют.</p>
          ) : (
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
              {sitePhotos.slice(0, 10).map((photo) => (
                <Link key={photo.id} to={`/hidden-works?${placeQuery}&photo=${photo.id}`} className="block border-2 border-gray-300">
                  <img
                    src={photo.thumbUrl}
                    crossOrigin="anonymous"
                    alt={photo.comment || "Фото скрытых работ"}
                    loading="lazy"
                    className="aspect-square w-full bg-gray-200 object-cover"
                  />
                </Link>
              ))}
            </div>
          )}
        </Section>

        {measurements.length > 0 && (
          <Section title="Замеры заземления" count={measurements.length} link={{ to: "/grounding", text: "Все замеры" }}>
            {measurements.map((item) => {
              const bad = Number(item.resistance) > Number(item.norm)
              return (
                <p key={item.id} className={`text-base leading-snug ${bad ? "font-semibold text-red-800" : ""}`}>
                  {item.place}: {Number(item.resistance).toLocaleString("ru-RU")} Ом (норма {Number(item.norm).toLocaleString("ru-RU")}) ·{" "}
                  {formatDateTime(item.measured_at)}
                </p>
              )
            })}
          </Section>
        )}

        {panels.length > 0 && (
          <Section title="Щиты" count={panels.length}>
            {panels.map((panel) => (
              <Link key={panel.id} to={`/panels/${panel.id}`} className="btn w-full justify-start">
                {panel.name}
              </Link>
            ))}
          </Section>
        )}
      </main>
    </>
  )
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex gap-2">
      <dt className="text-gray-700">{label}:</dt>
      <dd className="font-semibold">{value}</dd>
    </div>
  )
}

function Section({
  title,
  count,
  note = "",
  link,
  children,
}: {
  title: string
  count: number
  note?: string
  link?: { to: string; text: string }
  children: ReactNode
}) {
  return (
    <section className="space-y-2">
      <div className="flex min-h-14 items-center justify-between gap-3 pt-2">
        <h2 className="text-xl font-bold">
          {title} <span className="font-semibold text-gray-700 tabular-nums">{count}</span>
          {note && <span className="ml-2 text-base font-normal text-gray-700">{note}</span>}
        </h2>
        {link && (
          <Link to={link.to} className="btn shrink-0 px-3 text-base">
            {link.text}
          </Link>
        )}
      </div>
      {children}
    </section>
  )
}
