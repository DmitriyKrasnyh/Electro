import { useRef, useState, type FormEvent } from "react"
import { PageHeader } from "../components/PageHeader"
import { useCurrentUser } from "../lib/auth"
import { getDirectories } from "../lib/data"
import { useLoad } from "../hooks/useLoad"
import { fields, records, useOperations } from "../lib/operations"
import { supabase } from "../lib/supabase"
import { formatDateTime } from "../lib/format"

interface Material {
  id: string
  name: string
  unit: string
  minimum: number
  supplier: string
}
interface Movement {
  id: string
  material: string
  amount: number
  room: string
  note: string
  author: string
  created: string
}
const statuses = { open: "Открыта", ordered: "Заказано", received: "Получено", cancelled: "Отменена" }
interface RequestRow {
  id: string
  material: string
  quantity: number
  state: keyof typeof statuses
  created: string
  author: string
}
async function load() {
  const [materials, moves, requests] = await Promise.all([
    records<Material>("materials"),
    records<Movement>("movements"),
    records<RequestRow>("requisitions"),
  ])
  const totals = new Map<string, number>()
  for (const m of moves) totals.set(m.material, (totals.get(m.material) ?? 0) + Math.round(m.amount * 1000))
  return {
    items: materials
      .map((m) => ({ ...m, left: (totals.get(m.id) ?? 0) / 1000 }))
      .sort((a, b) => a.name.localeCompare(b.name, "ru")),
    moves: moves.sort((a, b) => b.created.localeCompare(a.created)),
    requests: requests.sort((a, b) => b.created.localeCompare(a.created)),
  }
}
export default function Warehouse() {
  const admin = useCurrentUser()?.is_admin
  const { data: dirs } = useLoad(getDirectories, [])
  const { data, busy, message, run } = useOperations(load)
  const [tab, setTab] = useState("Остатки")
  const [search, setSearch] = useState("")
  const [id, setId] = useState("")
  const token = useRef({ key: "", id: "" })
  const item = (id: string) => data?.items.find((i) => i.id === id)
  const person = (id: string) => dirs?.users.find((u) => u.id === id)?.name || "—"
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const v = fields(form)
    const fingerprint = JSON.stringify([v, tab])
    if (token.current.key !== fingerprint) token.current = { key: fingerprint, id: crypto.randomUUID() }
    const row = { name: v.name?.trim(), unit: v.unit?.trim(), minimum: +v.minimum, supplier: v.supplier }
    const ok = await run(() =>
      tab === "Материал"
        ? id
          ? supabase.from("materials").update(row).eq("id", id)
          : supabase.from("materials").insert(row)
        : tab === "Заявка"
          ? supabase.from("requisitions").insert({ material: v.material, quantity: +v.qty })
          : supabase.rpc("move_material", {
              key_id: token.current.id,
              item: v.material,
              delta: (tab === "Расход" ? -1 : 1) * Number(v.qty),
              memo: v.note,
              place: v.room || null,
            }),
    )
    if (ok) {
      token.current.key = ""
      setId("")
      setTab(tab === "Заявка" ? "Заявки" : "Остатки")
    }
  }
  const actions = ["Остатки", "Приход", "Расход", "Заявка", "Заявки", "История", ...(admin ? ["Материал"] : [])]
  const shown = data?.items.filter((i) =>
    (i.name + " " + i.supplier).toLowerCase().includes(search.trim().toLowerCase()),
  )
  return (
    <>
      <PageHeader
        title="Склад"
        backTo="/"
        right={
          <button className="btn btn-header" disabled={busy} onClick={() => run()}>
            Обновить
          </button>
        }
      />
      <main className="page ops">
        <div className="chips">
          {actions.map((t) => (
            <button
              key={t}
              aria-pressed={tab === t}
              onClick={() => {
                setId("")
                setTab(t)
              }}
            >
              {t === "Материал" ? "+ Материал" : t}
            </button>
          ))}
        </div>
        <p role="status">{busy ? "Обмен с сервером…" : message}</p>
        {data &&
          (tab === "Остатки" ? (
            <>
              <input
                className="field"
                placeholder="Материал или поставщик"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <div className="stats">
                <div>
                  Позиций<b>{data.items.length}</b>
                </div>
                <div>
                  Нужна закупка<b>{data.items.filter((m) => m.left <= m.minimum).length}</b>
                </div>
                <div>
                  Заявок<b>{data.requests.filter((r) => r.state === "open").length}</b>
                </div>
              </div>
              {!shown?.length && (
                <p>
                  {data.items.length
                    ? "Ничего не найдено"
                    : admin
                      ? "Добавьте материал и оформите первый приход."
                      : "Администратор ещё не добавил материалы."}
                </p>
              )}
              {shown?.map((m) => (
                <section className="panel" key={m.id}>
                  <h2>
                    {m.name} · {m.left} {m.unit}
                  </h2>
                  <p className={m.left <= m.minimum ? "text-red-700" : ""}>
                    Минимум {m.minimum} {m.unit} {m.supplier && " · " + m.supplier}
                  </p>
                  <div className="chips">
                    {actions
                      .filter((t) => ["Приход", "Расход", "Заявка", "Материал"].includes(t))
                      .map((t) => (
                        <button
                          key={t}
                          onClick={() => {
                            setId(m.id)
                            setTab(t)
                            window.scrollTo(0, 0)
                          }}
                        >
                          {t === "Материал" ? "Изменить" : t}
                        </button>
                      ))}
                  </div>
                </section>
              ))}
            </>
          ) : tab === "История" ? (
            <>
              {!data.moves.length && <p>Движений пока нет</p>}
              {data.moves.map((m) => (
                <section key={m.id} className="panel">
                  <h2>
                    {item(m.material)?.name} · {m.amount > 0 ? "+" : ""}
                    {m.amount} {item(m.material)?.unit}
                  </h2>
                  <small>
                    {formatDateTime(m.created)} · {person(m.author)} · {dirs?.rooms.find((r) => r.id === m.room)?.name}
                  </small>
                  <p>{m.note}</p>
                </section>
              ))}
            </>
          ) : tab === "Заявки" ? (
            <>
              {!data.requests.length && <p>Заявок пока нет</p>}
              {data.requests.map((r) => (
                <section className="panel" key={r.id}>
                  <h2>
                    {item(r.material)?.name} · {r.quantity} {item(r.material)?.unit}
                  </h2>
                  <p>
                    {statuses[r.state]} · {person(r.author)} · {formatDateTime(r.created)}
                  </p>
                  {admin && ["open", "ordered"].includes(r.state) && (
                    <div className="chips">
                      {(["ordered", "received", "cancelled"] as const)
                        .filter((n) => n !== r.state)
                        .map((n) => (
                          <button
                            key={n}
                            disabled={busy}
                            onClick={() => {
                              if (n === "received" && !confirm("Оприходовать всю заявку на склад?")) return
                              void run(() => supabase.rpc("process_request", { request_id: r.id, next_state: n }))
                            }}
                          >
                            {n === "received" ? "Принять на склад" : statuses[n]}
                          </button>
                        ))}
                    </div>
                  )}
                </section>
              ))}
            </>
          ) : (
            <form className="panel" key={tab} onSubmit={submit}>
              {tab === "Материал" ? (
                <>
                  <label>
                    Наименование
                    <input required className="field" name="name" defaultValue={item(id)?.name} />
                  </label>
                  <label>
                    Единица
                    <input
                      required
                      className="field"
                      name="unit"
                      readOnly={!!id}
                      defaultValue={item(id)?.unit || "шт"}
                    />
                  </label>
                  <label>
                    Минимальный остаток
                    <input
                      required
                      type="number"
                      step=".001"
                      min="0"
                      className="field"
                      name="minimum"
                      defaultValue={item(id)?.minimum || 0}
                    />
                  </label>
                  <label>
                    Поставщик
                    <input className="field" name="supplier" defaultValue={item(id)?.supplier} />
                  </label>
                </>
              ) : (
                <>
                  <select required className="field" name="material" defaultValue={id}>
                    <option value="">Выберите материал</option>
                    {data.items.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name} · {i.left} {i.unit}
                      </option>
                    ))}
                  </select>
                  <label>
                    Количество
                    <input required className="field" type="number" step=".001" min=".001" name="qty" />
                  </label>
                  {tab !== "Заявка" && (
                    <>
                      <select className="field" name="room">
                        <option value="">Без помещения</option>
                        {dirs?.rooms.map((r) => (
                          <option value={r.id} key={r.id}>
                            {r.name}
                          </option>
                        ))}
                      </select>
                      <input className="field" name="note" placeholder="Основание или комментарий" />
                    </>
                  )}
                </>
              )}
              <button className="btn btn-primary" disabled={busy}>
                Сохранить
              </button>
            </form>
          ))}
      </main>
    </>
  )
}
