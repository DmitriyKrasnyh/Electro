import { useEffect, useState, type FormEvent } from "react"
import { Link, Navigate, useNavigationType, useSearchParams } from "react-router"
import { ChevronRight, Plus, Eye, Users, Search, SlidersHorizontal, Building2, KeyRound } from "lucide-react"
import { useCurrentUser } from "../lib/auth"
import { supabase } from "../lib/supabase"
import { requestSync } from "../lib/sync"
import { useRestoreScroll } from "../hooks/useRestoreScroll"
import { AdminNav } from "../components/AdminNav"
import { PhoneSheet } from "../components/PhoneSheet"
import type { User } from "../types"
import Backups from "./Backups"
import "./portal.css"

interface Organization {
  name: string
  enabled: boolean
  plans: boolean
  photos: boolean
  documents: boolean
}
interface Access {
  orgs: Organization[]
  people: User[]
}
const rights = { enabled: "Доступ к объекту", plans: "Планы", photos: "Фотографии", documents: "Документы" }
type Editor =
  | { kind: "person"; user: User }
  | { kind: "rights"; org: Organization }
  | { kind: "create"; org?: string }
  | { kind: "add" }

export default function Admin() {
  const me = useCurrentUser()
  const admin = me?.is_admin
  const [params, setParams] = useSearchParams()
  const tab = params.get("tab") === "copies" ? "copies" : params.get("tab") === "orgs" ? "orgs" : "people"
  const navigation = useNavigationType()
  const query = params.get("q") ?? ""
  const team = params.get("org") ?? ""
  const filter = params.get("filter") ?? ""
  const [filters, setFilters] = useState(false)
  const [editor, edit] = useState<Editor>()
  const [showPassword, reveal] = useState(false)
  const [data, setData] = useState<Access>()
  const [message, setMessage] = useState("")
  const [createdOrg, setCreatedOrg] = useState("")
  const [changed, setChanged] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  useRestoreScroll(!!data)
  useEffect(() => {
    if (navigation === "PUSH") {
      window.scrollTo(0, 0)
      setMessage("")
      setCreatedOrg("")
    }
  }, [tab, team, navigation])
  function change(key: string, value: string) {
    const next = new URLSearchParams(params)
    setCreatedOrg("")
    setMessage("")
    if (value) next.set(key, value)
    else next.delete(key)
    setParams(next, { replace: true })
  }
  function open(value?: Editor) {
    if (changed && !confirm("Закрыть без сохранения изменений?")) return
    setChanged(false)
    setCreatedOrg("")
    setError("")
    setMessage("")
    reveal(false)
    edit(value)
  }
  async function run(action = "list", payload: Record<string, unknown> = {}, success = "") {
    setBusy(true)
    setCreatedOrg("")
    setError("")
    setMessage("")
    let created = false
    try {
      if (action === "create") {
        const result = await supabase.functions.invoke("electro-create", { body: payload })
        if (result.error) throw result.error
        created = true
        action = "list"
        // Сохраняем только название организации для перехода к её сотрудникам.
        payload = { org: payload.org }
      }
      const result = await supabase.rpc("manage_access", { action, payload: created ? {} : payload })
      if (result.error || !result.data) throw result.error
      setData(result.data)
      setChanged(false)
      edit(undefined)
      setMessage(success)
      if (success) {
        if (action === "add") {
          setCreatedOrg(String(payload.name))
          setParams({ tab: "orgs" }, { replace: true })
        }
        if (created) setParams(payload.org ? { org: String(payload.org) } : {}, { replace: true })
        void requestSync()
      }
    } catch {
      if (created) {
        edit(undefined)
        setChanged(false)
      }
      setError(
        created
          ? "Пользователь создан. Обновите список, чтобы увидеть его."
          : action === "list"
            ? "Не удалось загрузить список. Проверьте соединение."
            : "Не удалось сохранить. Проверьте соединение и введённые данные.",
      )
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    if (admin) void run()
  }, [admin])
  if (admin === undefined) return <p>Проверяем права…</p>
  if (!admin) return <Navigate to="/" replace />
  const user = editor?.kind === "person" ? editor.user : undefined
  const org = editor?.kind === "rights" ? editor.org : undefined
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const fields = new FormData(e.currentTarget)
    const name = String(fields.get("name") ?? "").trim()
    if (org) {
      const changes = Object.fromEntries(Object.keys(rights).map((k) => [k, fields.has(k)]))
      if (org.enabled && !changes.enabled && !confirm("Отключить доступ для всех сотрудников «" + org.name + "»?"))
        return
      return void run("rights", { name: org.name, ...changes }, "Права обновлены · " + org.name)
    }
    if (user) {
      const target = String(fields.get("org"))
      if (target === user.viewer_org) return open()
      if (confirm("Перевести " + user.name + " в «" + target + "»? Изменится доступ к материалам."))
        void run("assign", { id: user.id, name: target }, "Организация изменена · " + user.name)
      return
    }
    if (!name) return setError("Укажите название или имя.")
    if (editor?.kind === "add") {
      if (data?.orgs.some((o) => o.name.toLowerCase() === name.toLowerCase()))
        return setError("Такая организация уже есть.")
      return void run("add", { name }, "Организация добавлена · " + name)
    }
    const login = String(fields.get("login")).trim().toLowerCase()
    if (data?.people.some((p) => p.username.toLowerCase() === login)) return setError("Логин уже занят.")
    const target = String(fields.get("org"))
    void run(
      "create",
      { name, login, password: fields.get("password"), org: target === "__crew__" ? "" : target.slice(4) },
      "Пользователь создан · " + name,
    )
  }
  const matches = (value: string) => value.toLowerCase().includes(query.trim().toLowerCase())
  const people =
    data?.people.filter(
      (p) =>
        (!team || p.viewer_org === team) &&
        matches([p.name, p.username, p.viewer_org].join(" ")) &&
        (!filter ||
          (filter === "paused"
            ? p.suspended
            : filter === "viewers"
              ? p.viewer_org
              : filter === "admins"
                ? p.is_admin
                : !p.viewer_org && !p.is_admin)),
    ) ?? []
  const orgs = data?.orgs.filter((o) => matches(o.name)) ?? []
  const organizations = tab === "orgs"
  const count = organizations ? orgs.length : people.length
  const problem = error && <p role="alert">{error}</p>
  return (
    <main className="portal admin-page library">
      {tab === "copies" ? (
        <Backups />
      ) : (
        <>
          <AdminNav
            active={tab}
            action={
              data && (
                <button
                  className="btn btn-primary"
                  onClick={() => open(organizations ? { kind: "add" } : { kind: "create", org: team })}
                >
                  <Plus size={18} />
                  Добавить
                </button>
              )
            }
          />
          <Link className="btn" to="/objects">
            Объекты и доступ менеджеров
          </Link>
          {!editor && error && (
            <div>
              {problem}
              <button className="btn" disabled={busy} onClick={() => void run()}>
                Обновить список
              </button>
            </div>
          )}
          {!data ? (
            !error && <p role="status">Загрузка…</p>
          ) : (
            <>
              {team && !organizations && (
                <div className="admin-team">
                  <Link to="/admin?tab=orgs">← Организации</Link>
                  <strong>{team}</strong>
                  <Link to="/admin">Все пользователи</Link>
                </div>
              )}
              <div className="library-filters">
                <div className="file-search">
                  <label>
                    <Search size={18} />
                    <input
                      type="search"
                      aria-label="Поиск"
                      placeholder={organizations ? "Название организации" : "Поиск по людям"}
                      value={query}
                      onChange={(e) => change("q", e.target.value)}
                    />
                  </label>
                  {!organizations && !team && (
                    <button
                      className="filter-toggle"
                      aria-label="Фильтры"
                      aria-expanded={filters}
                      data-active={!!filter}
                      onClick={() => setFilters(!filters)}
                    >
                      <SlidersHorizontal size={20} />
                    </button>
                  )}
                </div>
                {!organizations && !team && filters && (
                  <div className="file-filters">
                    <select aria-label="Группа" value={filter} onChange={(e) => change("filter", e.target.value)}>
                      <option value="">Все пользователи</option>
                      <option value="crew">Монтажники</option>
                      <option value="viewers">Наблюдатели</option>
                      <option value="admins">Администраторы</option>
                      <option value="paused">Доступ приостановлен</option>
                    </select>
                  </div>
                )}
              </div>
              {message && <p role="status">{message}</p>}
              {createdOrg && organizations && (
                <button className="btn btn-primary w-full" onClick={() => open({ kind: "create", org: createdOrg })}>
                  Добавить первого сотрудника
                </button>
              )}
              <div className="library-tools">
                <span>
                  {organizations ? "Организаций" : "Пользователей"} · {count}
                </span>
                {!organizations && filter && <button onClick={() => change("filter", "")}>Сбросить</button>}
                {!organizations && (
                  <Link to="/password">
                    <KeyRound size={16} />
                    Пароли
                  </Link>
                )}
              </div>
              {!count && (
                <p>
                  {team && !query ? "В организации пока нет сотрудников." : "Ничего не найдено."}{" "}
                  {(query || filter) && (
                    <button
                      className="btn"
                      onClick={() =>
                        setParams(organizations ? { tab: "orgs" } : team ? { org: team } : {}, { replace: true })
                      }
                    >
                      Сбросить фильтры
                    </button>
                  )}
                </p>
              )}
              <div className="admin-list">
                {organizations
                  ? orgs.map((o) => (
                      <div key={o.name} className="admin-org">
                        <button onClick={() => open({ kind: "rights", org: o })}>
                          <span className="admin-symbol">
                            <Building2 size={22} />
                          </span>
                          <span>
                            <strong>{o.name}</strong>

                            <small>
                              {o.enabled
                                ? ["Работы", o.plans && "Планы", o.photos && "Фото", o.documents && "Документы"]
                                    .filter(Boolean)
                                    .join(" · ")
                                : "Доступ отключён"}
                            </small>
                          </span>
                          <ChevronRight />
                        </button>
                        <div className="org-links">
                          <Link to={"/admin?" + new URLSearchParams({ org: o.name })}>
                            <Users size={16} />
                            Сотрудники · {data.people.filter((p) => p.viewer_org === o.name).length}
                          </Link>
                          {o.enabled && (
                            <Link to="/preview" state={{ fromAdmin: true, organization: o.name }}>
                              <Eye size={16} />
                              Их кабинет
                            </Link>
                          )}
                        </div>
                      </div>
                    ))
                  : people.map((p) => (
                      <button key={p.id} onClick={() => open({ kind: "person", user: p })}>
                        <span className="admin-symbol" aria-hidden="true">
                          {p.name
                            .trim()
                            .split(/\s+/)
                            .slice(0, 2)
                            .map((word) => word[0])
                            .join("")
                            .toUpperCase()}
                        </span>
                        <span>
                          <strong>{p.name}</strong> <span className="admin-login">@{p.username}</span>
                          <small>
                            {p.is_admin ? "Администратор" : p.viewer_org || "Монтажник"}
                            {p.suspended
                              ? " · Доступ приостановлен"
                              : data.orgs.some((o) => o.name === p.viewer_org && !o.enabled)
                                ? " · Организация отключена"
                                : ""}
                          </small>
                        </span>
                        <ChevronRight />
                      </button>
                    ))}
              </div>
              {editor && (
                <PhoneSheet
                  title={
                    user?.name ?? org?.name ?? (editor.kind === "create" ? "Новый пользователь" : "Новая организация")
                  }
                  close={() => {
                    if (!busy) open()
                  }}
                >
                  <form
                    className="admin-editor"
                    key={editor.kind}
                    onChange={(event) => {
                      const fields = new FormData(event.currentTarget)
                      if (org)
                        setChanged(
                          (Object.keys(rights) as (keyof typeof rights)[]).some((k) => fields.has(k) !== org[k]),
                        )
                      else if (user) setChanged(fields.get("org") !== user.viewer_org)
                      else
                        setChanged(
                          ["name", "login", "password"].some((k) => !!fields.get(k)) ||
                            fields.get("org") !==
                              (editor.kind === "create" ? (editor.org ? "org:" + editor.org : "") : null),
                        )
                    }}
                    onSubmit={submit}
                  >
                    <fieldset disabled={busy}>
                      {org ? (
                        <>
                          <p>При включённом доступе видны помещения и перечень работ.</p>
                          {(Object.keys(rights) as (keyof typeof rights)[]).map((k) => (
                            <label key={k} className="admin-check">
                              <input type="checkbox" name={k} defaultChecked={org[k]} />
                              {rights[k]}
                            </label>
                          ))}
                          <button
                            type="button"
                            className="btn"
                            disabled={changed}
                            onClick={() => open({ kind: "create", org: org.name })}
                          >
                            {changed ? "Сначала сохраните права" : "Добавить сотрудника в организацию"}
                          </button>
                        </>
                      ) : user ? (
                        <>
                          <p>Логин · {user.username}</p>
                          {user.viewer_org && (
                            <label>
                              Организация
                              <select name="org" className="field" defaultValue={user.viewer_org}>
                                {data.orgs.map((o) => (
                                  <option key={o.name}>{o.name}</option>
                                ))}
                              </select>
                            </label>
                          )}
                          <Link
                            className="btn"
                            onClick={(e) => {
                              if (changed && !confirm("Перейти без сохранения изменений?")) e.preventDefault()
                            }}
                            to={me?.id === user.id ? "/password" : "/password?user=" + encodeURIComponent(user.id)}
                          >
                            Изменить пароль
                          </Link>
                          {!user.is_admin && (
                            <button
                              type="button"
                              disabled={changed}
                              className="btn"
                              onClick={() => {
                                const label = user.suspended ? "Вернуть доступ" : "Приостановить доступ"
                                if (confirm(label + " для " + user.name + " (" + user.username + ")?"))
                                  void run(
                                    "suspend",
                                    { id: user.id, suspended: !user.suspended },
                                    user.suspended ? "Доступ восстановлен" : "Доступ приостановлен",
                                  )
                              }}
                            >
                              {user.suspended ? "Вернуть доступ" : "Приостановить доступ"}
                            </button>
                          )}
                        </>
                      ) : (
                        <>
                          <label>
                            {editor.kind === "add" ? "Название организации" : "Имя"}
                            <input
                              name="name"
                              className="field"
                              required
                              maxLength={editor.kind === "add" ? 90 : 100}
                            />
                          </label>
                          {editor.kind === "create" && (
                            <>
                              <label>
                                Логин
                                <input
                                  name="login"
                                  autoCapitalize="none"
                                  autoComplete="off"
                                  className="field"
                                  placeholder="Латиницей, от 3 символов"
                                  pattern="[a-zA-Z0-9._\-]{3,48}"
                                  required
                                />
                              </label>
                              <label>
                                Пароль
                                <input
                                  className="field"
                                  type={showPassword ? "text" : "password"}
                                  autoComplete="new-password"
                                  name="password"
                                  placeholder="От 10 символов"
                                  minLength={10}
                                  required
                                />
                              </label>
                              <label className="admin-check">
                                <input type="checkbox" checked={showPassword} onChange={() => reveal(!showPassword)} />
                                Показать пароль
                              </label>
                              <label>
                                Доступ
                                <select
                                  className="field"
                                  name="org"
                                  required
                                  defaultValue={editor.org ? "org:" + editor.org : ""}
                                >
                                  <option disabled value="">
                                    Выберите роль или организацию
                                  </option>
                                  {data.orgs.map((o) => (
                                    <option key={o.name} value={"org:" + o.name}>
                                      {o.name} · просмотр
                                    </option>
                                  ))}
                                  <option value="__crew__">Монтажник · запись и чтение</option>
                                </select>
                              </label>
                            </>
                          )}
                        </>
                      )}
                    </fieldset>
                    {problem}
                    {(!user || user.viewer_org) && (
                      <div className="flex gap-2">
                        <button type="button" className="btn" disabled={busy} onClick={() => open()}>
                          Отмена
                        </button>
                        <button className="btn btn-primary flex-1" disabled={busy}>
                          {busy ? "Сохранение…" : user || org ? "Сохранить" : "Создать"}
                        </button>
                      </div>
                    )}
                  </form>
                </PhoneSheet>
              )}
            </>
          )}
        </>
      )}
    </main>
  )
}
