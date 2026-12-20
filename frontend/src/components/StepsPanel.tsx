import { markStep, readSteps, type TaskChanges } from "../lib/data"
import { formatDateTime, nameById } from "../lib/format"
import type { Task, TaskStep, User } from "../types"
import { AddItemForm } from "./AddItemForm"
import { CheckIcon, CloseIcon } from "./icons"

interface StepsPanelProps {
  task: Task
  users: User[]
  disabled: boolean
  onSave: (changes: TaskChanges) => Promise<boolean>
}

// Этапы работы внутри задачи, которые монтажник вписывает сам.
// Выполняются строго по порядку: следующий этап открывается, когда отмечен предыдущий.
// Пример: проложить кабель → закрепить → промаркировать → подключить.
export function StepsPanel({ task, users, disabled, onSave }: StepsPanelProps) {
  const parsed = readSteps(task.steps)
  if (!parsed) return <p role="status">Не удалось прочитать этапы. Исходные данные сохранены.</p>
  const steps: TaskStep[] = parsed
  const doneCount = steps.filter((step) => step.done).length
  const current = steps.findIndex((step) => !step.done) // -1: все выполнены
  const lastDone = current === -1 ? steps.length - 1 : current - 1

  function complete(index: number) {
    const next = markStep(steps, index, true)
    // Первый выполненный этап значит, что работа началась.
    const changes: TaskChanges = { steps: next }
    if (task.status === "not_started") changes.status = "in_progress"
    void onSave(changes)
  }

  function undo(index: number) {
    if (!window.confirm(`Снять отметку с этапа «${steps[index].text}»?`)) return
    void onSave({ steps: markStep(steps, index, false) })
  }

  function remove(index: number) {
    const rest = steps.filter((_, i) => i !== index)
    void onSave({ steps: rest.length > 0 ? rest : null })
  }

  return (
    <section className="panel">
      <h2 className="panel-title">
        Этапы работы{steps.length > 0 && `: ${doneCount} из ${steps.length}`}
      </h2>

      {steps.length === 0 && (
        <p className="mb-3 text-base text-gray-700">
          Впишите этапы по порядку. Следующий этап можно отметить только после предыдущего.
        </p>
      )}

      <ol className="space-y-2">
        {steps.map((step, index) => {
          const isCurrent = index === current
          const waiting = current !== -1 && index > current
          return (
            <li
              key={`${index}-${step.text}`}
              className={`flex gap-2 border-2 p-2 ${
                isCurrent ? "border-gray-950 bg-white" : waiting ? "border-gray-300 bg-gray-50" : "border-green-700 bg-white"
              }`}
            >
              <span
                className={`flex h-10 w-10 shrink-0 items-center justify-center border-2 font-bold tabular-nums ${
                  step.done ? "border-green-700 bg-green-700 text-white" : isCurrent ? "border-gray-950" : "border-gray-400 text-gray-600"
                }`}
              >
                {step.done ? <CheckIcon /> : index + 1}
              </span>

              <div className="min-w-0 flex-1 space-y-2">
                <p className={`leading-snug break-words ${waiting ? "text-gray-600" : "font-semibold"}`}>{step.text}</p>
                {step.done && (
                  <p className="text-base leading-snug text-gray-700">
                    {[nameById(users, step.done_by ?? ""), step.done_at ? formatDateTime(step.done_at) : ""]
                      .filter(Boolean)
                      .join(", ")}
                  </p>
                )}
                {waiting && <p className="text-base leading-snug text-gray-600">Ждёт этап {current + 1}</p>}
                {isCurrent && (
                  <button type="button" className="btn btn-primary w-full" disabled={disabled} onClick={() => complete(index)}>
                    Выполнено
                  </button>
                )}
                {index === lastDone && (
                  <button type="button" className="btn w-full border-gray-400" disabled={disabled} onClick={() => undo(index)}>
                    Снять отметку
                  </button>
                )}
              </div>

              {/* Выполненный этап удалить нельзя: иначе пропадёт отметка, кто и когда его сделал. */}
              {!step.done && (
                <button
                  type="button"
                  aria-label={`Удалить этап: ${step.text}`}
                  disabled={disabled}
                  onClick={() => remove(index)}
                  className="btn w-12 shrink-0 self-start border-gray-400 px-0"
                >
                  <CloseIcon />
                </button>
              )}
            </li>
          )
        })}
      </ol>

      {steps.length > 0 && current === -1 && (
        <p className="mt-3 font-semibold text-green-800">
          Все этапы выполнены.{task.status !== "checked" && task.status !== "done" && " Не забудьте сменить статус задачи."}
        </p>
      )}

      <div className="mt-3">
        <AddItemForm
          placeholder={`Этап ${steps.length + 1}`}
          label="Новый этап"
          disabled={disabled}
          onAdd={(text) => onSave({ steps: [...steps, { text, done: false }] })}
        />
      </div>
    </section>
  )
}
