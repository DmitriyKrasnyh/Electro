import { useEffect, useState, type ReactNode } from "react"
import { useLoad } from "../hooks/useLoad"
import { getLastSyncTime } from "../lib/data"
import { requestSync, useSyncState } from "../lib/sync"

export function FirstSyncGate({ children }: { children: ReactNode }) {
  const { data: lastSync, error, reload } = useLoad(getLastSyncTime, [])
  const { online, syncing } = useSyncState()
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (lastSync) return
    const timer = setTimeout(() => setSlow(true), 12000)
    return () => clearTimeout(timer)
  }, [lastSync])
  if (lastSync) return children
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center p-3">
      <div className="panel space-y-3">
        <p role="status" className="font-semibold">
          {error
            ? "Не удалось открыть хранилище устройства. Проверьте свободное место и разрешение на сохранение данных."
            : lastSync === null
              ? "Открываем данные устройства…"
              : !online
                ? "Не удалось получить данные с сервера. Для первого входа нужен интернет. Повторим автоматически."
                : "Загружаем данные объекта…"}
        </p>
        {!!error || !online || slow ? (
          <>
            <p>Не очищайте данные сайта, если на устройстве остались неотправленные фото.</p>
            {!syncing && (
              <button
                type="button"
                className="btn btn-primary w-full"
                onClick={() => {
                  reload()
                  void requestSync()
                }}
              >
                Повторить
              </button>
            )}
            <button type="button" className="btn w-full" onClick={() => location.reload()}>
              Перезагрузить страницу
            </button>
          </>
        ) : null}
      </div>
    </main>
  )
}
