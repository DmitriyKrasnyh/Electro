import { BatchTasks } from "../components/BatchTasks"
import { useNavigate, useSearchParams } from "react-router"
import { LoadStatus } from "../components/LoadStatus"
import { PageHeader } from "../components/PageHeader"
import { TaskForm, emptyFormValues } from "../components/TaskForm"
import { useLoad } from "../hooks/useLoad"
import { createTask, getDirectories, getTasks, type TaskFields } from "../lib/data"
import type { TaskStep } from "../types"
import { nameById } from "../lib/format"
import { isTaskSystem, type TaskSystem } from "../types"

// Последние система, этаж, помещение и исполнитель: обычно задачи заводят подряд в одном месте.
const LAST_KEY = "electro:last-task-place"

function readLast(): Partial<Record<"system" | "floor" | "room" | "assignee", string>> {
  try {
    return JSON.parse(localStorage.getItem(LAST_KEY) ?? "{}")
  } catch {
    return {}
  }
}

export default function TaskCreatePage() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const { data, error, reload } = useLoad(async () => {
    const [directories, tasks] = await Promise.all([getDirectories(), getTasks()])
    return { directories, tasks }
  }, [])
  const directories = data?.directories

  // «Создать следующую задачу» из карточки: новая задача будет ждать ту.
  const after = data?.tasks.find((task) => task.id === params.get("after"))
  const room = params.get("room") ?? ""

  // Система и этаж могут прийти из адреса, если задачу создают из списка системы или с плана.
  const systemParam = params.get("system") ?? ""
  const system = isTaskSystem(systemParam) ? systemParam : ""
  const floor = params.get("floor") ?? directories?.rooms.find((item) => item.id === room)?.floor ?? ""

  // Точка, которую поставили на плане. Проверяем значения: адрес можно открыть и вручную.
  const x = Number(params.get("x"))
  const y = Number(params.get("y"))
  const planPoint = x > 0 && x <= 100 && y > 0 && y <= 100 ? { x, y } : undefined

  async function handleSubmit(fields: TaskFields, extra: { steps: TaskStep[]; rooms: string[] }) {
    try {
      localStorage.setItem(
        LAST_KEY,
        JSON.stringify({ system: fields.system, floor: fields.floor, room: fields.room, assignee: fields.assignee }),
      )
    } catch {
      // Без этого форма просто не запомнит место
    }
    // Несколько помещений: по задаче на каждое, затем список системы на этом этаже.
    if (extra.rooms.length > 0) {
      for (const roomId of extra.rooms) {
        await createTask({ ...fields, room: roomId }, undefined, after?.id ?? "", extra.steps)
      }
      navigate(`/systems/${fields.system}?floor=${fields.floor}`, { replace: true })
      return
    }
    // Точка относится к этажу, на плане которого её поставили.
    const task = await createTask(fields, fields.floor === floor ? planPoint : undefined, after?.id ?? "", extra.steps)
    // replace: кнопка «Назад» из новой задачи не должна снова открывать форму.
    navigate(`/tasks/${task.id}`, { replace: true })
  }

  // Что пришло в адресе, важнее запомненного. Без адреса подставляем прошлое место.
  const hasPlace = Boolean(system || floor || room || after || planPoint)
  const last = hasPlace ? {} : readLast()
  const lastFloorOk = Boolean(last.floor && directories?.floors.some((item) => item.id === last.floor))
  const lastRoomOk =
    lastFloorOk && Boolean(directories?.rooms.some((item) => item.id === last.room && item.floor === last.floor))

  const backTo = after
    ? `/tasks/${after.id}`
    : planPoint
      ? `/floors/${floor}/plan`
      : system
        ? `/systems/${system}`
        : "/"

  return (
    <>
      <PageHeader title="Новая задача" backTo={backTo} />
      <main className="page">
        {!directories ? (
          <LoadStatus error={error} onRetry={reload} />
        ) : (
          <>
            {after && <p className="panel font-semibold break-words">Следующая задача после: {after.title}</p>}
            {planPoint && <p className="panel font-semibold">Точка на плане: {nameById(directories.floors, floor)}</p>}
            {!hasPlace && <BatchTasks directories={directories} tasks={data.tasks} />}
            <TaskForm
              initial={
                hasPlace
                  ? { ...emptyFormValues(system, floor), room }
                  : {
                      ...emptyFormValues(
                        isTaskSystem(last.system ?? "") ? (last.system as TaskSystem) : "",
                        lastFloorOk ? last.floor! : "",
                      ),
                      room: lastRoomOk ? last.room! : "",
                      assignee: directories.users.some((user) => user.id === last.assignee) ? last.assignee! : "",
                    }
              }
              quickCreate
              directories={directories}
              submitLabel="Создать задачу"
              detailsOpen={false}
              onSubmit={handleSubmit}
            />
          </>
        )}
      </main>
    </>
  )
}
