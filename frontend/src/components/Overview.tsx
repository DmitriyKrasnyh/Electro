import { Link } from "react-router"
import {
  ArrowRight,
  BookOpen,
  CalendarDays,
  Camera,
  ClipboardList,
  FileText,
  Map as MapIcon,
  QrCode,
  PanelsTopLeft,
  TriangleAlert,
  Warehouse,
  type LucideIcon,
} from "lucide-react"
import type { Directories } from "../lib/data"
import type { ProjectDocument, Task } from "../types"
import { TASK_SYSTEMS, SYSTEM_LABELS, STATUS_LABELS } from "../types"
import { formatDate, isOverdue, sortTasks } from "../lib/format"

const shortcuts: [string, string, LucideIcon][] = [
  ["/calendar", "График", CalendarDays],
  ["/warehouse", "Закупка и склад", Warehouse],
  ["/labels", "Маркировка", QrCode],
  ["/reports", "Отчёты", BookOpen],
]

interface Props {
  tasks: Task[]
  directories: Directories
  documents: ProjectDocument[]
  photos: number
  panelCount: number
}

export function Overview({ tasks, directories, documents, photos, panelCount }: Props) {
  const active = sortTasks(tasks.filter((t) => t.status !== "done"))
  const done = tasks.length - active.length
  const percent = tasks.length ? Math.round((done / tasks.length) * 100) : 0
  const cards: [string, string, LucideIcon, number][] = [
    ["/documents", "Документы", FileText, documents.length],
    ["/plans", "Планы этажей", MapIcon, directories.floors.filter((f) => f.plan).length],
    ["/hidden-works", "Скрытые работы", Camera, photos],
    ["/panels", "Щиты", PanelsTopLeft, panelCount],
    ["/tasks", "Открытые задачи", ClipboardList, active.length],
    ["/tasks?filter=Просрочены", "Просрочено", TriangleAlert, active.filter(isOverdue).length],
  ]
  return (
    <>
      <nav className="cp-stats" aria-label="Сводка по объекту">
        {cards.map(([url, label, Icon, count]) => (
          <Link key={url} to={url}>
            <Icon size={20} />
            <span>{label}</span>
            <b>{count}</b>
          </Link>
        ))}
      </nav>
      <div className="cp-grid">
        <section className="cp-card">
          <div className="cp-heading">
            <h2>Состояние систем</h2>
            <Link to="/tasks?filter=Сданные">
              Сдано {done} из {tasks.length}
            </Link>
          </div>
          <div className="cp-progress">
            <Link className="cp-ring" to="/tasks?filter=Сданные">
              <svg viewBox="0 0 120 120" aria-hidden="true">
                <circle cx="60" cy="60" r="54" />
                <circle cx="60" cy="60" r="54" pathLength="100" strokeDasharray={percent + " 100"} />
              </svg>
              <b>{tasks.length ? percent + "%" : "—"}</b>Задач сдано
            </Link>
            <div>
              {TASK_SYSTEMS.map((system) => {
                const list = tasks.filter((t) => t.system === system)
                const n = list.filter((t) => t.status === "done").length
                return (
                  <Link className="cp-system" key={system} to={"/systems/" + system}>
                    <span>{SYSTEM_LABELS[system]}</span>
                    <b>
                      {n} / {list.length}
                    </b>
                    <i>
                      <i style={{ width: (list.length ? (n / list.length) * 100 : 0) + "%" }} />
                    </i>
                  </Link>
                )
              })}
            </div>
          </div>
        </section>
        <section className="cp-card">
          <div className="cp-heading">
            <h2>Активные задачи</h2>
            <Link to="/tasks">
              Все задачи <ArrowRight />
            </Link>
          </div>
          {active.slice(0, 5).map((t) => (
            <Link key={t.id} to={"/tasks/" + t.id} className="cp-row">
              <ClipboardList size={17} />
              <span>
                {t.title}
                <small>
                  {[SYSTEM_LABELS[t.system], directories.rooms.find((r) => r.id === t.room)?.name]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
              </span>
              <em data-alert={!!t.blocked || isOverdue(t)}>
                {t.blocked ? "Блокировка" : isOverdue(t) ? "Просрочено" : STATUS_LABELS[t.status]}
              </em>
              <time>{formatDate(t.due_date).slice(0, 5)}</time>
            </Link>
          ))}
          {!active.length && <p>Открытых задач нет</p>}
        </section>
        <section className="cp-card cp-docs">
          <div className="cp-heading">
            <h2>Последние документы</h2>
            <Link to="/documents">
              Все <ArrowRight />
            </Link>
          </div>
          {documents.slice(0, 4).map((d) => (
            <Link key={d.id} className="cp-row" to={"/documents/" + d.id}>
              <FileText size={17} />
              <span>{d.title}</span>
              <time>{formatDate(d.created)}</time>
            </Link>
          ))}
          {!documents.length && <p>Документов пока нет</p>}
        </section>
        <section className="cp-card">
          <div className="cp-heading">
            <h2>Быстрый доступ</h2>
            <Link to="/more">
              Все разделы <ArrowRight />
            </Link>
          </div>
          <nav className="cp-links">
            {shortcuts.map(([url, label, Icon]) => (
              <Link key={url} to={url}>
                <Icon />
                {label}
              </Link>
            ))}
          </nav>
        </section>
      </div>
    </>
  )
}
