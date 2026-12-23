import { projectRows, getTasks } from "./data"
import { readIds, saveIds } from "./preferences"
import { createContext, useContext, useState, useEffect } from "react"
import { db } from "./db"
import { useLoad } from "../hooks/useLoad"
import { useCurrentUser } from "./auth"
import { isOverdue } from "./format"
import { supabase } from "./supabase"
import { STATUS_LABELS } from "../types"
type Notice = { id: string; title: string; link: string; time: string }
export const AlertContext = createContext<ReturnType<typeof useAlertFeed> | null>(null)
export function useAlerts() {
  const state = useContext(AlertContext)
  if (!state) throw Error("Нет центра уведомлений")
  return state
}
export function useAlertFeed() {
  const user = useCurrentUser()
  const [tick, setTick] = useState(0)
  const [extra, setExtra] = useState<Notice[]>([])
  const key = "read-alerts:" + user?.id
  const [read, setRead] = useState<string[]>([])
  useEffect(() => {
    const reload = () => setRead(readIds(key))
    reload()
    const timer = setInterval(() => setTick((t) => t + 1), 60000)
    window.addEventListener("read-alerts", reload)
    return () => {
      clearInterval(timer)
      window.removeEventListener("read-alerts", reload)
    }
  }, [key])
  useEffect(() => {
    if (!user?.is_admin || document.hidden) return
    let active = true
    Promise.all([
      supabase.rpc("project_backups"),
      supabase.from("requisitions").select("id,created").eq("state", "open"),
    ]).then(([snap, req]) => {
      if (!active) return
      const items: Notice[] = (req.data ?? []).map((r) => ({
        id: r.id,
        title: "Новая заявка на материалы",
        link: "/warehouse",
        time: r.created,
      }))
      if (snap.data && !snap.data.some((s: { created: string }) => Date.now() - Date.parse(s.created) < 36 * 3600000))
        items.push({
          id: "backup" + snap.data[0]?.id,
          title: "Более 36 часов нет свежей копии",
          link: "/admin",
          time: new Date().toISOString(),
        })
      setExtra(items)
    })
    return () => {
      active = false
    }
  }, [user?.is_admin, tick])
  const { data } = useLoad(async () => {
    const items: Notice[] = []
    const soon = new Date()
    soon.setDate(soon.getDate() + 2)
    for (const t of await getTasks()) {
      const link = "/tasks/" + t.id
      const add = (reason: string) =>
        items.push({ id: t.id + t.updated + reason, title: reason + " · " + t.title, link, time: t.updated })
      if (t.status === "done") {
        if (user?.is_admin || t.assignee === user?.id) add(STATUS_LABELS.done)
        continue
      }
      if (t.assignee === user?.id) add("Назначено вам")
      if (t.blocked) add("Работа приостановлена")
      if (isOverdue(t)) add("Срок прошёл")
      else if (t.due_date && t.due_date <= soon.toLocaleDateString("sv-SE")) add("До " + t.due_date)
    }
    for (const d of await projectRows(db.documents.toArray()))
      items.push({ id: d.id + d.updated, title: "Документ · " + d.title, link: "/documents/" + d.id, time: d.updated })
    for (const row of await db.outbox.toArray())
      if (row.failed || Date.now() - Date.parse(row.createdAt) > 60000)
        items.push({
          id: "sync" + row.id + row.createdAt + row.failed,
          title: "Не отправлено · " + row.label,
          link: "/sync",
          time: row.createdAt,
        })
    return items
  }, [user?.id, user?.is_admin, tick])
  const list = [...(data ?? []), ...extra]
    .sort((a, b) => Date.parse(b.time) - Date.parse(a.time))
    .map((n) => ({ ...n, read: read.includes(n.id) }))
  function mark(ids: string[]) {
    const next = [...new Set([...read, ...ids])].slice(-3000)
    setRead(next)
    if (saveIds(key, next)) window.dispatchEvent(new Event("read-alerts"))
  }
  return { list, mark, unread: list.filter((n) => !n.read).length }
}
