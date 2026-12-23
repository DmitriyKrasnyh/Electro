import { projectRows } from "../lib/data"
import { Overview } from "../components/Overview"
import { Theme } from "../components/Workspace"
import { Bell, Building2, Search, LogOut } from "lucide-react"
import { useAlerts } from "../lib/alerts"
import { Link } from "react-router"
import { GlobalSearch } from "../components/GlobalSearch"
import { LoadStatus } from "../components/LoadStatus"
import { PageHeader } from "../components/PageHeader"
import { QuickAddButton } from "../components/QuickAddButton"

import { TaskCard } from "../components/TaskCard"
import { useLoad } from "../hooks/useLoad"
import { useRestoreScroll } from "../hooks/useRestoreScroll"
import { logout, useCurrentUser } from "../lib/auth"
import { db } from "../lib/db"
import { getProjectObject, getDirectories, getTasks, waitingOn, type Directories } from "../lib/data"
import { sortTasks } from "../lib/format"
import { useInstallPrompt } from "../lib/install"
import { type Task } from "../types"

export default function HomePage() {
  const user = useCurrentUser()
  const { unread } = useAlerts()
  const install = useInstallPrompt()
  const { data, error, reload } = useLoad(async () => {
    const [tasks, directories, cableLines, panels, project, documents, photos] = await Promise.all([
      getTasks(),
      getDirectories(),
      projectRows(db.cable_lines.toArray()),
      projectRows(db.panels.toArray()),
      getProjectObject(),
      projectRows(db.documents.toArray()),
      projectRows(db.site_photos.toArray()).then((rows) => rows.length),
    ])
    documents.sort((a, b) => (b.created ?? "").localeCompare(a.created ?? ""))
    return {
      project,
      documents,
      photos,
      tasks,
      directories,
      cableLines,
      panels,
      tasksById: new Map(tasks.map((task) => [task.id, task])),
    }
  }, [])

  useRestoreScroll(Boolean(data))

  async function handleLogout() {
    if (!window.confirm("Выйти из ClinicPass на этом устройстве?")) return
    const unsent = await logout()
    if (unsent > 0) {
      window.alert(
        `Выйти пока нельзя: есть неотправленные изменения (${unsent}). ` +
          "Выход стирает данные с этого устройства, и они бы пропали.",
      )
    }
  }

  return (
    <>
      <PageHeader
        title={
          <>
            <span className="phone-only">ClinicPass</span>
            <span className="desktop-only">Обзор объекта</span>
          </>
        }
        subtitle={user?.name}
        right={
          <>
            <Link to="/alerts" className="notice-link" aria-label={"Уведомления, непрочитанных " + unread}>
              <Bell size={19} />
              {unread > 0 && <b>{unread}</b>}
            </Link>
            <div className="cp-profile">
              <b>{user?.name?.slice(0, 1)}</b>
              <div>
                {user?.name}
                <small>{user?.is_admin ? "Администратор" : "Монтажник"}</small>
              </div>
            </div>
            <Theme />
            <button
              type="button"
              className="btn btn-header cp-logout"
              aria-label="Выйти"
              onClick={() => void handleLogout()}
            >
              <LogOut size={18} />
              <span>Выйти</span>
            </button>
          </>
        }
      />
      <main className="page home">
        {!data ? (
          <LoadStatus error={error} onRetry={reload} />
        ) : (
          <>
            <div className="cp-top">
              <div className="cp-object">
                <Building2 />
                <div>
                  <h2>{data.project?.name || "Электромонтаж"}</h2>
                  <span>
                    Этажей · {data.directories.floors.length}　 Помещений · {data.directories.rooms.length}
                  </span>
                </div>
              </div>
              <div className="tools-row">
                <Search className="cp-search" size={17} />
                <GlobalSearch
                  tasks={data.tasks}
                  cableLines={data.cableLines}
                  panels={data.panels}
                  directories={data.directories}
                />
                <QuickAddButton />
              </div>
            </div>
            <nav className="cp-tabs" aria-label="Разделы объекта">
              <Link to="/" aria-current="page">
                Обзор
              </Link>
              <Link to="/tasks?filter=Мои">
                Мои задачи · {data.tasks.filter((t) => t.assignee === user?.id && t.status !== "done").length}
              </Link>
              <Link to="/objects">Объекты</Link>
              <Link to="/directories">Помещения</Link>
              <Link to="/documents">Документация</Link>
              <Link to="/plans">Планы и схемы</Link>
              <Link to="/tasks?filter=Блокировки">Блокировки</Link>
            </nav>
            <Overview
              tasks={data.tasks}
              directories={data.directories}
              documents={data.documents}
              photos={data.photos}
              panelCount={data.panels.length}
            />
            {user?.is_admin && (
              <nav className="admin-quick" aria-label="Администратор">
                <Link to="/admin">Пользователи</Link>
                <Link to="/publications">Публикации</Link>
                <Link to="/preview">Предпросмотр</Link>
              </nav>
            )}
            <div className="cp-personal">
              <TaskSection
                title="Мои задачи"
                emptyText="Открытых задач на вас нет."
                // Сданные задачи здесь только мешали бы, они остаются в списках систем.
                tasks={data.tasks.filter((task) => task.assignee === user?.id && task.status !== "done")}
                directories={data.directories}
                tasksById={data.tasksById}
              />
              <TaskSection
                title="Заблокировано"
                emptyText="Заблокированных задач нет."
                tasks={data.tasks.filter((task) => task.blocked && task.status !== "done")}
                directories={data.directories}
                tasksById={data.tasksById}
              />
            </div>
            <div className="home-links">
              {install && (
                <button type="button" className="btn w-full" onClick={install}>
                  Установить на экран телефона
                </button>
              )}
            </div>
          </>
        )}
      </main>
    </>
  )
}

interface TaskSectionProps {
  title: string
  emptyText: string
  tasks: Task[]
  directories: Directories
  tasksById: Map<string, Task>
}

function TaskSection({ title, emptyText, tasks, directories, tasksById }: TaskSectionProps) {
  return (
    <section>
      <h2 className="mb-2 pt-2 text-xl font-bold">
        {title} <span className="font-semibold text-gray-700 tabular-nums">{tasks.length}</span>
      </h2>
      {tasks.length === 0 ? (
        <p className="text-gray-700">{emptyText}</p>
      ) : (
        <div className="space-y-3">
          {sortTasks(tasks).map((task) => (
            <TaskCard
              key={task.id}
              task={task}
              directories={directories}
              showSystem
              waitingOn={waitingOn(task, tasksById)}
            />
          ))}
        </div>
      )}
    </section>
  )
}
