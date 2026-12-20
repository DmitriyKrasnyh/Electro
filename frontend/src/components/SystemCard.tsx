import { Link } from "react-router"
import { SYSTEM_LABELS, type Task, type TaskSystem } from "../types"

export function SystemCard({ system, tasks }: { system: TaskSystem; tasks: Task[] }) {
  const done = tasks.filter((t) => t.status === "done").length
  const blocked = tasks.filter((t) => t.blocked && t.status !== "done").length
  return (
    <Link className="system-row" to={"/systems/" + system}>
      <span>{SYSTEM_LABELS[system]}</span>
      <span aria-label={"Всего " + tasks.length}>{tasks.length}</span>
      <span aria-label={"Сдано " + done}>{done}</span>
      <span aria-label={"Блокировки " + blocked} className={blocked ? "text-red-700" : ""}>
        {blocked || "—"}
      </span>
    </Link>
  )
}
