import { Overview } from "../components/Overview"
import { Theme } from "../components/Workspace"
import { Bell } from "lucide-react"
import { useAlerts } from "../lib/alerts"
import { Link } from "react-router"
import { GlobalSearch } from "../components/GlobalSearch"
import { LoadStatus } from "../components/LoadStatus"
import { PageHeader } from "../components/PageHeader"
import { QuickAddButton } from "../components/QuickAddButton"
import { SystemCard } from "../components/SystemCard"
import { TaskCard } from "../components/TaskCard"
import { useLoad } from "../hooks/useLoad"
import { useRestoreScroll } from "../hooks/useRestoreScroll"
import { logout, useCurrentUser } from "../lib/auth"
import { db } from "../lib/db"
import { getDirectories, getTasks, waitingOn, type Directories } from "../lib/data"
import { sortTasks } from "../lib/format"
import { useInstallPrompt } from "../lib/install"
import { TASK_SYSTEMS, type Task } from "../types"

export default function HomePage() {
  const user = useCurrentUser()
  const { unread } = useAlerts()
  const install = useInstallPrompt()
  const { data, error, reload } = useLoad(async () => {
    const [tasks, directories, cableLines, panels] = await Promise.all([
      getTasks(),
      getDirectories(),
      db.cable_lines.toArray(),
      db.panels.toArray(),
    ])
    return { tasks, directories, cableLines, panels, tasksById: new Map(tasks.map((task) => [task.id, task])) }
  }, [])

  useRestoreScroll(Boolean(data))

  async function handleLogout() {
    if (!window.confirm("Выйти из Electro на этом устройстве?")) return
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
        title="Electro"
        subtitle={user?.name}
        right={
          <>
            <Link to="/alerts" className="notice-link" aria-label={"Уведомления, непрочитанных " + unread}>
              <Bell size={19} />
              {unread > 0 && <b>{unread}</b>}
            </Link>
            <Theme />
            <button type="button" className="btn btn-header" onClick={() => void handleLogout()}>
              Выйти
            </button>
          </>
        }
      />
      <main className="page home">
        {!data ? (
          <LoadStatus error={error} onRetry={reload} />
        ) : (
          <>
            <Overview tasks={data.tasks} />
            {user?.is_admin && (
              <nav className="admin-quick" aria-label="Администратор">
                <Link to="/admin">Пользователи</Link>
                <Link to="/publications">Публикации</Link>
                <Link to="/preview">Предпросмотр</Link>
              </nav>
            )}
            <div className="tools-row">
              <GlobalSearch
                tasks={data.tasks}
                cableLines={data.cableLines}
                panels={data.panels}
                directories={data.directories}
              />
              <QuickAddButton />
            </div>

            <nav className="phone-only home-quick" aria-label="Быстрый доступ">
              <Link to="/tasks?filter=Мои">
                Мои задачи · {data.tasks.filter((task) => task.assignee === user?.id && task.status !== "done").length}
              </Link>
              <Link to="/documents">Документы</Link>
            </nav>
            <section className="systems">
              <div className="system-row system-head">
                <h2>Система</h2>
                <span>Всего</span>
                <span>Сдано</span>
                <span>Блок.</span>
              </div>
              {TASK_SYSTEMS.map((system) => (
                <SystemCard key={system} system={system} tasks={data.tasks.filter((task) => task.system === system)} />
              ))}
            </section>

            <nav className="shortcuts">
              <Link to="/calendar">График</Link>
              <Link to="/warehouse">Склад</Link>
              <Link to="/labels">Этикетки</Link>
              <Link to="/reports">Отчёты</Link>
            </nav>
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

            <div className="home-links">
              <Link to="/more">Все разделы</Link>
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
