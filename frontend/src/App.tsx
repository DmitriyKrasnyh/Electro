import { ProjectRoute } from "./components/ProjectRoute"
import { databaseOwner } from "./lib/db"
import { More, AllTasks } from "./components/Workspace"
import Alerts from "./pages/Alerts"
import WarehousePage from "./pages/Warehouse"
import CalendarPage from "./pages/Calendar"
import Labels from "./pages/Labels"
import Admin from "./pages/Admin"
import Reports from "./pages/Reports"
import Layers from "./pages/Layers"
import Publications from "./pages/Publications"
import Portal from "./pages/Portal"
import { useEffect } from "react"
import { Navigate, Route, Routes, useLocation, useNavigationType } from "react-router"
import { FirstSyncGate } from "./components/FirstSyncGate"
import { isLoggedIn, useCurrentUser, viewerOrganization } from "./lib/auth"
import CablesPage from "./pages/CablesPage"
import DirectoriesPage from "./pages/DirectoriesPage"
import DocumentPage from "./pages/DocumentPage"
import DocumentsPage from "./pages/DocumentsPage"
import GroundingPage from "./pages/GroundingPage"
import HiddenWorksPage from "./pages/HiddenWorksPage"
import HomePage from "./pages/HomePage"
import LoginPage from "./pages/LoginPage"
import PanelPage from "./pages/PanelPage"
import PanelPrintPage from "./pages/PanelPrintPage"
import PanelsPage from "./pages/PanelsPage"
import PasswordPage from "./pages/PasswordPage"
import PricesPage from "./pages/PricesPage"
import SnapshotPage from "./pages/SnapshotPage"
import PlanPage from "./pages/PlanPage"
import PlansPage, { ObjectsPage } from "./pages/PlansPage"
import RoomPage from "./pages/RoomPage"
import SyncPage from "./pages/SyncPage"
import TaskCreatePage from "./pages/TaskCreatePage"
import TaskDetailPage from "./pages/TaskDetailPage"
import TaskEditPage from "./pages/TaskEditPage"
import TaskListPage from "./pages/TaskListPage"

// Не пускает на экраны без входа и ждёт первой загрузки данных на новом устройстве.
function RequireAuth() {
  const user = useCurrentUser() // перерисовка при входе и выходе
  const changed = !!user && isLoggedIn() && !viewerOrganization() && user.id !== databaseOwner
  useEffect(() => {
    if (changed) window.location.reload()
  }, [changed])
  if (changed) return null
  if (!isLoggedIn()) return <Navigate to="/login" state={{ next: location.pathname + location.search }} replace />
  const organization = viewerOrganization()
  if (organization && location.pathname.startsWith("/rooms/"))
    return <Navigate replace to={"/?room=" + encodeURIComponent(location.pathname.slice(7))} />
  if (organization) return <Portal organization={organization} />
  return (
    <FirstSyncGate>
      <ProjectRoute />
    </FirstSyncGate>
  )
}

// Новый экран открываем сверху. Смена фильтров и кнопка «Назад» прокрутку не трогают.
function ScrollToTop() {
  const { pathname } = useLocation()
  const navigationType = useNavigationType()

  useEffect(() => {
    if (navigationType !== "POP") window.scrollTo(0, 0)
  }, [pathname, navigationType])

  return null
}

export default function App() {
  return (
    <>
      <ScrollToTop />
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route element={<RequireAuth />}>
          <Route path="/more" element={<More />} />
          <Route path="/tasks" element={<AllTasks />} />
          <Route path="/alerts" element={<Alerts />} />
          <Route path="/warehouse" element={<WarehousePage key="warehouse" />} />
          <Route path="/purchases" element={<WarehousePage key="purchases" purchasing />} />
          <Route path="/calendar" element={<CalendarPage />} />
          <Route path="/labels" element={<Labels />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="/reports" element={<Reports />} />
          <Route path="/floors/:id/layers" element={<Layers />} />
          <Route path="/publications" element={<Publications />} />
          <Route path="/preview" element={<Portal organization="Предпросмотр" preview />} />
          <Route path="/" element={<HomePage />} />
          <Route path="/systems/:system" element={<TaskListPage />} />
          <Route path="/tasks/new" element={<TaskCreatePage />} />
          <Route path="/tasks/:id" element={<TaskDetailPage />} />
          <Route path="/tasks/:id/edit" element={<TaskEditPage />} />
          <Route path="/directories" element={<DirectoriesPage />} />
          <Route path="/objects" element={<ObjectsPage />} />
          <Route path="/plans" element={<PlansPage />} />
          <Route path="/floors/:id/plan" element={<PlanPage />} />
          <Route path="/sync" element={<SyncPage />} />
          <Route path="/password" element={<PasswordPage />} />
          <Route path="/cables" element={<CablesPage />} />
          <Route path="/documents" element={<DocumentsPage />} />
          <Route path="/documents/:id" element={<DocumentPage />} />
          <Route path="/grounding" element={<GroundingPage />} />
          <Route path="/hidden-works" element={<HiddenWorksPage />} />
          <Route path="/rooms/:id" element={<RoomPage />} />
          <Route path="/panels" element={<PanelsPage />} />
          <Route path="/panels/:id" element={<PanelPage />} />
          <Route path="/panels/:id/print" element={<PanelPrintPage />} />
          <Route path="/panels/prices" element={<PricesPage />} />
          <Route path="/panels/:id/snapshots/:snapshotId" element={<SnapshotPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  )
}
