import { useEffect, useState } from "react"
import { AdminNav } from "../components/AdminNav"
import { Plus, Archive, Download, RefreshCw, Info, ChevronDown } from "lucide-react"
import { db } from "../lib/db"
import { supabase } from "../lib/supabase"
import { requestSync } from "../lib/sync"

const reasons = { daily: "Ежедневная", initial: "Начальная", manual: "Ручная", before_restore: "Перед восстановлением" }
interface Backup {
  id: string
  created: string
  reason: keyof typeof reasons
  tasks: number
  photos: number
}

async function archive(id: string, progress: (s: string) => void) {
  const { default: Zip } = await import("jszip")
  const zip = new Zip()
  const { data, error } = await supabase.rpc("project_backups", { action: "export", source_id: id })
  if (error) throw error
  zip.file("snapshot.txt", id)
  zip.file("project.json", JSON.stringify(data))
  const missing: string[] = []
  for (const [table, bucket, key] of [
    ["photos", "photos", "file"],
    ["site_photos", "photos", "file"],
    ["documents", "documents", "file"],
    ["floors", "plans", "plan"],
  ]) {
    for (const item of data[table]) {
      const path = item[key]
      if (!path) continue
      if (path.split("/").some((x: string) => !x || x === ".." || x === ".") || path.includes("\\")) throw Error()
      progress("Загрузка файла " + path)
      const result = await supabase.storage.from(bucket).download(path)
      if (result.error) missing.push(bucket + "/" + path)
      else zip.file(bucket + "/" + path, result.data)
    }
  }
  if (missing.length) zip.file("missing.txt", missing.join("\n"))
  const link = document.createElement("a")
  link.href = URL.createObjectURL(await zip.generateAsync({ type: "blob" }))
  link.download = "electro-" + id + ".zip"
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 60000)
  return missing.length
    ? "Архив неполный. Не скачано файлов — " + missing.length + ". См. missing.txt"
    : "Архив сформирован"
}

export default function Backups() {
  const [items, setItems] = useState<Backup[]>([])
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState("")
  async function run(action: string, id?: string) {
    setBusy(true)
    setMessage("")
    try {
      if (action === "restore") {
        if (await db.outbox.count()) return setMessage("Сначала отправьте локальные изменения.")
        if (
          prompt(
            "Записи из копии заменят текущие с теми же ID. Новые записи сохранятся. Проверьте доступ организаций после восстановления. Введите ВОССТАНОВИТЬ",
          ) !== "ВОССТАНОВИТЬ"
        )
          return
      }
      if (action === "export") return setMessage(await archive(id!, setMessage))
      const { data, error } = await supabase.rpc("project_backups", { action, source_id: id })
      if (error) throw error
      setItems(data)
      if (action === "save") setMessage("Копия создана")
      if (action === "restore") {
        await db.meta.filter((m) => m.key.startsWith("cursor:")).delete()
        await requestSync()
        setMessage("Записи восстановлены. Проверьте синхронизацию.")
      }
    } catch {
      setMessage("Операция не завершена. Обновите список и проверьте соединение.")
    } finally {
      setBusy(false)
    }
  }
  async function files(id: string, file: File) {
    if (!confirm("Загрузить отсутствующие файлы этой копии? Используйте только свой исходный ZIP.")) return
    setBusy(true)
    try {
      const { recoverFiles } = await import("../lib/recoverFiles")
      setMessage(await recoverFiles(id, file, setMessage))
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Не удалось открыть ZIP.")
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    void run("list")
  }, [])
  return (
    <>
      <AdminNav
        active="copies"
        action={
          <button disabled={busy} className="btn btn-primary" onClick={() => run("save")}>
            <Plus size={18} />
            Создать копию
          </button>
        }
      />
      <details className="backup-info">
        <summary>
          <Info size={17} />
          Что входит в копию
          <ChevronDown size={16} />
        </summary>
        <p>
          Хранятся 14 ежедневных снимков и ручные копии. Восстановление обновляет совпадающие записи и возвращает
          удалённые. Перед ним создаётся страховая копия.
        </p>
        <p className="my-2">
          Файлы хранятся отдельно. Скачивайте ZIP, пока оригиналы доступны. В нём нет паролей и учётных записей.
        </p>
      </details>
      {(busy || message) && <p role="status">{message || "Подождите…"}</p>}
      <div className="library-tools">
        <span>Копий · {items.length}</span>
        <button aria-label="Обновить список" disabled={busy} onClick={() => run("list")}>
          <RefreshCw size={16} />
          Обновить
        </button>
      </div>
      <div className="backup-list">
        {items.map((i) => (
          <article key={i.id}>
            <div className="backup-heading">
              <span className="admin-symbol">
                <Archive size={22} />
              </span>
              <div>
                <strong>
                  <time dateTime={i.created}>
                    {new Date(i.created).toLocaleString("ru", {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </time>
                </strong>
                <small>
                  {reasons[i.reason]} · Задач {i.tasks} · Фото {i.photos}
                </small>
              </div>
            </div>
            <div className="backup-actions">
              <button disabled={busy} onClick={() => run("export", i.id)}>
                <Download size={16} />
                Скачать ZIP
              </button>
              <details className="admin-recovery">
                <summary>
                  Восстановление
                  <ChevronDown size={16} />
                </summary>
                <div className="grid gap-2">
                  <button className="btn btn-danger" disabled={busy} onClick={() => run("restore", i.id)}>
                    Вернуть записи
                  </button>
                  <label className="btn">
                    Вернуть файлы из ZIP
                    <input
                      className="sr-only"
                      type="file"
                      accept=".zip"
                      disabled={busy}
                      onChange={(e) => {
                        const file = e.target.files?.[0]
                        e.target.value = ""
                        if (file) void files(i.id, file)
                      }}
                    />
                  </label>
                </div>
              </details>
            </div>
          </article>
        ))}
      </div>
    </>
  )
}
