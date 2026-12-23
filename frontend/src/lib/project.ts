import { currentUserId } from "./auth"

// Выбор относится к одной вкладке. Правами менеджеров управляет только сервер.
function key() {
  return "clinicpass:project:" + currentUserId()
}
export function activeProject() {
  try {
    return sessionStorage.getItem(key()) || ""
  } catch {
    return ""
  }
}
export function selectProject(id: string) {
  sessionStorage.setItem(key(), id)
}
