import { Fragment, useState } from "react"
import { Link, useNavigate } from "react-router"
import { useCurrentUser } from "../lib/auth"
import { errorMessage, formatDateTime, nameById } from "../lib/format"
import { deviceDescription, num, priceKey, sectionForRating, suggestEnclosure, template } from "../lib/panelCalc"
import { createSnapshot, deleteSnapshot, getPanelData, restoreSnapshot } from "../lib/panels"
import type { PanelDevice } from "../types"
import { outgoingLines } from "./PanelTables"

// Спецификация с ценами, сведения по щиту и снимки щита.

type PanelData = Awaited<ReturnType<typeof getPanelData>>

const money = (value: number) => Math.round(value).toLocaleString("ru-RU")

interface SpecRow {
  description: string
  count: number
  labels: string[]
  min: number
  max: number
}

export function specByCategory(data: PanelData) {
  const prices = new Map(data.prices.map((item) => [item.id, item]))
  const categories = new Map<string, { title: string; sort: number; rows: Map<string, SpecRow> }>()
  for (const device of data.devices) {
    const key = priceKey(device)
    if (!key) continue
    const price = prices.get(key) ?? prices.get("other")
    const category = categories.get(key) ?? { title: price?.title ?? template(device.kind).title, sort: num(price?.sort) || 99, rows: new Map() }
    const description = deviceDescription(device)
    const row = category.rows.get(description) ?? { description, count: 0, labels: [], min: num(price?.price_min), max: num(price?.price_max) }
    row.count += 1
    if (device.label) row.labels.push(device.label)
    category.rows.set(description, row)
    categories.set(key, category)
  }
  const enclosure = suggestEnclosure(data.devices)
  const modulePrice = prices.get("enclosure-module")
  const enclosureRow = {
    description: `Корпус щита на ${enclosure.enclosure} модулей (${Math.ceil(enclosure.enclosure / Math.max(4, num(data.panel.rail_modules)))}×${num(data.panel.rail_modules)}), шины N и PE`,
    min: enclosure.enclosure * num(modulePrice?.price_min),
    max: enclosure.enclosure * num(modulePrice?.price_max),
  }
  const list = [...categories.values()].sort((a, b) => a.sort - b.sort).map((category) => ({ ...category, rows: [...category.rows.values()] }))
  const total = list.flatMap((category) => category.rows).reduce((sum, row) => ({ min: sum.min + row.min * row.count, max: sum.max + row.max * row.count }), { min: 0, max: 0 })
  return { list, enclosureRow, total, grand: { min: total.min + enclosureRow.min, max: total.max + enclosureRow.max }, hasPrices: data.prices.length > 0 }
}

export function SpecSection({ data, devices }: { data: PanelData; devices: PanelDevice[] }) {
  const spec = specByCategory(data)
  const [exporting, setExporting] = useState(false)
  const [error, setError] = useState("")

  async function handleExport() {
    setExporting(true)
    setError("")
    try {
      const { downloadPanelSpec } = await import("../lib/panelExport")
      await downloadPanelSpec(data.panel, devices, data.cableLines, data.directories, data.object, data.loads, spec)
    } catch (exportError) {
      console.error("Выгрузка щита", exportError)
      setError(errorMessage(exportError))
    } finally {
      setExporting(false)
    }
  }

  return (
    <section className="panel space-y-3">
      <h2 className="panel-title">Спецификация</h2>
      {spec.list.length === 0 ? (
        <p className="text-gray-700">Аппаратов пока нет.</p>
      ) : (
        <>
        {/* На телефоне — карточками: таблица в четыре колонки там не помещается. */}
        <div className="space-y-3 sm:hidden">
          {spec.list.map((category) => (
            <div key={category.title} className="space-y-1">
              <p className="text-sm font-bold tracking-wider text-gray-700 uppercase">{category.title}</p>
              {category.rows.map((row) => (
                <div key={row.description} className="border-b border-gray-200 pb-1 text-base leading-snug">
                  <p>{row.description}</p>
                  <p className="flex justify-between gap-2 text-gray-700">
                    <span>
                      {row.count} шт.{row.labels.length > 0 && ` · ${row.labels.join(", ")}`}
                    </span>
                    {spec.hasPrices && (
                      <span className="font-semibold whitespace-nowrap text-gray-950 tabular-nums">
                        {money(row.min * row.count)}–{money(row.max * row.count)} ₽
                      </span>
                    )}
                  </p>
                </div>
              ))}
            </div>
          ))}
          <div className="border-b border-gray-200 pb-1 text-base leading-snug">
            <p>{spec.enclosureRow.description}</p>
            {spec.hasPrices && (
              <p className="text-right font-semibold tabular-nums">
                {money(spec.enclosureRow.min)}–{money(spec.enclosureRow.max)} ₽
              </p>
            )}
          </div>
          {spec.hasPrices && (
            <p className="flex justify-between gap-2 text-lg font-bold">
              <span>Итого</span>
              <span className="tabular-nums">
                {money(spec.grand.min)}–{money(spec.grand.max)} ₽
              </span>
            </p>
          )}
        </div>
        <div className="hidden overflow-x-auto sm:block">
          <table className="w-full border-collapse text-base">
            <thead>
              <tr className="text-left">
                <th className="border-b-2 border-gray-300 py-1 pr-2">Наименование</th>
                <th className="border-b-2 border-gray-300 px-2 py-1 text-right">Кол-во</th>
                {spec.hasPrices && <th className="border-b-2 border-gray-300 px-2 py-1 text-right whitespace-nowrap">Цена, ₽</th>}
                {spec.hasPrices && <th className="border-b-2 border-gray-300 py-1 pl-2 text-right whitespace-nowrap">Сумма, ₽</th>}
              </tr>
            </thead>
            <tbody>
              {spec.list.map((category) => (
                <Fragment key={category.title}>
                  <tr>
                    <td colSpan={4} className="pt-3 pb-1 text-sm font-bold tracking-wider text-gray-700 uppercase">
                      {category.title}
                    </td>
                  </tr>
                  {category.rows.map((row) => (
                    <tr key={`${category.title}-${row.description}`}>
                      <td className="border-b border-gray-100 py-1 pr-2">
                        {row.description}
                        {row.labels.length > 0 && <span className="block text-sm text-gray-700">{row.labels.join(", ")}</span>}
                      </td>
                      <td className="border-b border-gray-100 px-2 py-1 text-right tabular-nums">{row.count}</td>
                      {spec.hasPrices && (
                        <td className="border-b border-gray-100 px-2 py-1 text-right whitespace-nowrap tabular-nums">
                          {money(row.min)}–{money(row.max)}
                        </td>
                      )}
                      {spec.hasPrices && (
                        <td className="border-b border-gray-100 py-1 pl-2 text-right whitespace-nowrap tabular-nums">
                          {money(row.min * row.count)}–{money(row.max * row.count)}
                        </td>
                      )}
                    </tr>
                  ))}
                </Fragment>
              ))}
              <tr>
                <td className="pt-3 pr-2">{spec.enclosureRow.description}</td>
                <td className="px-2 pt-3 text-right">1</td>
                {spec.hasPrices && <td />}
                {spec.hasPrices && (
                  <td className="pt-3 pl-2 text-right whitespace-nowrap tabular-nums">
                    {money(spec.enclosureRow.min)}–{money(spec.enclosureRow.max)}
                  </td>
                )}
              </tr>
              {spec.hasPrices && (
                <tr className="font-bold">
                  <td colSpan={3} className="pt-2 pr-2 text-right">
                    Итого, ориентировочно
                  </td>
                  <td className="pt-2 pl-2 text-right whitespace-nowrap tabular-nums">
                    {money(spec.grand.min)}–{money(spec.grand.max)}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        </>
      )}
      {spec.hasPrices ? (
        <p className="text-sm text-gray-700">
          Цены — ориентир «от» и «до» по категориям, без привязки к производителю.{" "}
          <Link to="/panels/prices" className="font-semibold underline">
            Таблица цен
          </Link>
        </p>
      ) : (
        <p className="text-sm text-gray-700">Цены появятся после применения supabase/12_panel_options.sql и синхронизации.</p>
      )}
      {error && (
        <p role="alert" className="font-semibold text-red-800">
          {error}
        </p>
      )}
      <div className="grid gap-2 sm:grid-cols-2">
        <button type="button" className="btn w-full" disabled={exporting || spec.list.length === 0} onClick={() => void handleExport()}>
          {exporting ? "Готовим файл…" : "Скачать Excel"}
        </button>
        <Link to={`/panels/${data.panel.id}/print`} className="btn w-full">
          Наклейки, схема и список линий для печати
        </Link>
      </div>
    </section>
  )
}

// --- Сведения по щиту: что выбрать при закупке и монтаже ---

export function InfoSection({ data, devices }: { data: PanelData; devices: PanelDevice[] }) {
  const lines = outgoingLines(data.panel, devices)
  const ratings = [...new Set(lines.map((device) => num(device.rating)).filter((rating) => rating > 0))].sort((a, b) => a - b)
  const input = devices.find((device) => !device.parent && device.kind === "breaker") ?? devices.find((device) => device.name === "Ввод")
  const inputRating = num(input?.rating) || num(data.panel.input_rating)
  const inner = inputRating ? Math.max(6, sectionForRating(inputRating)) : 6
  if (devices.length === 0) return null
  return (
    <section className="panel space-y-2 text-base leading-snug">
      <h2 className="panel-title">Сведения по щиту</h2>
      {ratings.length > 0 && (
        <>
          <p className="font-semibold">Сечение медного кабеля групповых линий:</p>
          <ul className="list-disc pl-6">
            {ratings.map((rating) => (
              <li key={rating}>
                автомат {rating} А — не меньше {sectionForRating(rating).toLocaleString("ru-RU")} мм²
                {` (${lines.filter((device) => num(device.rating) === rating).map((device) => device.label).join(", ")})`}
              </li>
            ))}
          </ul>
          <p className="text-gray-700">На длинных линиях сечение может понадобиться больше: смотрите падение напряжения в карточке аппарата.</p>
        </>
      )}
      <p>
        <b>Провод внутри щита</b> (ввод — УЗО — гребёнки): медный многопроволочный не меньше {inner.toLocaleString("ru-RU")} мм²
        {inputRating ? ` под ввод ${inputRating} А` : ""}, с наконечниками НШВИ.
      </p>
      <p>
        <b>Отключающая способность</b> автоматов: 4,5 кА обычно достаточно для квартиры, 6 кА — для частного дома и щитов рядом с
        трансформаторной подстанцией.
      </p>
      <p>
        <b>Селективность:</b> вводной автомат должен быть хотя бы на ступень больше самого крупного группового, УЗО — не меньше
        вводного или суммы автоматов под ним с учётом коэффициента спроса.
      </p>
      <p>
        <b>Нулевые шины:</b> у каждого УЗО своя шина N, нули разных УЗО не объединять, иначе защита будет срабатывать ложно.
      </p>
      <p className="text-gray-700">
        Сведения — справочные, по {nameById(data.directories.rooms, data.panel.room) ? "щиту в помещении " + nameById(data.directories.rooms, data.panel.room) : "этому щиту"}. Проект
        и сборку проверяет человек с допуском.
      </p>
    </section>
  )
}

// --- Снимки щита ---

export function SnapshotsSection({ data }: { data: PanelData }) {
  const { panel, devices, loads, snapshots, directories } = data
  const navigate = useNavigate()
  const user = useCurrentUser()
  const [name, setName] = useState("")
  const [error, setError] = useState("")

  async function run(action: () => Promise<void>) {
    setError("")
    try {
      await action()
    } catch (actionError) {
      setError(errorMessage(actionError))
    }
  }

  return (
    <section className="panel space-y-3">
      <h2 className="panel-title">Снимки щита{snapshots.length > 0 && `: ${snapshots.length}`}</h2>
      <p className="text-base text-gray-700">Сохраните вариант щита, чтобы сравнить с другим или вернуться к нему после автосборки и правок.</p>
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          const title = name.trim() || `Вариант от ${new Date().toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}`
          void run(async () => {
            await createSnapshot(panel, devices, loads, title)
            setName("")
          })
        }}
      >
        <input className="field min-w-0 flex-1" placeholder="Название, например «до кондиционеров»" value={name} onChange={(event) => setName(event.target.value)} />
        <button type="submit" className="btn shrink-0 px-3" disabled={devices.length === 0 && loads.length === 0}>
          Сохранить снимок
        </button>
      </form>
      {snapshots.map((snapshot) => (
        <div key={snapshot.id} className="flex flex-wrap items-center gap-2 border-2 border-gray-300 p-2">
          <div className="min-w-0 flex-1">
            <p className="font-semibold break-words">{snapshot.name}</p>
            <p className="text-sm text-gray-700">
              {formatDateTime(snapshot.created)}
              {snapshot.created_by && ` · ${nameById(directories.users, snapshot.created_by)}`} · аппаратов {snapshot.data?.devices.length ?? 0}, потребителей{" "}
              {snapshot.data?.loads.length ?? 0}
            </p>
          </div>
          <button type="button" className="btn min-h-11 px-3 text-base" onClick={() => navigate(`/panels/${panel.id}/snapshots/${snapshot.id}`)}>
            Показать
          </button>
          <button
            type="button"
            className="btn min-h-11 px-3 text-base"
            onClick={() => {
              if (window.confirm(`Вернуть щит к снимку «${snapshot.name}»? Текущие аппараты и потребители заменятся. Сохраните снимок текущего варианта, если он нужен.`))
                void run(() => restoreSnapshot(panel, devices, loads, snapshot))
            }}
          >
            Вернуть
          </button>
          {(snapshot.created_by === user?.id || user?.is_admin) && (
            <button
              type="button"
              className="btn btn-danger min-h-11 px-3 text-base"
              onClick={() => {
                if (window.confirm(`Удалить снимок «${snapshot.name}»?`)) void run(() => deleteSnapshot(panel, snapshot))
              }}
            >
              Удалить
            </button>
          )}
        </div>
      ))}
      {error && (
        <p role="alert" className="font-semibold text-red-800">
          {error}
        </p>
      )}
    </section>
  )
}
