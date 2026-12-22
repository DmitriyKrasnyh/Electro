import { useEffect, useState, type ReactNode } from "react"
import { Link, NavLink, useLocation, useSearchParams } from "react-router"
import {
  Cross,
  Building2,
  House,
  ClipboardList,
  Map as MapIcon,
  FolderOpen,
  Menu,
  CalendarDays,
  Warehouse,
  QrCode,
  Wallet,
  Bell,
  Sun,
  Moon,
  Settings2,
  BookOpen,
  Camera,
  Plug,
  Network,
  SlidersHorizontal,
  Cloud,
  KeyRound,
  LayoutGrid,
  type LucideIcon,
} from "lucide-react"
import { useCurrentUser } from "../lib/auth"
import { useLoad } from "../hooks/useLoad"
import { PhoneActions } from "./PhoneActions"
import { TaskCard } from "./TaskCard"
import { LoadStatus } from "./LoadStatus"
import { useRestoreScroll } from "../hooks/useRestoreScroll"
import { getTasks, getDirectories, waitingOn } from "../lib/data"
import { isOverdue, sortTasks } from "../lib/format"
import { PageHeader } from "./PageHeader"
import { SYSTEM_LABELS } from "../types"
import { AlertContext, useAlertFeed } from "../lib/alerts"
const routes: [string, string, LucideIcon, boolean?][] = [
  ["/", "Главная", House],
  ["/tasks", "Задачи", ClipboardList],
  ["/plans", "Планы", MapIcon],
  ["/documents", "Документы", FolderOpen],
  ["/more", "Ещё", Menu],
  ["/objects", "Объекты", Building2],
  ["/alerts", "Уведомления", Bell],
  ["/calendar", "График", CalendarDays],
  ["/warehouse", "Склад", Warehouse],
  ["/costs", "Объёмы и стоимость", Wallet, true],
  ["/labels", "Маркировка", QrCode],
  ["/reports", "Журнал и фотоотчёты", BookOpen],
  ["/cables", "Кабельный журнал", Network],
  ["/panels", "Щиты", LayoutGrid],
  ["/hidden-works", "Фото скрытых работ", Camera],
  ["/grounding", "Заземление", Plug],
  ["/directories", "Помещения", SlidersHorizontal],
  ["/admin", "Администрирование", Settings2, true],
  ["/sync", "Синхронизация", Cloud],
  ["/password", "Пароль", KeyRound],
]
export function Theme() {
  const [dark, setDark] = useState(document.documentElement.dataset.theme === "dark")
  useEffect(() => {
    const update = () => setDark(document.documentElement.dataset.theme === "dark")
    window.addEventListener("electro-theme", update)
    return () => window.removeEventListener("electro-theme", update)
  }, [])
  return (
    <button
      className="theme"
      type="button"
      aria-label={dark ? "Светлая тема" : "Тёмная тема"}
      title={dark ? "Светлая тема" : "Тёмная тема"}
      onClick={() => {
        const theme = dark ? "light" : "dark"
        localStorage.setItem("electro-theme", theme)
        document.documentElement.dataset.theme = theme
        window.dispatchEvent(new Event("electro-theme"))
      }}
    >
      {dark ? <Sun /> : <Moon />}
    </button>
  )
}
export function Workspace({ children }: { children: ReactNode }) {
  const user = useCurrentUser()
  const { pathname } = useLocation()
  const alerts = useAlertFeed()
  const { unread } = alerts
  if (/\/(layers|print)$/.test(pathname) || pathname.startsWith("/documents/") || pathname === "/preview")
    return <>{children}</>
  return (
    <AlertContext.Provider value={alerts}>
      <div className={pathname.startsWith("/tasks/") ? "work task-flow" : "work"}>
        <aside className="rail no-print">
          <Link className="wordmark" to="/">
            <Cross size={26} strokeWidth={3} />
            <span>
              ClinicPass<small>Electro · Паспорт объекта</small>
            </span>
          </Link>
          <nav>
            {routes.map(([path, name, Icon, admin], i) =>
              admin && !user?.is_admin ? null : (
                <NavLink
                  end={path === "/"}
                  key={path}
                  to={path}
                  className={i > 4 ? "wide-link" : path === "/plans" && pathname.endsWith("/plan") ? "active" : ""}
                >
                  <Icon size={20} />
                  {path === "/plans" ? (
                    <>
                      <span className="desktop-only">Планы и схемы</span>
                      <span className="phone-only">Планы</span>
                    </>
                  ) : (
                    name
                  )}
                  {path === "/alerts" && !!unread && <b>{unread}</b>}
                  {path === "/more" && !!unread && <i />}
                </NavLink>
              ),
            )}
            <PhoneActions key={pathname} />
          </nav>
          <div className="userbar">
            <span>{user?.name}</span>
            <Theme />
          </div>
        </aside>
        <div className="work-content">{children}</div>
      </div>
    </AlertContext.Provider>
  )
}
export function More() {
  const user = useCurrentUser()
  return (
    <>
      <PageHeader title="Разделы" right={<Theme />} />
      <main className="page menu-grid">
        {[routes[3], ...routes.slice(5)].map(([path, name, Icon, admin]) =>
          admin && !user?.is_admin ? null : (
            <Link className="panel" key={path} to={path}>
              <Icon />
              {name}
            </Link>
          ),
        )}
      </main>
    </>
  )
}
export function AllTasks() {
  const user = useCurrentUser()
  const { data, error, reload } = useLoad(async () => {
    const [tasks, directories] = await Promise.all([getTasks(), getDirectories()])
    const names = new Map(
      [...directories.rooms, ...directories.floors, ...directories.users].map((item) => [item.id, item.name]),
    )
    return { tasks: sortTasks(tasks), directories, names, byId: new Map(tasks.map((t) => [t.id, t])) }
  }, [])
  useRestoreScroll(!!data)
  const [params, setParams] = useSearchParams()
  const q = params.get("q") ?? ""
  const filters = ["Открытые", "Мои", "Просрочены", "Блокировки", "Сданные", "Все"]
  const filter = filters.find((f) => f === params.get("filter")) ?? filters[0]
  function change(key: string, value: string) {
    const copy = new URLSearchParams(params)
    if (value) copy.set(key, value)
    else copy.delete(key)
    setParams(copy, { replace: true })
  }
  const search = q.trim().toLowerCase()
  const tasks = data?.tasks.filter(
    (t) =>
      (!search ||
        [
          t.title,
          SYSTEM_LABELS[t.system],
          t.marking,
          data.names.get(t.room),
          data.names.get(t.floor),
          data.names.get(t.assignee),
        ]
          .join(" ")
          .toLowerCase()
          .includes(search)) &&
      (filter === "Все" ||
        (filter === "Сданные"
          ? t.status === "done"
          : t.status !== "done" &&
            (filter === "Открытые" ||
              (filter === "Мои" && t.assignee === user?.id) ||
              (filter === "Просрочены" && isOverdue(t)) ||
              (filter === "Блокировки" && t.blocked)))),
  )
  return (
    <>
      <PageHeader
        title="Все задачи"
        right={
          <Link className="btn btn-header" to="/tasks/new">
            + Задача
          </Link>
        }
      />
      <main className="page cp-register">
        <input
          className="field"
          type="search"
          enterKeyHint="search"
          placeholder="Задача, помещение, исполнитель"
          aria-label="Поиск по задачам"
          value={q}
          onChange={(e) => change("q", e.target.value)}
        />
        <div className="flex items-center gap-3">
          <select
            className="field flex-1"
            aria-label="Фильтр задач"
            value={filter}
            onChange={(e) => change("filter", e.target.value)}
          >
            {filters.map((f) => (
              <option key={f}>{f}</option>
            ))}
          </select>
          <span aria-live="polite">Задач: {tasks?.length ?? "…"}</span>
        </div>
        {tasks && tasks.length > 0 && (
          <div className="cp-columns">
            <span>Задача</span>
            <span>Статус</span>
            <span>Расположение</span>
            <span>Исполнитель и срок</span>
          </div>
        )}
        {!data && <LoadStatus error={error} onRetry={reload} />}
        {data &&
          tasks?.map((task) => (
            <TaskCard
              key={task.id}
              task={task}
              directories={data.directories}
              showSystem
              waitingOn={waitingOn(task, data.byId)}
            />
          ))}
        {tasks?.length === 0 && (
          <p>
            Задач нет.{" "}
            <button className="btn" onClick={() => setParams({ filter: "Все" }, { replace: true })}>
              Показать все
            </button>
          </p>
        )}
      </main>
    </>
  )
}
