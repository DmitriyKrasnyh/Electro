import { useState } from "react"
import { LoadStatus } from "../components/LoadStatus"
import { PageHeader } from "../components/PageHeader"
import { useLoad } from "../hooks/useLoad"
import { useCurrentUser } from "../lib/auth"
import { errorMessage } from "../lib/format"
import { num } from "../lib/panelCalc"
import { getPrices, updatePrice } from "../lib/panels"
import type { PriceItem } from "../types"

// Ориентировочные цены для спецификации щитов: «от» и «до» по категориям аппаратов.
// Видят все, меняет администратор.
export default function PricesPage() {
  const { data, error, reload } = useLoad(getPrices, [])
  const user = useCurrentUser()
  const canEdit = Boolean(user?.is_admin)

  return (
    <>
      <PageHeader title="Цены для спецификации" backTo="/panels" />
      <main className="page">
        {!data ? (
          <LoadStatus error={error} onRetry={reload} />
        ) : data.length === 0 ? (
          <p className="panel">Цен пока нет. Примените supabase/12_panel_options.sql и дождитесь синхронизации.</p>
        ) : (
          <section className="panel space-y-2">
            <p className="text-base text-gray-700">
              Цена за штуку, ₽. Корпус — за один модуль.{canEdit ? "" : " Менять цены может администратор."}
            </p>
            {data.map((item) => (
              <PriceRow key={`${item.id}:${item.updated}`} item={item} canEdit={canEdit} />
            ))}
          </section>
        )}
      </main>
    </>
  )
}

function PriceRow({ item, canEdit }: { item: PriceItem; canEdit: boolean }) {
  const [min, setMin] = useState(String(num(item.price_min)))
  const [max, setMax] = useState(String(num(item.price_max)))
  const [error, setError] = useState("")
  const changed = Number(min) !== num(item.price_min) || Number(max) !== num(item.price_max)

  async function save() {
    const from = Number(min.replace(",", "."))
    const to = Number(max.replace(",", "."))
    if (!Number.isFinite(from) || !Number.isFinite(to) || from < 0 || to < from) {
      setError("«От» не больше «до», числа не отрицательные.")
      return
    }
    setError("")
    try {
      await updatePrice(item, { price_min: from, price_max: to })
    } catch (saveError) {
      setError(errorMessage(saveError))
    }
  }

  return (
    <div className="flex flex-wrap items-end gap-2 border-b border-gray-200 pb-2">
      <p className="min-w-40 flex-1 font-semibold">{item.title}</p>
      <label className="block w-28">
        <span className="label">от</span>
        <input className="field" inputMode="numeric" value={min} disabled={!canEdit} onChange={(event) => setMin(event.target.value)} />
      </label>
      <label className="block w-28">
        <span className="label">до</span>
        <input className="field" inputMode="numeric" value={max} disabled={!canEdit} onChange={(event) => setMax(event.target.value)} />
      </label>
      {canEdit && (
        <button type="button" className="btn px-3" disabled={!changed} onClick={() => void save()}>
          Сохранить
        </button>
      )}
      {error && <p className="w-full font-semibold text-red-800">{error}</p>}
    </div>
  )
}
