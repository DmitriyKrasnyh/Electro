import { Component, StrictMode, type ReactNode } from "react"
import { createRoot } from "react-dom/client"
import Dexie from "dexie"
import { BrowserRouter } from "react-router"
import App from "./App"
import { OLD_DATABASE_NAME } from "./lib/db"
import { startSync } from "./lib/sync"
import "./index.css"
import "./workspace.css"
import "./phone.css"
import "./clinic.css"

// Прокрутку при возврате восстанавливаем сами, см. hooks/useRestoreScroll.ts.
window.history.scrollRestoration = "manual"

// Просим браузер не стирать локальную базу при нехватке места: в ней неотправленные правки.
// По адресу без HTTPS такой возможности нет.
void navigator.storage?.persist?.().catch(() => {})

// Данные и вход от прежнего сервера (PocketBase) после переезда на Supabase не нужны.
void Dexie.delete(OLD_DATABASE_NAME).catch(() => {})
localStorage.removeItem("pocketbase_auth")

window.addEventListener("storage", (e) => {
  if (e.key !== "electro-auth") return
  try {
    if (JSON.parse(e.oldValue ?? "null")?.user?.id !== JSON.parse(e.newValue ?? "null")?.user?.id) location.reload()
  } catch {
    location.reload()
  }
})
class StartupBoundary extends Component<{ children: ReactNode }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <main className="page">
        <h1>Не удалось открыть экран</h1>
        <p>Не очищайте данные сайта. На устройстве могут быть неотправленные фото.</p>
        <button className="btn" onClick={() => location.reload()}>
          Повторить
        </button>
        <a className="btn" href="/">
          На главную
        </a>
      </main>
    )
  }
}

try {
  sessionStorage.removeItem("electro-boot-retry")
} catch {}
startSync()

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <StartupBoundary>
        <App />
      </StartupBoundary>
    </BrowserRouter>
  </StrictMode>,
)
