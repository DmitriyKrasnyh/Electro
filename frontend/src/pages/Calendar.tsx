import { HideDone, useHideDone } from "../components/HideDone"
import { useState } from "react"
import { Link } from "react-router"
import { PageHeader } from "../components/PageHeader"
import { useCurrentUser, isCrewMember } from "../lib/auth"
import { useLoad } from "../hooks/useLoad"
import { db } from "../lib/db"
import { getProjectObject, getTasks, getDirectories } from "../lib/data"
import { formatDate } from "../lib/format"
import { STATUS_LABELS } from "../types"
import { supabase } from "../lib/supabase"
import { fields, records, today, useOperations } from "../lib/operations"
import { dayString, isoDayIndex } from "../lib/metrics"
type Dates = { id: string; start_on: string; finish_on: string }
export default function CalendarPage() {
  const user = useCurrentUser()
  const { data: tasks } = useLoad(getTasks, [])
  const { data: dirs } = useLoad(getDirectories, [])
  const { data: history } = useLoad(() => db.task_history.toArray(), [])
  const { data, busy, message, run } = useOperations(() => records<Dates>("task_dates"))
  const [month, setMonth] = useState(today().slice(0, 7))
  const [person, setPerson] = useState("")
  const [hidden, setHidden] = useHideDone()
  const [edit, setEdit] = useState("")
  const { data: project } = useLoad(getProjectObject, [])
  const [mode, setMode] = useState<"list" | "chart">(() => (window.innerWidth < 900 ? "list" : "chart"))
  const [filter, setFilter] = useState("Месяц")
  const [query, search] = useState("")
  const [floor, selectFloor] = useState("")
  const [error, warn] = useState("")
  const now = today()
  const names = new Map(
    [...(dirs?.rooms ?? []), ...(dirs?.floors ?? []), ...(dirs?.users ?? [])].map((item) => [item.id, item.name]),
  )
  function period(next: string) {
    setMonth(next)
    setFilter("Месяц")
    setEdit("")
    warn("")
  }
  function shift(step: number) {
    const d = new Date(month + "-01T00:00:00Z")
    d.setUTCMonth(d.getUTCMonth() + step)
    period(d.toISOString().slice(0, 7))
  }
  const title = new Date(month + "-01T12:00:00").toLocaleDateString("ru", { month: "long", year: "numeric" })

  const first = isoDayIndex(month + "-01")
  const days = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5), 0)).getUTCDate()
  const rowStyle = { gridTemplateColumns: "var(--task-width,205px) repeat(" + days + ",32px)" }
  const byTask = new Map(data?.map((plan) => [plan.id, plan]))
  const changesByTask = new Map<string, NonNullable<typeof history>>()
  for (const row of history ?? []) {
    if (row.field !== "status") continue
    const changes = changesByTask.get(row.task) ?? []
    changes.push(row)
    changesByTask.set(row.task, changes)
  }
  const rows =
    tasks
      ?.filter(
        (t) =>
          (!hidden || t.status !== "done") &&
          (!person || person === t.assignee) &&
          (!floor || floor === t.floor) &&
          [t.title, names.get(t.room), names.get(t.floor), names.get(t.assignee)]
            .join(" ")
            .toLowerCase()
            .includes(query.trim().toLowerCase()),
      )
      .map((t) => {
        const plan = byTask.get(t.id)
        const start = plan?.start_on || t.due_date?.slice(0, 10)
        const end = plan?.finish_on || start
        const changes = (changesByTask.get(t.id) ?? []).sort((a, b) => a.changed_at.localeCompare(b.changed_at))
        const actual = changes.find((h) => h.new_value !== STATUS_LABELS.not_started)?.changed_at
        const finish = changes.filter((h) => h.new_value === STATUS_LABELS.done).at(-1)?.changed_at
        const local = (date: string) => new Date(date).toLocaleDateString("sv-SE")
        const a = actual ? local(actual) : ""
        const b = t.status === "done" ? (finish ? local(finish) : "") : now
        return { t, start, end, a, b, late: !!end && end < now && t.status !== "done" }
      })
      .sort((a, b) => (a.start || "9999").localeCompare(b.start || "9999")) ?? []
  const overlaps = (start: string, end: string) =>
    !!start && !!end && start <= dayString(first + days - 1) && end >= month + "-01"
  const groups: Record<string, typeof rows> = {
    Месяц: rows.filter((r) => overlaps(r.start, r.end) || overlaps(r.a, r.b)),
    Сегодня: rows.filter((r) => r.start && r.start <= now && r.end >= now),
    Просрочено: rows.filter((r) => r.late),
    "Без дат": rows.filter((r) => !r.start),
    Все: rows,
  }
  const list = groups[filter]
  const dayLabels = Array.from({ length: days }, (_, i) => dayString(first + i))
  function bar(start: string, end: string, actual = false) {
    if (!start || !end) return null
    const left = Math.max(0, isoDayIndex(start) - first)
    const right = Math.min(days, isoDayIndex(end) - first + 1)
    if (left >= right) return null
    return (
      <span
        title={formatDate(start) + " — " + formatDate(end)}
        style={{
          gridColumn: left + 2 + " / " + (right + 2),
          gridRow: 1,
          alignSelf: "center",
          transform: actual ? "translateY(9px)" : "translateY(-9px)",
          height: 13,
          borderRadius: 6,
          background: actual ? "#11a484" : "#5483e5",
        }}
      />
    )
  }
  return (
    <>
      <PageHeader
        title="График работ"
        subtitle={project?.name}
        backTo="/"
        right={
          <button className="btn btn-header" onClick={() => run()}>
            Обновить
          </button>
        }
      />
      <main className="page schedule">
        <div className="schedule-top">
          <div className="month-nav">
            <button aria-label="Предыдущий месяц" onClick={() => shift(-1)}>
              ‹
            </button>
            <label>
              {title}
              <input
                type="month"
                aria-label="Месяц"
                value={month}
                onChange={(e) => {
                  if (/^\d{4}-\d{2}$/.test(e.target.value)) period(e.target.value)
                }}
              />
            </label>
            <button aria-label="Следующий месяц" onClick={() => shift(1)}>
              ›
            </button>
          </div>
          <div className="schedule-switch">
            <button aria-pressed={mode === "list"} onClick={() => setMode("list")}>
              Список
            </button>
            <button aria-pressed={mode === "chart"} onClick={() => setMode("chart")}>
              Диаграмма
            </button>
          </div>
        </div>
        <nav className="schedule-tabs">
          {Object.entries(groups).map(([name, items]) => (
            <button
              key={name}
              aria-pressed={filter === name}
              onClick={() => {
                if (name === "Сегодня") period(now.slice(0, 7))
                if (name === "Без дат" || name === "Просрочено") setMode("list")
                setFilter(name)
                setEdit("")
                warn("")
              }}
            >
              {name} <b>{items.length}</b>
            </button>
          ))}
        </nav>
        <div className="schedule-filters">
          <input
            type="search"
            className="field"
            placeholder="Задача или помещение"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <select aria-label="Этаж" className="field" value={floor} onChange={(e) => selectFloor(e.target.value)}>
            <option value="">Все этажи</option>
            {dirs?.floors.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
          <select className="field" value={person} onChange={(e) => setPerson(e.target.value)}>
            <option value="">Все сотрудники</option>
            {dirs?.users.filter(isCrewMember).map((u) => (
              <option value={u.id} key={u.id}>
                {u.name}
              </option>
            ))}
          </select>
          <HideDone hidden={hidden} change={setHidden} />
        </div>
        {mode === "chart" && (
          <p>
            <b style={{ color: "#5483e5" }}>● План</b>　<b style={{ color: "#11a484" }}>● Факт</b> · {title}
          </p>
        )}
        {(busy || message) && <p role="status">{busy ? "Обновляем график…" : message}</p>}
        {tasks && !list.length && (
          <p className="panel">Нет задач в этой группе. Выберите «Все» или измените фильтры.</p>
        )}
        <div className={mode === "chart" ? "gantt" : "schedule-list"}>
          {mode === "chart" && list.length > 0 && (
            <div style={rowStyle}>
              <strong>Задача</strong>
              {dayLabels.map((day, i) => (
                <span key={day} className={day === now ? "bg-teal-700 text-white" : ""}>
                  {i + 1}
                </span>
              ))}
            </div>
          )}
          {list.map(({ t, start, end, a, b, late }) => {
            const dependency = tasks?.find((d) => d.id === t.depends_on)
            const dates = byTask.get(t.depends_on)

            return (
              <article key={t.id}>
                <div style={mode === "chart" ? rowStyle : undefined}>
                  <button
                    aria-expanded={edit === t.id}
                    onClick={() => {
                      warn("")
                      setEdit(edit === t.id ? "" : t.id)
                    }}
                  >
                    <span>
                      <b>{t.title}</b>
                      <small>{[names.get(t.floor), names.get(t.room)].filter(Boolean).join(" · ")}</small>
                    </span>
                    <span>
                      {start ? formatDate(start) + (end !== start ? " – " + formatDate(end) : "") : "Без дат"}
                      <small>{names.get(t.assignee) || "Без исполнителя"}</small>
                    </span>
                    <span className={late ? "overdue" : ""}>{late ? "Просрочено" : STATUS_LABELS[t.status]}</span>
                  </button>
                  {mode === "chart" && (
                    <>
                      {dayLabels.map((day, i) => (
                        <i
                          aria-hidden
                          key={day}
                          className={day === now ? "today-line" : ""}
                          style={{ gridRow: 1, gridColumn: i + 2 }}
                        />
                      ))}
                      {bar(start, end)}
                      {bar(a, b, true)}
                    </>
                  )}
                </div>
                {edit === t.id && (
                  <section className="p-3">
                    <Link className="underline" to={"/tasks/" + t.id}>
                      Открыть задачу
                    </Link>
                    <p>
                      {dirs?.users.find((u) => u.id === t.assignee)?.name || "Не назначено"} ·{" "}
                      {start ? "План " + formatDate(start) + " — " + formatDate(end) : "План не задан"}
                    </p>
                    {dependency && (
                      <p>
                        После задачи «{dependency.title}» · {STATUS_LABELS[dependency.status]}{" "}
                        {dates && start && dates.finish_on > start && " · Пересечение сроков"}
                      </p>
                    )}
                    {a && b && (
                      <p>
                        Факт {formatDate(a)} — {formatDate(b)}
                      </p>
                    )}
                    {user?.is_admin && (
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault()
                          const v = fields(e.currentTarget)
                          if (v.finish_on < v.start_on) return warn("Окончание раньше начала")
                          warn("")
                          if (await run(() => supabase.from("task_dates").upsert({ id: t.id, ...v })))
                            period(v.start_on.slice(0, 7))
                        }}
                      >
                        {error && <p role="alert">{error}</p>}
                        <label>
                          Начало
                          <input
                            className="field"
                            type="date"
                            name="start_on"
                            required
                            defaultValue={start || today()}
                          />
                        </label>
                        <label>
                          Окончание
                          <input
                            className="field"
                            type="date"
                            name="finish_on"
                            required
                            defaultValue={end || today()}
                          />
                        </label>
                        <button className="btn btn-primary" disabled={busy}>
                          Сохранить план
                        </button>
                      </form>
                    )}
                  </section>
                )}
              </article>
            )
          })}
        </div>
        <small>
          Пока план не задан, синим отмечен срок задачи. Изменение графика сохраняет исходный срок в карточке.
        </small>
      </main>
    </>
  )
}
