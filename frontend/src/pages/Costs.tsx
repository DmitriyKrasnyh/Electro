import { useState, type FormEvent } from "react"
import { Link, Navigate } from "react-router"
import { PageHeader } from "../components/PageHeader"
import { useCurrentUser, isCrewMember } from "../lib/auth"
import { useLoad } from "../hooks/useLoad"
import { getDirectories, getTasks } from "../lib/data"
import { supabase } from "../lib/supabase"
import { fields, records, today, useOperations } from "../lib/operations"
import { kopecks } from "../lib/metrics"
import { formatDate } from "../lib/format"
type Rate = { id: string; unit: string; rate: number; planned: number }
type Entry = { id: string; task: string; worker: string; quantity: number; rate: number; day: string; note: string }
async function load() {
  const [rates, entries] = await Promise.all([records<Rate>("work_rates"), records<Entry>("work_entries")])
  return { rates, entries: entries.sort((a, b) => b.day.localeCompare(a.day)) }
}
function money(n: bigint) {
  const abs = n < 0n ? -n : n
  return (n < 0n ? "−" : "") + (abs / 100n).toLocaleString("ru") + "," + String(abs % 100n).padStart(2, "0") + " ₽"
}
const sum = (items: Entry[]) => items.reduce((a, e) => a + kopecks(e.quantity, e.rate), 0n)
export default function Costs() {
  const user = useCurrentUser()
  const { data: tasks } = useLoad(getTasks, [])
  const { data: dirs } = useLoad(getDirectories, [])
  const { data, busy, message, run } = useOperations(load, !!user?.is_admin)
  const [id, setId] = useState("")
  const [worker, setWorker] = useState("")
  const [from, setFrom] = useState("")
  const [to, setTo] = useState("")
  if (user?.is_admin === false) return <Navigate to="/" replace />
  const task = (id: string) => tasks?.find((t) => t.id === id)
  const rate = data?.rates.find((r) => r.id === id)
  const person = (id: string) => dirs?.users.find((u) => u.id === id)?.name || "Без исполнителя"
  const choices = dirs?.users.filter(isCrewMember).map((u) => (
    <option key={u.id} value={u.id}>
      {u.name}
    </option>
  ))
  const contract = data?.rates.reduce((n, r) => n + kopecks(r.planned, r.rate), 0n) ?? 0n
  const spent = sum(data?.entries ?? [])
  const filtered =
    data?.entries.filter((e) => (!worker || worker === e.worker) && (!from || e.day >= from) && (!to || e.day <= to)) ??
    []
  async function submit(e: FormEvent<HTMLFormElement>, actual = false) {
    e.preventDefault()
    const form = e.currentTarget
    const v = fields(form)
    if (actual && rate) {
      if (
        await run(() =>
          supabase
            .from("work_entries")
            .insert({
              task: id,
              rate: rate.rate,
              worker: v.worker || null,
              day: v.day,
              note: v.note,
              quantity: +v.quantity,
            }),
        )
      )
        form.reset()
    } else await run(() => supabase.from("work_rates").upsert({ id, unit: v.unit, rate: +v.rate, planned: +v.planned }))
  }
  return (
    <>
      <PageHeader
        title="Объёмы и стоимость"
        backTo="/"
        right={
          <button className="btn btn-header" disabled={busy} onClick={() => run()}>
            Обновить
          </button>
        }
      />
      <main className="page ops">
        <p role="status">{busy ? "Обмен с сервером…" : message}</p>
        {data && (
          <>
            <div className="stats">
              <div>
                План<b>{money(contract)}</b>
              </div>
              <div>
                Выполнено<b>{money(spent)}</b>
              </div>
              <div>
                Остаток<b>{money(contract - spent)}</b>
              </div>
            </div>
            <select aria-label="Задача" className="field" value={id} onChange={(e) => setId(e.target.value)}>
              <option value="">Выберите задачу для ввода</option>
              {tasks?.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title} · {dirs?.rooms.find((r) => r.id === t.room)?.name}
                </option>
              ))}
            </select>
            {id && (
              <div className="grid gap-3 md:grid-cols-2" key={id}>
                <form className="panel" onSubmit={submit}>
                  <h2>План и расценка</h2>
                  <label>
                    Единица
                    <input required className="field" name="unit" readOnly={!!rate} defaultValue={rate?.unit || "шт"} />
                  </label>
                  <label>
                    Объём
                    <input
                      className="field"
                      type="number"
                      name="planned"
                      required
                      min=".001"
                      step=".001"
                      defaultValue={rate?.planned}
                    />
                  </label>
                  <label>
                    Цена за единицу, ₽
                    <input
                      className="field"
                      type="number"
                      name="rate"
                      required
                      min="0"
                      step=".01"
                      defaultValue={rate?.rate}
                    />
                  </label>
                  <button disabled={busy} className="btn">
                    Сохранить план
                  </button>
                </form>
                {rate && (
                  <form className="panel" onSubmit={(e) => submit(e, true)}>
                    <h2>Записать выполнение</h2>
                    <input type="date" name="day" required className="field" max={today()} defaultValue={today()} />
                    <select name="worker" className="field" defaultValue={task(id)?.assignee}>
                      <option value="">Без исполнителя</option>
                      {choices}
                    </select>
                    <label>
                      Выполнено, {rate.unit}
                      <input className="field" type="number" required name="quantity" min=".001" step=".001" />
                    </label>
                    <input name="note" className="field" placeholder="Основание или комментарий" />
                    <button disabled={busy} className="btn btn-primary">
                      Учесть по {rate.rate} ₽
                    </button>
                  </form>
                )}
              </div>
            )}
            <h2>Ведомость за всё время</h2>
            {!data.rates.length && <p>Выберите задачу и задайте плановый объём и цену.</p>}
            {data.rates.map((r) => {
              const rows = data.entries.filter((e) => e.task === r.id)
              return (
                <button
                  key={r.id}
                  className="panel block w-full text-left"
                  onClick={() => {
                    setId(r.id)
                    window.scrollTo(0, 0)
                  }}
                >
                  <b>{task(r.id)?.title}</b>
                  <p>
                    {+rows.reduce((n, e) => n + e.quantity, 0).toFixed(3)} из {r.planned} {r.unit} · {money(sum(rows))}{" "}
                    из {money(kopecks(r.planned, r.rate))}
                  </p>
                </button>
              )
            })}
            <section className="panel">
              <h2>Выработка за период</h2>
              <div className="form-grid">
                <label>
                  С<input className="field" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
                </label>
                <label>
                  По
                  <input className="field" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
                </label>
                <label>
                  Сотрудник
                  <select className="field" value={worker} onChange={(e) => setWorker(e.target.value)}>
                    <option value="">Все</option>
                    {choices}
                  </select>
                </label>
              </div>
              <h2>{money(sum(filtered))}</h2>
              <button className="btn" onClick={() => window.print()}>
                Печать / PDF
              </button>
              {filtered.map((e) => (
                <div key={e.id} className="border-t py-3">
                  <Link to={"/tasks/" + e.task}>{task(e.task)?.title}</Link>
                  <p>
                    {formatDate(e.day)} · {person(e.worker)} · {e.quantity} × {e.rate} ₽ ={" "}
                    {money(kopecks(e.quantity, e.rate))}
                  </p>
                  {e.note}
                  <button
                    className="no-print ml-3 underline"
                    disabled={busy}
                    onClick={() => {
                      if (confirm("Удалить запись о выполнении?"))
                        void run(() => supabase.from("work_entries").delete().eq("id", e.id))
                    }}
                  >
                    Удалить
                  </button>
                </div>
              ))}
            </section>
          </>
        )}
      </main>
    </>
  )
}
