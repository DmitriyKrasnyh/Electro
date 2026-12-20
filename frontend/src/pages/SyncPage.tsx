import { db, type OutboxRequest } from "../lib/db"
import { LoadStatus } from "../components/LoadStatus"
import { PageHeader } from "../components/PageHeader"
import { useLoad } from "../hooks/useLoad"
import { getLastSyncTime, getOutbox } from "../lib/data"
import { formatDateTime } from "../lib/format"
import { discardOutboxItem, requestSync, retryOutboxItem, useSyncState } from "../lib/sync"

async function saveCopy(request: OutboxRequest) {
  try {
    const photo = await (request.collection === "photos" ? db.photos : db.site_photos).get(request.id)
    if (!photo?.localFile?.size) throw new Error()
    const url = URL.createObjectURL(photo.localFile)
    const link = document.createElement("a")
    link.href = url
    link.download = request.filePath || photo.localFile.name
    document.body.append(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 60000)
  } catch {
    window.alert(
      "Не удалось прочитать локальную копию. Проверьте, остался ли снимок в галерее или уже отправлен на сервер.",
    )
  }
}

// Очередь отправки: что ещё не дошло до сервера и почему.
export default function SyncPage() {
  const { data: items, error, reload } = useLoad(getOutbox, [])
  const { data: lastSync } = useLoad(getLastSyncTime, [])
  const { online, syncing } = useSyncState()

  function handleDiscard(id: number) {
    if (window.confirm("Удалить это изменение? Оно не попадёт на сервер, отменить удаление нельзя.")) {
      void discardOutboxItem(id)
    }
  }

  return (
    <>
      <PageHeader title="Отправка изменений" backTo="/" />
      <main className="page">
        <section className="panel space-y-3">
          <div>
            <p className="font-semibold">{online ? "Связь с сервером есть" : "Нет связи с сервером"}</p>
            {lastSync && <p className="text-base text-gray-700">Последняя синхронизация: {formatDateTime(lastSync)}</p>}
          </div>
          <button type="button" className="btn w-full" disabled={syncing} onClick={() => void requestSync()}>
            {syncing ? "Синхронизируем…" : "Синхронизировать сейчас"}
          </button>
        </section>

        {!items ? (
          <LoadStatus error={error} onRetry={reload} />
        ) : items.length === 0 ? (
          <p className="text-gray-700">Все изменения отправлены.</p>
        ) : (
          <ol className="space-y-3">
            {items.map((item) => (
              <li key={item.id} className={`panel space-y-2 ${item.failed ? "border-red-700" : ""}`}>
                <p className="leading-snug font-semibold break-words">{item.label}</p>
                <p className="text-base text-gray-700">{formatDateTime(item.createdAt)}</p>
                {item.requests
                  .filter((r) => r.method === "create" && (r.collection === "photos" || r.collection === "site_photos"))
                  .map((r) => (
                    <button type="button" className="btn w-full" key={r.id} onClick={() => void saveCopy(r)}>
                      Скачать копию фото
                    </button>
                  ))}
                {!item.failed && item.error && <p role="status">{item.error}</p>}
                {item.failed && (
                  <>
                    <p role="alert" className="font-semibold text-red-800">
                      {item.error}
                    </p>
                    <div className="flex gap-2">
                      <button type="button" className="btn btn-danger" onClick={() => handleDiscard(item.id!)}>
                        Удалить
                      </button>
                      <button
                        type="button"
                        className="btn min-w-0 flex-1 px-2"
                        disabled={syncing}
                        onClick={() => void retryOutboxItem(item.id!)}
                      >
                        Повторить
                      </button>
                    </div>
                  </>
                )}
              </li>
            ))}
          </ol>
        )}
      </main>
    </>
  )
}
