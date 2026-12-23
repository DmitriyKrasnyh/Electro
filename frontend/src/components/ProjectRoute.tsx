import { useEffect, useState } from "react"
import { Outlet, useLocation } from "react-router"
import { db } from "../lib/db"
import { selectProject } from "../lib/project"
import { Workspace } from "./Workspace"

// Прямая ссылка или QR-код могут вести на другой объект. Сначала выбираем
// справочники этого объекта, затем открываем карточку и формы редактирования.
async function resolveProject(kind: string, id: string) {
  switch (kind) {
    case "plans":
      return (await db.objects.get(id))?.id
    case "documents":
      return (await db.documents.get(id))?.object
    case "panels":
      return (await db.panels.get(id))?.object
    case "tasks":
    case "rooms": {
      const row = kind === "tasks" ? await db.tasks.get(id) : await db.rooms.get(id)
      return row ? (await db.floors.get(row.floor))?.object : undefined
    }
    case "floors":
      return (await db.floors.get(id))?.object
  }
}

export function ProjectRoute() {
  const { pathname, search } = useLocation()
  const [, kind, slug] = pathname.split("/")
  const query = new URLSearchParams(search)
  const id = kind === "plans" ? query.get("object") : slug
  const direct =
    id && id !== "new" && id !== "prices" && ["plans", "documents", "panels", "tasks", "rooms", "floors"].includes(kind)
  const target = direct ? kind + "/" + id : ""
  const [resolved, setResolved] = useState("")
  const [failed, setFailed] = useState("")
  useEffect(() => {
    let current = true
    if (!target || !id) {
      setResolved("")
      setFailed("")
      return
    }
    resolveProject(kind, id)
      .then((project) => {
        if (!current) return
        if (project) selectProject(project)
        setResolved(target)
      })
      .catch(() => {
        if (current) setFailed(target)
      })
    return () => {
      current = false
    }
  }, [target, kind, id])
  if (target && failed === target)
    return (
      <p role="alert">
        Не удалось открыть объект. <a href="/objects">К объектам</a>
      </p>
    )
  if (target && resolved !== target) return <p role="status">Открываем объект…</p>
  return (
    <Workspace>
      <Outlet />
    </Workspace>
  )
}
