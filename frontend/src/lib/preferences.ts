// Повреждённые отметки о прочтении не должны мешать открытию объекта.
export function readIds(key: string): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? "[]")
    return Array.isArray(value) ? value.filter((id) => typeof id === "string") : []
  } catch {
    return []
  }
}

export function saveIds(key: string, ids: string[]) {
  try {
    localStorage.setItem(key, JSON.stringify(ids))
    return true
  } catch {
    // При заполненном хранилище оставляем отметки в памяти вкладки.
    return false
  }
}
