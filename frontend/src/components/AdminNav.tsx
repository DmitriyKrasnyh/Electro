import type { ReactNode } from "react"
import { Link } from "react-router"
import { Users, Building2, Images, Archive, ArrowLeft, Eye } from "lucide-react"
import "./admin.css"

const sections = [
  ["people", "Люди", "/admin", Users],
  ["orgs", "Организации", "/admin?tab=orgs", Building2],
  ["media", "Публикации", "/publications", Images],
  ["copies", "Копии", "/admin?tab=copies", Archive],
] as const

export function AdminNav({ active, action }: { active: string; action?: ReactNode }) {
  return (
    <>
      <div className="admin-head">
        <Link to="/">
          <ArrowLeft size={18} />
          Главная
        </Link>
        <Link to="/preview" state={{ fromAdmin: true }}>
          <Eye size={18} />
          Предпросмотр
        </Link>
      </div>
      <div className="library-title">
        <h1>{sections.find(([key]) => key === active)?.[1]}</h1>
        {action}
      </div>
      <nav className="admin-nav" aria-label="Управление объектом">
        {sections.map(([key, title, to, Icon]) => (
          <Link key={key} to={to} aria-current={active === key ? "page" : undefined}>
            <Icon size={20} />
            {title}
          </Link>
        ))}
      </nav>
    </>
  )
}
