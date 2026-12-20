import { useEffect, useState, type ReactNode } from "react"
import { Link } from "react-router"
import { useLoad } from "../hooks/useLoad"
import { getLastSyncTime, getOutboxCounts } from "../lib/data"
import { changesWord, waitingText } from "../lib/format"
import { useSyncState } from "../lib/sync"

// Полоса под шапкой: сколько изменений ждут отправки и есть ли связь.
export function SyncIndicator() {
  const { data } = useLoad(async () => ({ ...(await getOutboxCounts()), lastSync: await getLastSyncTime() }), [])
  const { online, retryPhotos } = useSyncState()
  const pending = data?.pending ?? 0
  const failed = data?.failed ?? 0

  // При хорошей связи правка уходит за доли секунды. Полоса в таком случае
  // только дёргала бы экран при каждом нажатии, поэтому показываем её с задержкой.
  const [slowSending, setSlowSending] = useState(false)
  useEffect(() => {
    if (pending === 0) {
      setSlowSending(false)
      return
    }
    const timer = setTimeout(() => setSlowSending(true), 2000)
    return () => clearTimeout(timer)
  }, [pending])

  if (failed > 0) {
    return (
      <Band>
        {failed} {changesWord(failed)} не удалось отправить
        {pending > 0 && ` · ещё ${waitingText(pending)}`}
      </Band>
    )
  }

  // Без связи главное — успокоить: ничего не потеряно, всё уйдёт само.
  const updated = data?.lastSync ? ` · обновлено ${syncTimeText(data.lastSync)}` : ""

  if (pending > 0 && !online) {
    return (
      <Band neutral>
        <span>
          Нет связи. {pending} {changesWord(pending)}{" "}
          {changesWord(pending) === "изменение"
            ? "сохранено на телефоне и уйдёт само"
            : "сохранены на телефоне и уйдут сами"}
          <span className="block text-sm font-normal text-gray-200">Работайте дальше как обычно{updated}</span>
        </span>
      </Band>
    )
  }

  if (online && retryPhotos) return <Band neutral>Не все фото доступны. Повторим автоматически.</Band>
  if (pending > 0 && slowSending) {
    return <Band neutral>Отправляем: {waitingText(pending)}</Band>
  }

  if (!online) {
    return (
      <p className="bg-gray-700 px-3 py-1 text-center text-sm text-white">
        Нет связи. Всё сохраняется на телефоне и отправится само{updated}
      </p>
    )
  }

  return null
}

function Band({ neutral = false, children }: { neutral?: boolean; children: ReactNode }) {
  return (
    <Link
      to="/sync"
      className={`flex min-h-14 items-center justify-center px-3 py-2 text-center text-base leading-tight font-semibold text-white ${
        neutral ? "bg-gray-700 active:bg-gray-600" : "bg-red-700 active:bg-red-800"
      }`}
    >
      {children}
    </Link>
  )
}

// «в 14:32» сегодня, иначе «28.11 в 14:32».
function syncTimeText(value: string): string {
  const date = new Date(value)
  const time = date.toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })
  if (date.toDateString() === new Date().toDateString()) return `в ${time}`
  return `${date.toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit" })} в ${time}`
}
