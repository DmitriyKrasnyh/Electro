import { Link } from "react-router"
import { useLoad } from "../hooks/useLoad"
import { getProjectObject } from "../lib/data"
import type { Task } from "../types"
import { isOverdue } from "../lib/format"

export function Overview({ tasks }: { tasks: Task[] }) {
  const { data: project } = useLoad(getProjectObject, [])
  const done = tasks.filter((t) => t.status === "done").length
  const percent = tasks.length ? Math.round((done / tasks.length) * 100) : 0
  return (
    <section className="overview">
      <h2>{project?.name || "Электромонтаж"}</h2>
      <Link to="/tasks?filter=Сданные" className="completion">
        <span>
          Задачи · сдано {done} из {tasks.length}
        </span>
        <b>{percent}%</b>
      </Link>
      <div className="progress-track">
        <div style={{ width: percent + "%" }} />
      </div>
      <div className="metrics">
        <Link to="/tasks">
          Открыто <b>{tasks.length - done}</b>
        </Link>
        <Link to="/tasks?filter=Блокировки">
          Блокировки <b>{tasks.filter((t) => t.blocked && t.status !== "done").length}</b>
        </Link>
        <Link to="/tasks?filter=Просрочены">
          Просрочено <b>{tasks.filter(isOverdue).length}</b>
        </Link>
      </div>
    </section>
  )
}
