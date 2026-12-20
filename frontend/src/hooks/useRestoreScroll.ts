import { useLayoutEffect } from "react"
import { useLocation } from "react-router"

// Позиции прокрутки по записям истории браузера.
const positions = new Map<string, number>()

// Возвращает прокрутку при возврате на экран кнопкой «Назад». Браузер сам этого сделать
// не может: в момент возврата данных на экране ещё нет, и страница слишком короткая.
// ready: данные уже показаны, страница получила свою высоту.
export function useRestoreScroll(ready: boolean): void {
  const { key } = useLocation()

  // При смене списка на короткую карточку браузер может сбросить scrollY
  // ещё до очистки эффекта. Сохраняем позицию во время прокрутки.
  useLayoutEffect(() => {
    if (!ready) return
    const position = positions.get(key)
    if (position !== undefined) window.scrollTo(0, position)
    const remember = () => {
      positions.set(key, window.scrollY)
      if (positions.size > 200) positions.delete(positions.keys().next().value!)
    }
    remember()
    window.addEventListener("scroll", remember, { passive: true })
    return () => window.removeEventListener("scroll", remember)
  }, [ready, key])
}
