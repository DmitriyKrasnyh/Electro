import { useState } from "react"
import { createTaskBatch, type Directories, type TaskFields } from "../lib/data"
import { roomLabel } from "../lib/format"
import { SYSTEM_LABELS, TASK_SYSTEMS, type Task } from "../types"

export function BatchTasks({ directories, tasks }: { directories: Directories; tasks: Task[] }) {
  const [value, setValue] = useState("")
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState("")
  const seen = new Set(tasks.map((t) => [t.floor, t.room, t.title.trim().toLowerCase()].join("|")))
  const rows = value
    .split("\n")
    .filter((s) => s.trim())
    .map((line) => {
      const [place, code, ...rest] = line.split("|").map((s) => s.trim())
      const title = rest.join(" ").trim()
      const system = TASK_SYSTEMS.find((k) => k === code || SYSTEM_LABELS[k].toLowerCase() === code?.toLowerCase())
      const matches = directories.rooms.filter((r) => roomLabel(r.name) === place)
      const floorMatches = directories.floors.filter((f) => f.name === place)
      const room = matches.length === 1 ? matches[0] : undefined
      const floor = room?.floor ?? (floorMatches.length === 1 ? floorMatches[0].id : "")
      if (!floor || !system || !title || matches.length > 1) return { error: line }
      const fields: TaskFields = {
        floor,
        room: room?.id ?? "",
        system,
        title,
        description: "",
        priority: "normal",
        marking: "",
        assignee: "",
        due_date: "",
      }
      const key = [floor, fields.room, title.toLowerCase()].join("|")
      const duplicate = seen.has(key)
      seen.add(key)
      return { fields, duplicate, place: room?.name ?? place }
    })
  const items = rows.flatMap((r) => (r.fields && !r.duplicate ? [r.fields] : []))
  return (
    <details className="panel">
      <summary className="cursor-pointer font-semibold">Добавить задачи списком</summary>
      <p className="my-2">
        По одной задаче в строке. Укажите номер помещения или название этажа, систему и работу через |.
      </p>
      <textarea
        className="field"
        rows={6}
        aria-label="Список новых задач"
        placeholder="21 | Электрика | Проверить розетку"
        value={value}
        disabled={busy}
        onChange={(e) => {
          setValue(e.target.value)
          setMessage("")
        }}
      />
      <small>{TASK_SYSTEMS.map((k) => SYSTEM_LABELS[k]).join(" · ")}</small>
      <ol>
        {rows.map((r, i) => (
          <li className="border-b py-2" key={i}>
            {r.fields ? (
              <>
                {r.duplicate ? "Пропуск повтора · " : ""}
                {r.place} · {SYSTEM_LABELS[r.fields.system]} · {r.fields.title}
              </>
            ) : (
              <>Проверьте строку «{r.error}»</>
            )}
          </li>
        ))}
      </ol>
      <button
        type="button"
        className="btn btn-primary mt-3"
        disabled={busy || !items.length || items.length > 100 || rows.some((r) => !r.fields)}
        onClick={async () => {
          setBusy(true)
          try {
            await createTaskBatch(items)
            setValue("")
            setMessage("Создано задач — " + items.length + ". Отправка в разделе «Синхронизация».")
          } catch {
            setMessage("Список не сохранён. Обновите страницу и проверьте повторы.")
          } finally {
            setBusy(false)
          }
        }}
      >
        Создать задачи · {items.length}
      </button>
      {items.length > 100 && <p>Разделите список на части до 100 строк.</p>}
      <p role="status">{message}</p>
    </details>
  )
}
