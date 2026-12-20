import { Link } from "react-router"
import { PageHeader } from "../components/PageHeader"
import { useAlerts } from "../lib/alerts"
export default function Alerts() {
  const { list, mark, unread } = useAlerts()
  return (
    <>
      <PageHeader title="Уведомления" backTo="/" />
      <main className="page">
        <button className="btn" disabled={!unread} onClick={() => mark(list.map((n) => n.id))}>
          Прочитать все · {unread}
        </button>
        {!list.length && <p>Нет уведомлений</p>}
        {list.map((n) => (
          <Link
            key={n.id}
            to={n.link}
            onClick={() => mark([n.id])}
            className={"panel block " + (!n.read ? "font-bold" : "opacity-75")}
          >
            <small>
              {!n.read && "● Новое · "}
              {new Date(n.time).toLocaleString("ru")}
            </small>
            <div>{n.title}</div>
          </Link>
        ))}
      </main>
    </>
  )
}
