import { type ReactNode } from "react"
import { Link, useSearchParams } from "react-router"
import type { Directories } from "../lib/data"
import { nameById } from "../lib/format"
import { STATUS_LABELS, SYSTEM_LABELS, type CableLine, type Panel, type Task } from "../types"

interface GlobalSearchProps {
  tasks: Task[]
  cableLines: CableLine[]
  panels: Panel[]
  directories: Directories
}

const LIMIT = 6

// Поиск по всему объекту: задачи, линии журнала, помещения, щиты.
// Например «i64» находит линию, «12» — помещение и задачи в нём.
export function GlobalSearch({ tasks, cableLines, panels, directories }: GlobalSearchProps) {
  const [params, setParams] = useSearchParams()
  const query = params.get("q") ?? ""
  function setQuery(q: string) {
    const next = new URLSearchParams(params)
    if (q) next.set("q", q)
    else next.delete("q")
    setParams(next, { replace: true })
  }
  const q = query.trim().toLowerCase()
  const has = (text: string) => text.toLowerCase().includes(q)

  const rooms = q ? directories.rooms.filter((room) => has(room.name)) : []
  const roomIds = new Set(rooms.map((room) => room.id))
  const foundTasks = q ? tasks.filter((task) => has(task.title) || has(task.marking) || roomIds.has(task.room)) : []
  const lines = q ? cableLines.filter((line) => has(line.marking) || has(line.to_point) || roomIds.has(line.room)) : []
  const foundPanels = q ? panels.filter((panel) => has(panel.name)) : []
  const total = rooms.length + foundTasks.length + lines.length + foundPanels.length

  return (
    <section className="space-y-3">
      <input
        type="search"
        className="field"
        placeholder="Поиск по объекту"
        aria-label="Поиск по объекту"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {q && total === 0 && <p className="text-gray-700">Ничего не найдено.</p>}
      {q && total > 0 && (
        <div className="space-y-4 border-2 border-gray-950 bg-white p-3">
          <Group title="Помещения" count={rooms.length}>
            {rooms.slice(0, LIMIT).map((room) => (
              <Result
                key={room.id}
                to={`/rooms/${room.id}`}
                title={room.name}
                note={nameById(directories.floors, room.floor)}
              />
            ))}
          </Group>
          <Group title="Задачи" count={foundTasks.length}>
            {foundTasks.slice(0, LIMIT).map((task) => (
              <Result
                key={task.id}
                to={`/tasks/${task.id}`}
                title={task.title}
                note={[SYSTEM_LABELS[task.system], nameById(directories.rooms, task.room), STATUS_LABELS[task.status]]
                  .filter(Boolean)
                  .join(" · ")}
              />
            ))}
          </Group>
          <Group title="Кабельный журнал" count={lines.length}>
            {lines.slice(0, LIMIT).map((line) => (
              <Result
                key={line.id}
                to={`/cables?q=${encodeURIComponent(line.marking)}`}
                title={line.marking}
                mono
                note={[
                  line.to_point || nameById(directories.rooms, line.room),
                  line.laid_at ? "проведён" : "не проведён",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              />
            ))}
          </Group>
          <Group title="Щиты" count={foundPanels.length}>
            {foundPanels.slice(0, LIMIT).map((panel) => (
              <Result
                key={panel.id}
                to={`/panels/${panel.id}`}
                title={panel.name}
                note={nameById(directories.rooms, panel.room)}
              />
            ))}
          </Group>
        </div>
      )}
    </section>
  )
}

function Group({ title, count, children }: { title: string; count: number; children: ReactNode }) {
  if (count === 0) return null
  return (
    <div className="space-y-1">
      <p className="text-sm font-bold tracking-wider text-gray-700 uppercase">
        {title} · {count}
        {count > LIMIT && ` (показаны первые ${LIMIT}, уточните запрос)`}
      </p>
      {children}
    </div>
  )
}

function Result({ to, title, note, mono = false }: { to: string; title: string; note?: string; mono?: boolean }) {
  return (
    <Link to={to} className="block border-2 border-gray-300 px-3 py-2 active:bg-gray-100">
      <span className={`block leading-snug font-semibold break-words ${mono ? "font-mono" : ""}`}>{title}</span>
      {note && <span className="block text-base leading-snug text-gray-700">{note}</span>}
    </Link>
  )
}
