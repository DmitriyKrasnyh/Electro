import { CreateProject, ProjectAccess, useProjectAccess } from "../components/ProjectAccess"
import { useCurrentUser } from "../lib/auth"
import { selectProject } from "../lib/project"
import { Link, Navigate, useSearchParams } from "react-router"
import { Building2, Map, ChevronRight } from "lucide-react"
import { LoadStatus } from "../components/LoadStatus"
import { PageHeader } from "../components/PageHeader"
import { useLoad } from "../hooks/useLoad"
import { getDirectories, getProjectObject } from "../lib/data"
import { db } from "../lib/db"

function useBuildings() {
  return useLoad(async () => {
    const [objects, floors, rooms] = await Promise.all([
      db.objects.orderBy("created").toArray(),
      db.floors.toArray().then((rows) => rows.sort((a, b) => a.order - b.order)),
      db.rooms.toArray(),
    ])
    return { objects, floors, rooms }
  }, [])
}

export function ObjectsPage() {
  const admin = !!useCurrentUser()?.is_admin
  const access = useProjectAccess(admin)
  const { data: active } = useLoad(getProjectObject, [])
  const { data, error, reload } = useBuildings()
  return (
    <>
      <PageHeader title="Объекты" backTo="/" />
      <main className="page buildings">
        {admin && <CreateProject access={access} />}
        {!data ? (
          <LoadStatus error={error} onRetry={reload} />
        ) : data.objects.length ? (
          data.objects.map((o) => {
            const floors = data.floors.filter((f) => f.object === o.id)
            const count = data.rooms.filter((r) => floors.some((f) => r.floor === f.id)).length
            return (
              <article key={o.id} className="cp-card">
                <div className="cp-object">
                  <Building2 />
                  <div>
                    <h2>{o.name}</h2>
                    {o.address && <p>{o.address}</p>}
                    {active?.id === o.id && <strong>Текущий объект</strong>}
                    <span>
                      Этажей · {floors.length}　Помещений · {count}
                    </span>
                  </div>
                </div>
                <div className="project-actions">
                  <Link
                    className="btn btn-primary"
                    onClick={() => selectProject(o.id)}
                    to={floors.length ? "/plans?object=" + o.id : "/directories"}
                  >
                    <Map size={17} /> {floors.length ? "Планы и схемы" : "Добавить этаж"}
                  </Link>
                  <a className="btn" href="/" onClick={() => selectProject(o.id)}>
                    Открыть объект
                  </a>
                </div>
                {admin && <ProjectAccess access={access} project={o} />}
                {floors.map((f) => (
                  <Link
                    onClick={() => selectProject(o.id)}
                    className="cp-row"
                    key={f.id}
                    to={"/floors/" + f.id + "/plan"}
                  >
                    <span>{f.name}</span>
                    <small>{f.plan ? "Открыть план" : "Нет плана"}</small>
                    <ChevronRight size={16} />
                  </Link>
                ))}
              </article>
            )
          })
        ) : (
          <p>Доступных объектов пока нет.</p>
        )}
      </main>
    </>
  )
}

export default function PlansPage() {
  const { data, error, reload } = useLoad(getDirectories, [])
  const [params] = useSearchParams()
  const object = params.get("object")
  const floors = data?.floors.filter((f) => !object || f.object === object) ?? []
  const first = floors.find((f) => f.plan) ?? floors[0]
  if (first) return <Navigate replace to={"/floors/" + first.id + "/plan"} />
  return (
    <>
      <PageHeader title="Планы и схемы" backTo="/objects" />
      <main className="page">
        {data ? (
          <>
            <p>Этажей пока нет.</p>
            <Link className="btn" to="/directories">
              Этажи и помещения
            </Link>
          </>
        ) : (
          <LoadStatus error={error} onRetry={reload} />
        )}
      </main>
    </>
  )
}
