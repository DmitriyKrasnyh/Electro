import { useState } from "react"
import { Link } from "react-router"
import { PageHeader } from "../components/PageHeader"
import { useCurrentUser, isCrewMember } from "../lib/auth"
import { useLoad } from "../hooks/useLoad"
import { db } from "../lib/db"
import { getTasks, getDirectories } from "../lib/data"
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
  const [edit, setEdit] = useState("")
  const [all, setAll] = useState(true)
  const first = isoDayIndex(month + "-01")
  const days = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5), 0)).getUTCDate()
  const rowStyle = { gridTemplateColumns: "205px repeat(" + days + ",32px)" }
  const list =
    tasks
      ?.filter((t) => !person || person === t.assignee)
      .map((t) => {
        const plan = data?.find((p) => p.id === t.id)
        const start = plan?.start_on || t.due_date?.slice(0, 10)
        const end = plan?.finish_on || start
        const changes =
          history
            ?.filter((h) => h.task === t.id && h.field === "status")
            .sort((a, b) => a.changed_at.localeCompare(b.changed_at)) ?? []
        const actual = changes.find((h) => h.new_value !== STATUS_LABELS.not_started)?.changed_at
        const finish = changes.filter((h) => h.new_value === STATUS_LABELS.done).at(-1)?.changed_at
        const local = (date: string) => new Date(date).toLocaleDateString("sv-SE")
        const a = actual ? local(actual) : ""
        const b = t.status === "done" && finish ? local(finish) : today()
        return { t, start, end, a, b }
      })
      .sort((a, b) => (a.start || "9999").localeCompare(b.start || "9999")) ?? []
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
        title="Календарь работ"
        backTo="/"
        right={
          <button className="btn btn-header" onClick={() => run()}>
            Обновить
          </button>
        }
      />
      <main className="page ops">
        <div className="form-grid">
          <input
            aria-label="Месяц"
            className="field"
            type="month"
            value={month}
            onChange={(e) => {
              if (/^\d{4}-\d\d$/.test(e.target.value)) setMonth(e.target.value)
            }}
          />
          <select className="field" value={person} onChange={(e) => setPerson(e.target.value)}>
            <option value="">Все сотрудники</option>
            {dirs?.users.filter(isCrewMember).map((u) => (
              <option value={u.id} key={u.id}>
                {u.name}
              </option>
            ))}
          </select>
          <label>
            <input type="checkbox" checked={all} onChange={() => setAll(!all)} /> Включая задачи вне месяца
          </label>
        </div>
        <p>
          <b style={{ color: "#5483e5" }}>● План</b> · <b style={{ color: "#11a484" }}>● Факт по истории</b> · Выберите
          задачу для подробностей
        </p>
        <p role="status">{busy ? "Обмен с сервером…" : message}</p>
        <div className="gantt">
          <div style={rowStyle}>
            <strong>Задача</strong>
            {Array.from({ length: days }, (_, i) => (
              <span className={dayString(first + i) === today() ? "bg-teal-700 text-white" : ""} key={i}>
                {i + 1}
              </span>
            ))}
          </div>
          {list.map(({ t, start, end, a, b }) => {
            const dependency = tasks?.find((d) => d.id === t.depends_on)
            const dates = data?.find((p) => p.id === t.depends_on)
            if (!all && !bar(start, end) && !bar(a, b, true)) return null
            return (
              <article key={t.id}>
                <div style={rowStyle}>
                  <button onClick={() => setEdit(edit === t.id ? "" : t.id)}>
                    <b>{t.title}</b>
                    <small>
                      {STATUS_LABELS[t.status]} · {start ? formatDate(start) : "Нет плана"}
                    </small>
                    {end && end < today() && t.status !== "done" && <span className="text-red-700">Просрочено</span>}
                  </button>
                  {Array.from({ length: days }, (_, i) => (
                    <i aria-hidden key={i} style={{ gridRow: 1, gridColumn: i + 2 }} />
                  ))}
                  {bar(start, end)}
                  {bar(a, b, true)}
                </div>
                {edit === t.id && (
                  <section className="p-3">
                    <Link className="underline" to={"/tasks/" + t.id}>
                      Открыть задачу
                    </Link>
                    <p>
                      {dirs?.users.find((u) => u.id === t.assignee)?.name || "Не назначено"} · План {formatDate(start)}{" "}
                      — {formatDate(end)}
                    </p>
                    {dependency && (
                      <p>
                        После задачи «{dependency.title}» · {STATUS_LABELS[dependency.status]}{" "}
                        {dates && start && dates.finish_on > start && " · Пересечение сроков"}
                      </p>
                    )}
                    {a && (
                      <p>
                        Факт {formatDate(a)} — {formatDate(b)}
                      </p>
                    )}
                    {user?.is_admin && (
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault()
                          const v = fields(e.currentTarget)
                          if (v.finish_on < v.start_on) return alert("Окончание раньше начала")
                          await run(() => supabase.from("task_dates").upsert({ id: t.id, ...v }))
                        }}
                      >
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
