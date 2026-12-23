import { useEffect, useState, useRef } from "react"
import { supabase } from "./supabase"

export async function records<T>(table: string, key = "id"): Promise<T[]> {
  const result: T[] = []
  for (;;) {
    const { data, error } = await supabase
      .from(table)
      .select("*")
      .order(key)
      .range(result.length, result.length + 499)
    if (error) throw error
    result.push(...(data as T[]))
    if (data.length < 500) return result
  }
}

type Request = PromiseLike<{ error: { message: string } | null }>
export function useOperations<T>(load: () => Promise<T>, enabled = true) {
  const [data, setData] = useState<T>()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState("")
  const running = useRef(false)
  async function run(req?: () => Request) {
    if (running.current || !enabled) return false
    running.current = true
    setBusy(true)
    setMessage("")
    let saved = false
    try {
      if (req) {
        const { error } = await req()
        if (error) throw error
        saved = true
      }
      setData(await load())
      if (req) setMessage("Сохранено")
      return true
    } catch (e) {
      const hint = String((e as Error).message)
      setMessage(
        saved
          ? "Сохранено. Обновите список."
          : hint.includes("unit_mismatch")
            ? "Единица товара отличается от складской. Обновите список и проверьте количество."
            : hint.includes("insufficient_stock")
              ? "Недостаточно материала на складе."
              : hitDuplicate(hint)
                ? "Запись уже существует. Обновите список."
                : "Не удалось выполнить операцию. Проверьте сеть и права, затем обновите данные.",
      )
      return saved
    } finally {
      setBusy(false)
      running.current = false
    }
  }
  useEffect(() => {
    void run()
  }, [enabled])
  return { data, busy, message, run }
}
function hitDuplicate(value: string) {
  return value.includes("duplicate key")
}
export function today() {
  return new Date().toLocaleDateString("sv-SE")
}
export function fields(form: HTMLFormElement) {
  return Object.fromEntries(new FormData(form)) as Record<string, string>
}
