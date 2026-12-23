import { activeProject } from "../lib/project"
import { useEffect, useRef } from "react"
import { useSearchParams } from "react-router"

// Фильтры экрана живут в адресе страницы (так их сохраняет кнопка «Назад»), а ещё
// запоминаются на устройстве: при следующем открытии раздела с главной они вернутся.
// Если в адресе уже есть хоть один фильтр (пришли по ссылке), сохранённые не подставляем.
// skipWhen: другие параметры, при которых сохранённое тоже не подставляем (например, поиск по ссылке).
export function useRememberedFilters(key: string, names: string[], skipWhen: string[] = []) {
  const [params, setParams] = useSearchParams()
  const storageKey = `electro:filters:${activeProject()}:${key}`
  const restored = useRef(false)

  useEffect(() => {
    if (restored.current) return
    restored.current = true
    if ([...names, ...skipWhen].some((name) => params.has(name))) return
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) ?? "{}") as Record<string, string>
      const entries = Object.entries(saved).filter(
        ([name, value]) => names.includes(name) && typeof value === "string" && value,
      )
      if (entries.length === 0) return
      setParams(
        (current) => {
          const next = new URLSearchParams(current)
          for (const [name, value] of entries) next.set(name, value)
          return next
        },
        { replace: true },
      )
    } catch {
      // Испорченная запись: просто начинаем без фильтров
    }
  }, [])

  useEffect(() => {
    if (!restored.current) return
    const values = Object.fromEntries(names.map((name) => [name, params.get(name) ?? ""]).filter(([, value]) => value))
    try {
      localStorage.setItem(storageKey, JSON.stringify(values))
    } catch {
      // Без сохранения фильтры просто не запомнятся
    }
  }, [params])
}
