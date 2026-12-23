import { useEffect, useState, type FormEvent } from "react"
import { supabase } from "../lib/supabase"
import { db } from "../lib/db"
import { requestSync } from "../lib/sync"
import { selectProject } from "../lib/project"
import type { ProjectObject } from "../types"

type Manager = { id: string; name: string; username: string; org: string; projects: string[]; suspended: boolean }
export function useProjectAccess(admin: boolean) {
  const [managers, setManagers] = useState<Manager[]>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  async function run(action: string, payload: Record<string, unknown> = {}) {
    if (!admin || busy) return false
    setBusy(true)
    setError("")
    try {
      const { data, error } = await supabase.rpc("project_admin", { action, payload })
      if (error || !Array.isArray(data?.managers)) {
        setError(
          error?.code === "23505"
            ? "Объект с таким названием уже есть."
            : "Не удалось обновить объекты. Проверьте подключение и права.",
        )
        return false
      }
      setManagers(data.managers)
      if (action === "create") {
        const created: ProjectObject = data.created
        await db.objects.put(created)
        void requestSync()
        selectProject(created.id)
        window.location.assign("/directories")
      }
      return true
    } catch {
      setError("Проверьте соединение и обновите список объектов.")
      return false
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    if (admin) void run("list")
  }, [admin])
  return { managers, busy, error, run }
}
type Access = ReturnType<typeof useProjectAccess>
export function CreateProject({ access }: { access: Access }) {
  const [open, show] = useState(false)
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const name = String(form.get("name")).trim()
    if (name) await access.run("create", { name, address: String(form.get("address")).trim() })
  }
  return (
    <div className="project-create">
      <button className="btn btn-primary" aria-expanded={open} onClick={() => show(!open)}>
        {open ? "Отмена" : "+ Новый объект"}
      </button>
      {open && (
        <form className="panel mt-3 grid gap-3" onSubmit={submit}>
          <label>
            Название объекта
            <input
              required
              pattern=".*\S.*"
              maxLength={150}
              className="field"
              name="name"
              placeholder="Например, Медицинский центр"
            />
          </label>
          <label>
            Адрес
            <input maxLength={250} className="field" name="address" placeholder="Город, улица, дом" />
          </label>
          <p>Менеджеры не увидят объект, пока вы не дадите им доступ. После создания можно добавить этажи.</p>
          <button disabled={access.busy} className="btn btn-primary">
            Создать объект
          </button>
        </form>
      )}
      {access.error && (
        <p role="alert">
          {access.error}{" "}
          <button className="underline" onClick={() => access.run("list")}>
            Обновить
          </button>
        </p>
      )}
    </div>
  )
}
export function ProjectAccess({ access, project }: { access: Access; project: ProjectObject }) {
  const { managers, busy } = access
  const [query, search] = useState("")
  const [failed, warn] = useState(false)
  return (
    <details className="project-access">
      <summary>Доступ менеджеров · {managers?.filter((m) => m.projects.includes(project.id)).length ?? "…"}</summary>
      <p>Выберите сотрудников для этого объекта. Доступ к файлам задаётся отдельно в «Публикациях».</p>
      {managers && managers.length > 5 && (
        <input
          type="search"
          className="field"
          placeholder="Имя или организация"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
      )}
      {managers?.length === 0 && <p>Сначала добавьте сотрудника организации в администрировании.</p>}
      {managers
        ?.filter((m) => (m.name + " " + m.org + " " + m.username).toLowerCase().includes(query.toLowerCase()))
        .map((m) => (
          <label key={m.id}>
            <input
              type="checkbox"
              className="size-5 shrink-0"
              disabled={busy}
              checked={m.projects.includes(project.id)}
              onChange={async (e) => {
                warn(!(await access.run("set", { manager: m.id, project: project.id, enabled: e.target.checked })))
              }}
            />
            <span>
              {m.name} · {m.username}
              <small>
                {m.org}
                {m.suspended ? " · Вход приостановлен" : ""}
              </small>
            </span>
          </label>
        ))}
      {failed && <p role="alert">Изменение не подтверждено. Обновите список.</p>}
    </details>
  )
}
