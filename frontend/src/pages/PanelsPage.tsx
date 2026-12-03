import { useState, type FormEvent } from "react"
import { Link, useNavigate } from "react-router"
import { LoadStatus } from "../components/LoadStatus"
import { PageHeader } from "../components/PageHeader"
import { useLoad } from "../hooks/useLoad"
import { useRestoreScroll } from "../hooks/useRestoreScroll"
import { errorMessage, nameById } from "../lib/format"
import { num, suggestEnclosure } from "../lib/panelCalc"
import { createPanel, getPanels } from "../lib/panels"

// Список щитов объекта и создание нового.
export default function PanelsPage() {
  const { data, error, reload } = useLoad(getPanels, [])
  useRestoreScroll(Boolean(data))

  return (
    <>
      <PageHeader title="Щиты" subtitle={data?.object?.name} backTo="/" />
      <main className="page">
        {!data ? (
          <LoadStatus error={error} onRetry={reload} />
        ) : !data.object ? (
          <p className="panel">Объект ещё не создан.</p>
        ) : (
          <>
            <section className="space-y-3">
              {data.panels.length === 0 && <p className="text-gray-700">Щитов пока нет. Создайте первый ниже.</p>}
              {data.panels.map((panel) => {
                const devices = data.devices.filter((device) => device.panel === panel.id)
                const assembled = devices.filter((device) => device.kind !== "blank" && device.assembled_at).length
                const total = devices.filter((device) => device.kind !== "blank").length
                const place = [nameById(data.directories.floors, panel.floor), nameById(data.directories.rooms, panel.room)]
                  .filter(Boolean)
                  .join(" · ")
                return (
                  <Link key={panel.id} to={`/panels/${panel.id}`} className="block border-2 border-gray-300 bg-white p-3 active:bg-gray-100">
                    <span className="block text-xl leading-snug font-bold break-words">{panel.name}</span>
                    <span className="block text-base text-gray-800">
                      {[place, num(panel.phases) === 3 ? "3 фазы" : "1 фаза", `${total} аппаратов`, `${suggestEnclosure(devices).modules} мод.`]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                    {total > 0 && (
                      <span className={`block text-base font-semibold ${assembled === total ? "text-green-800" : "text-gray-700"}`}>
                        Собрано: {assembled} из {total}
                      </span>
                    )}
                  </Link>
                )
              })}
            </section>
            <NewPanelForm objectId={data.object.id} directories={data.directories} />
            <Link to="/panels/prices" className="btn w-full">
              Цены для спецификации
            </Link>
          </>
        )}
      </main>
    </>
  )
}

function NewPanelForm({ objectId, directories }: { objectId: string; directories: Awaited<ReturnType<typeof getPanels>>["directories"] }) {
  const navigate = useNavigate()
  const [name, setName] = useState("")
  const [floor, setFloor] = useState("")
  const [room, setRoom] = useState("")
  const [phases, setPhases] = useState(3)
  const [error, setError] = useState("")
  const [saving, setSaving] = useState(false)

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (!name.trim()) {
      setError("Введите название щита, например ЩР-1.1.")
      return
    }
    setSaving(true)
    setError("")
    try {
      const panel = await createPanel(objectId, {
        name: name.trim(),
        floor,
        room,
        phases,
        rail_rows: 2,
        rail_modules: 12,
        demand_factor: 0.8,
        comment: "",
      })
      navigate(`/panels/${panel.id}`)
    } catch (saveError) {
      setError(errorMessage(saveError))
      setSaving(false)
    }
  }

  const floorRooms = directories.rooms.filter((item) => item.floor === floor)

  return (
    <form onSubmit={handleSubmit} noValidate className="panel space-y-4">
      <h2 className="panel-title">Новый щит</h2>
      <label className="block">
        <span className="label">Название</span>
        <input className="field" placeholder="Например, ЩР-1.1" value={name} onChange={(event) => setName(event.target.value)} />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="label">Этаж</span>
          <select
            className="field"
            value={floor}
            onChange={(event) => {
              setFloor(event.target.value)
              setRoom("")
            }}
          >
            <option value="">Не указан</option>
            {directories.floors.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="label">Помещение</span>
          <select className="field" value={room} disabled={!floor} onChange={(event) => setRoom(event.target.value)}>
            <option value="">{floor ? "Не указано" : "Сначала выберите этаж"}</option>
            {floorRooms.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div>
        <p className="label">Ввод</p>
        <div className="grid grid-cols-2 gap-2">
          {[1, 3].map((value) => (
            <button
              key={value}
              type="button"
              aria-pressed={phases === value}
              className={`btn px-2 ${phases === value ? "btn-primary" : "border-gray-400 font-medium"}`}
              onClick={() => setPhases(value)}
            >
              {value === 3 ? "3 фазы, 400 В" : "1 фаза, 230 В"}
            </button>
          ))}
        </div>
      </div>
      {error && (
        <p role="alert" className="font-semibold text-red-800">
          {error}
        </p>
      )}
      <button type="submit" className="btn btn-primary w-full" disabled={saving}>
        Создать щит
      </button>
    </form>
  )
}
