import { supabase } from "./supabase"

// Берём только пути из сохранённого на сервере снимка. Не импортируем SQL или JSON из ZIP.
export async function recoverFiles(id: string, file: File, progress: (s: string) => void) {
  const { default: Zip } = await import("jszip")
  const zip = await Zip.loadAsync(file)
  if (!zip.file("snapshot.txt") || (await zip.file("snapshot.txt")!.async("string")) !== id)
    throw Error("Выберите ZIP именно этой копии.")
  const { data, error } = await supabase.rpc("project_backups", { action: "export", source_id: id })
  if (error) throw Error("Не удалось прочитать снимок.")
  let added = 0,
    existing = 0,
    failed = 0
  const types: Record<string, string> = {
    pdf: "application/pdf",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    webp: "image/webp",
  }
  for (const [table, bucket, key] of [
    ["photos", "photos", "file"],
    ["site_photos", "photos", "file"],
    ["documents", "documents", "file"],
    ["floors", "plans", "plan"],
  ]) {
    for (const item of data[table]) {
      const path: string = item[key]
      if (!path) continue
      const type = types[path.split(".").pop()!.toLowerCase()]
      const entry = zip.file(bucket + "/" + path)
      if (!type || !entry || path.split("/").some((x) => !x || x === ".." || x === ".") || path.includes("\\")) {
        failed++
        continue
      }
      progress("Проверка " + path)
      const storage = supabase.storage.from(bucket)
      const check = await storage.exists(path)
      if (check.data) {
        existing++
        continue
      }
      const bytes = await entry.async("blob")
      const { error } = await storage.upload(path, bytes, { contentType: type, upsert: false })
      if (error) failed++
      else added++
    }
  }
  return "Восстановлено файлов — " + added + ". Уже были — " + existing + ". Пропущено или ошибок — " + failed + "."
}
