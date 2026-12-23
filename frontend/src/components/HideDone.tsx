import { useState } from "react"
import { currentUserId } from "../lib/auth"
import { readIds, saveIds } from "../lib/preferences"

export function useHideDone() {
  const key = "hide-done:" + currentUserId()
  const [hidden, setHidden] = useState(() => readIds(key).includes("done"))
  return [
    hidden,
    (next: boolean) => {
      setHidden(next)
      saveIds(key, next ? ["done"] : [])
    },
  ] as const
}
export function HideDone({ hidden, change }: { hidden: boolean; change: (next: boolean) => void }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-2">
      <input className="size-5" type="checkbox" checked={hidden} onChange={(e) => change(e.target.checked)} />
      Скрыть выполненные
    </label>
  )
}
