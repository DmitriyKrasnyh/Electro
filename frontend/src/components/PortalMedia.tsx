import { useState, useEffect, useRef } from "react"
import { supabase } from "../lib/supabase"
import { openPdf, pdfToImage } from "../lib/planImage"
import type { Asset } from "../lib/portal"

// Загружаем только выбранный файл с действующей авторизацией, без кэша фото бригады.
export function FilePreview({
  asset,
  previous,
  next,
  close,
  bucket = "room" in asset ? "photos" : "documents",
}: {
  previous?: () => void
  next?: () => void
  asset: Asset
  close: () => void
  bucket?: "photos" | "documents" | "plans"
}) {
  const start = useRef<number | null>(null)
  const photo = bucket === "photos" || (bucket === "plans" && !asset.file.toLowerCase().endsWith(".pdf"))
  const [url, setUrl] = useState("")
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    let active = true
    let src = ""
    supabase.storage
      .from(bucket)
      .download(asset.file)
      .then(({ data, error }) => {
        if (!active) return
        if (error || !data) return setFailed(true)
        src = URL.createObjectURL(data)
        setUrl(src)
      })
    return () => {
      active = false
      if (src) URL.revokeObjectURL(src)
    }
  }, [asset, bucket])
  return (
    <div
      role="dialog"
      onTouchStart={(e) => {
        start.current = e.touches.length === 1 ? e.touches[0].clientX : null
      }}
      onTouchEnd={(e) => {
        if (start.current === null) return
        const dx = e.changedTouches[0].clientX - start.current
        start.current = null
        if (dx > 65) previous?.()
        if (dx < -65) next?.()
      }}
      aria-modal="true"
      aria-label={asset.title}
      className="fixed inset-0 z-30 flex flex-col gap-2 bg-gray-950 p-3 text-white"
    >
      <div className="flex items-center justify-between gap-2">
        <strong className="truncate">{asset.title}</strong>
        <button className="btn btn-header" onClick={close}>
          Закрыть
        </button>
      </div>
      {url && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {previous && (
            <button className="min-h-12" onClick={previous}>
              ← Назад
            </button>
          )}
          <a className="p-3 underline" href={url} download={asset.title + "." + (asset.file.split(".").pop() || "")}>
            Скачать
          </a>
          {next && (
            <button className="min-h-12" onClick={next}>
              Далее →
            </button>
          )}
        </div>
      )}
      {failed ? (
        <p>Файл недоступен. Проверьте подключение и обновите список.</p>
      ) : !url ? (
        <p>Загружаем…</p>
      ) : photo ? (
        <img className="min-h-0 flex-1 object-contain" src={url} alt={asset.title} />
      ) : (
        <>
          <a className="underline" href={url} target="_blank" rel="noopener">
            Открыть PDF отдельно
          </a>
          <iframe className="w-full flex-1 bg-white" src={url} title={asset.title} />
        </>
      )}
    </div>
  )
}

// Обложки загружаем только при прокрутке к карточке.
export function Media({
  bucket,
  file,
  alt,
  children,
}: {
  bucket: "photos" | "documents" | "plans"
  file: string
  alt: string
  children?: (src: string) => React.ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [url, setUrl] = useState("")
  const [error, setError] = useState(false)
  useEffect(() => {
    let active = true
    let src = ""
    async function load() {
      const { data, error } = await supabase.storage.from(bucket).download(file)
      if (!active) return
      if (error || !data) throw error
      let image = data
      if (bucket === "documents") {
        const pdf = await openPdf(data, [440])
        try {
          image = await pdf.renderPage(1)
        } finally {
          await pdf.close()
        }
      } else if (bucket === "plans" && (data.type === "application/pdf" || file.endsWith(".pdf"))) {
        image = (await pdfToImage(data)).image
      }
      if (active) {
        src = URL.createObjectURL(image)
        setUrl(src)
      }
    }
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return
      observer.disconnect()
      load().catch(() => active && setError(true))
    })
    observer.observe(ref.current!)
    return () => {
      active = false
      observer.disconnect()
      if (src) URL.revokeObjectURL(src)
    }
  }, [file, bucket])
  return (
    <div
      ref={ref}
      className="grid h-full min-h-20 place-items-center overflow-hidden bg-slate-100 text-sm text-slate-600"
    >
      {error ? (
        "Не удалось загрузить"
      ) : !url ? (
        "Загрузка…"
      ) : children ? (
        children(url)
      ) : (
        <img alt={alt} src={url} className="h-full min-h-0 w-full object-contain" />
      )}
    </div>
  )
}
