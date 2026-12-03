import { useState, type FormEvent, type ReactNode } from "react"
import { useSearchParams } from "react-router"
import { errorMessage, nameById } from "../lib/format"
import { LOAD_CATALOG, TYPICAL_POWER, catalogItem } from "../lib/loadCatalog"
import { autoBuild, type AutoResult } from "../lib/panelAuto"
import { GROUPING_OPTIONS, GROUP_LABELS, TEMPLATES, panelOptions, type GroupCategory, type Grouping, type PanelOptions } from "../lib/panelOptions"
import { leakage, loadCurrent, loadFactor, loadsOf, num, panelVoltage, template, withLoads } from "../lib/panelCalc"
import { checkPanel } from "../lib/panelCheck"
import { addDevice, applyAutoBuild, createLoad, deleteLoad, getPanelData, updateLoads, updatePanel, type LoadFields } from "../lib/panels"
import type { PanelDevice, PanelLoad } from "../types"
import { CloseIcon } from "./icons"

// Потребители щита, автосборка, проверка и блоки карточки аппарата, связанные с нагрузкой.

type PanelData = Awaited<ReturnType<typeof getPanelData>>

const kw = (value: number) => `${(Math.round(value * 100) / 100).toLocaleString("ru-RU")} кВт`
const amps = (value: number) => `${value.toFixed(1).replace(".", ",")} А`
function parseNumber(value: string): number {
  const result = Number(value.trim().replace(",", "."))
  return Number.isFinite(result) ? result : 0
}

// Аппараты, к которым можно подключить потребителя.
const canFeed = (device: PanelDevice) => ["breaker", "rcbo", "contactor", "custom", "switch"].includes(device.kind)
const deviceName = (device: PanelDevice) => [device.label || template(device.kind).title, device.name].filter(Boolean).join(" — ")

// --- Список потребителей ---

export function LoadsSection({ data, devices }: { data: PanelData; devices: PanelDevice[] }) {
  const { panel, loads, directories } = data
  const [error, setError] = useState("")
  const [editing, setEditing] = useState("")
  // Форма добавления длинная: открываем её по кнопке (сразу — пока потребителей нет).
  const [adding, setAdding] = useState(loads.length === 0)
  const total = loads.reduce((sum, load) => sum + num(load.power_kw), 0)
  const byId = new Map(devices.map((device) => [device.id, device]))
  const feeders = devices.filter(canFeed)

  // Группы по помещениям в порядке этажей и помещений.
  const roomOrder = new Map(directories.rooms.map((room, index) => [room.id, index]))
  const groups = new Map<string, PanelLoad[]>()
  for (const load of [...loads].sort((a, b) => (roomOrder.get(a.room) ?? 1e9) - (roomOrder.get(b.room) ?? 1e9) || num(a.sort) - num(b.sort))) {
    groups.set(load.room, [...(groups.get(load.room) ?? []), load])
  }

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
      <h2 className="panel-title">
        Потребители{loads.length > 0 && `: ${loads.length} · ${kw(total)}`}
      </h2>
      <p className="text-base text-gray-700">
        Что питается от щита, по помещениям. Из этого списка щит собирается автоматически, а у каждого автомата видна его нагрузка.
      </p>

      {[...groups.entries()].map(([roomId, items]) => (
        <div key={roomId || "none"} className="space-y-1">
          <p className="font-bold">
            {roomId ? `${nameById(directories.rooms, roomId)}` : "Без помещения"}{" "}
            <span className="font-semibold text-gray-700">· {kw(items.reduce((sum, load) => sum + num(load.power_kw), 0))}</span>
          </p>
          {items.map((load) =>
            editing === load.id ? (
              <LoadForm
                key={load.id}
                data={data}
                initial={load}
                submitLabel="Сохранить"
                onCancel={() => setEditing("")}
                onSubmit={async (fields) => {
                  await updateLoads(panel, `потребитель ${fields.name}`, [{ load, fields }])
                  setEditing("")
                }}
              />
            ) : (
              <div key={load.id} className="space-y-2 border-2 border-gray-300 bg-white p-2 sm:flex sm:items-center sm:gap-2 sm:space-y-0">
                <button type="button" className="block w-full min-w-0 cursor-pointer text-left sm:flex-1" onClick={() => setEditing(load.id)}>
                  <span className="block leading-snug font-semibold break-words">
                    {load.name}
                    {load.wet && <Badge className="bg-blue-700 text-white">влажная зона</Badge>}
                    {load.own_rcd && <Badge className="bg-violet-700 text-white">отдельное УЗО</Badge>}
                    {num(load.rating) > 0 && <Badge className="bg-gray-800 text-white">{num(load.rating)} А</Badge>}
                    {num(load.leak_ma) > 0 && <Badge className="bg-sky-700 text-white">{num(load.leak_ma)} мА</Badge>}
                    {load.essential && <Badge className="bg-amber-700 text-white">неотключаемая</Badge>}
                    {load.contactor && <Badge className="bg-gray-600 text-white">через контактор</Badge>}
                  </span>
                  <span className="block text-base text-gray-700">
                    {catalogItem(load.kind).title} · {kw(num(load.power_kw))}
                    {num(load.phases) === 3 && " · 3 фазы"}
                  </span>
                </button>
                <div className="flex gap-2 sm:contents">
                <select
                  className="field min-h-12 min-w-0 flex-1 text-base sm:w-56 sm:flex-none"
                  aria-label={`Автомат для ${load.name}`}
                  value={load.device && byId.has(load.device) ? load.device : ""}
                  onChange={(event) => void run(() => updateLoads(panel, `${load.name}: автомат`, [{ load, fields: { device: event.target.value } }]))}
                >
                  <option value="">Не подключён</option>
                  {feeders.map((device) => (
                    <option key={device.id} value={device.id}>
                      {deviceName(device)}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn min-h-12 w-12 shrink-0 border-gray-400 px-0"
                  aria-label={`Удалить потребителя ${load.name}`}
                  onClick={() => {
                    if (window.confirm(`Удалить потребителя «${load.name}»?`)) void run(() => deleteLoad(panel, load))
                  }}
                >
                  <CloseIcon />
                </button>
                </div>
              </div>
            ),
          )}
        </div>
      ))}

      {error && (
        <p role="alert" className="font-semibold text-red-800">
          {error}
        </p>
      )}

      {adding ? (
        <LoadForm
          data={data}
          submitLabel="Добавить потребителя"
          keepOpen
          onCancel={loads.length > 0 ? () => setAdding(false) : undefined}
          onSubmit={(fields) => createLoad(panel, loads, fields)}
        />
      ) : (
        <button type="button" className="btn btn-primary w-full" onClick={() => setAdding(true)}>
          Добавить потребителя
        </button>
      )}
    </section>
  )
}

function Badge({ className, children }: { className: string; children: ReactNode }) {
  return <span className={`ml-2 inline-block px-1.5 py-0.5 text-sm ${className}`}>{children}</span>
}

// Форма потребителя: тип из каталога подставляет мощность и влажную зону.
// Новая форма после добавления остаётся в том же помещении: так быстро заполнить комнату.
function LoadForm({
  data,
  initial,
  submitLabel,
  keepOpen = false,
  onCancel,
  onSubmit,
}: {
  data: PanelData
  initial?: PanelLoad
  submitLabel: string
  keepOpen?: boolean
  onCancel?: () => void
  onSubmit: (fields: LoadFields) => Promise<void>
}) {
  const { panel, directories } = data
  const startRoom = directories.rooms.find((room) => room.id === initial?.room)
  const [kind, setKind] = useState(initial?.kind ?? "sockets")
  const [name, setName] = useState(initial?.name ?? "")
  const [power, setPower] = useState(initial ? String(num(initial.power_kw)).replace(".", ",") : "")
  const [phases, setPhases] = useState(initial ? num(initial.phases) || 1 : 1)
  const [wet, setWet] = useState(initial?.wet ?? false)
  const [length, setLength] = useState(initial && num(initial.length_m) ? String(num(initial.length_m)).replace(".", ",") : "")
  const [floor, setFloor] = useState(startRoom?.floor ?? panel.floor)
  const [room, setRoom] = useState(initial?.room ?? "")
  const [ownRcd, setOwnRcd] = useState(Boolean(initial?.own_rcd))
  const [rating, setRating] = useState(initial && num(initial.rating) ? String(num(initial.rating)) : "")
  const [leak, setLeak] = useState(initial && num(initial.leak_ma) ? String(num(initial.leak_ma)) : "")
  const [essential, setEssential] = useState(Boolean(initial?.essential))
  const [viaContactor, setViaContactor] = useState(Boolean(initial?.contactor))
  const [error, setError] = useState("")
  const [saving, setSaving] = useState(false)
  const item = catalogItem(kind)

  function pickKind(key: string) {
    const next = catalogItem(key)
    setKind(key)
    if (!initial) {
      setPower("")
      setWet(next.wet)
      setPhases(next.phases)
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    const value = power.trim() ? parseNumber(power) : item.power
    if (value <= 0) {
      setError("Введите мощность числом, например 1,5.")
      return
    }
    setSaving(true)
    setError("")
    try {
      await onSubmit({
        device: initial?.device ?? "",
        room,
        kind,
        name: name.trim() || item.title,
        power_kw: value,
        phases,
        wet,
        length_m: parseNumber(length),
        own_rcd: ownRcd,
        rating: Number(rating) || 0,
        leak_ma: Number(leak) || 0,
        essential,
        contactor: viaContactor,
      })
      if (keepOpen) {
        setName("")
        setPower("")
        setLength("")
      }
    } catch (saveError) {
      setError(errorMessage(saveError))
    } finally {
      setSaving(false)
    }
  }

  const floorRooms = directories.rooms.filter((item) => item.floor === floor)

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-3 border-2 border-gray-950 p-3">
      <div className="flex flex-wrap gap-1.5">
        {LOAD_CATALOG.filter((option) => option.phases === 1 || num(panel.phases) === 3 || option.key === kind).map((option) => (
          <button
            key={option.key}
            type="button"
            aria-pressed={kind === option.key}
            onClick={() => pickKind(option.key)}
            className={`btn min-h-10 px-2.5 text-base ${kind === option.key ? "btn-primary" : "border-gray-400 font-medium"}`}
          >
            {option.title}
          </button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="label">Этаж</span>
          <select
            className="field"
            value={floor}
            onChange={(event) => {
              setFloor(event.target.value)
              setRoom("")
            }}
          >
            <option value="">Не указан</option>
            {directories.floors.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="label">Помещение</span>
          <select className="field" value={room} disabled={!floor} onChange={(event) => setRoom(event.target.value)}>
            <option value="">Не указано</option>
            {floorRooms.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <label className="col-span-2 block">
          <span className="label">Название</span>
          <input className="field" value={name} placeholder={item.title} onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="block">
          <span className="label">Мощность, кВт</span>
          <input className="field" inputMode="decimal" value={power} placeholder={String(item.power).replace(".", ",")} onChange={(event) => setPower(event.target.value)} />
        </label>
        <label className="block">
          <span className="label">Длина, м</span>
          <input className="field" inputMode="decimal" value={length} onChange={(event) => setLength(event.target.value)} />
        </label>
      </div>
      <div className="flex flex-wrap gap-4">
        <label className="flex min-h-12 cursor-pointer items-center gap-2">
          <input type="checkbox" className="h-6 w-6" checked={wet} onChange={(event) => setWet(event.target.checked)} />
          Влажная зона (УЗО 10 мА)
        </label>
        {num(panel.phases) === 3 && (
          <label className="flex min-h-12 cursor-pointer items-center gap-2">
            <input type="checkbox" className="h-6 w-6" checked={phases === 3} onChange={(event) => setPhases(event.target.checked ? 3 : 1)} />
            Трёхфазный
          </label>
        )}
      </div>
      <details className="border-2 border-gray-200 px-3 py-1" open={Boolean(ownRcd || rating || leak || essential || viaContactor)}>
        <summary className="min-h-10 cursor-pointer py-2 font-semibold">Защита и подключение</summary>
        <div className="space-y-2 pb-2">
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="label">Номинал автомата</span>
              <select className="field" value={rating} onChange={(event) => setRating(event.target.value)}>
                <option value="">По каталогу ({item.curve}{item.rating})</option>
                {[2, 4, 6, 8, 10, 13, 16, 20, 25, 32, 40].map((value) => (
                  <option key={value} value={value}>
                    {value} А
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="label">Защита от утечки</span>
              <select className="field" value={leak} onChange={(event) => setLeak(event.target.value)}>
                <option value="">По шаблону расчёта</option>
                <option value="30">30 мА</option>
                <option value="10">10 мА</option>
              </select>
            </label>
          </div>
          <label className="flex min-h-11 cursor-pointer items-center gap-2">
            <input type="checkbox" className="h-6 w-6" checked={ownRcd} onChange={(event) => setOwnRcd(event.target.checked)} />
            Линия на отдельном УЗО
          </label>
          <label className="flex min-h-11 cursor-pointer items-center gap-2">
            <input type="checkbox" className="h-6 w-6" checked={essential} onChange={(event) => setEssential(event.target.checked)} />
            Неотключаемая группа (холодильник, охрана, защита от протечек)
          </label>
          <label className="flex min-h-11 cursor-pointer items-center gap-2">
            <input type="checkbox" className="h-6 w-6" checked={viaContactor} onChange={(event) => setViaContactor(event.target.checked)} />
            Через контактор (мастер-выключатель «Отпуск»)
          </label>
        </div>
      </details>
      <details className="px-1">
        <summary className="cursor-pointer text-base font-semibold text-gray-700">Сколько обычно потребляют приборы</summary>
        <dl className="mt-2 grid gap-x-4 gap-y-1 text-base sm:grid-cols-2">
          {TYPICAL_POWER.map((row) => (
            <div key={row.title} className="flex justify-between gap-2 border-b border-gray-100">
              <dt className="text-gray-700">{row.title}</dt>
              <dd className="font-semibold whitespace-nowrap">{row.kw} кВт</dd>
            </div>
          ))}
        </dl>
      </details>
      {error && (
        <p role="alert" className="font-semibold text-red-800">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        {onCancel && (
          <button type="button" className="btn" onClick={onCancel}>
            {keepOpen ? "Готово" : "Отмена"}
          </button>
        )}
        <button type="submit" className="btn btn-primary min-w-0 flex-1 px-2" disabled={saving}>
          {submitLabel}
        </button>
      </div>
    </form>
  )
}

// --- Автосборка: вводные устройства, группировка, шаблон ---

export function AutoBuildSection({ data, onBuilt }: { data: PanelData; onBuilt: () => void }) {
  const { panel, devices, loads, directories } = data
  const options = panelOptions(panel)
  const three = num(panel.phases) === 3
  const [preview, setPreview] = useState<AutoResult | null>(null)
  const [error, setError] = useState("")

  // Каждая настройка сохраняется сразу: так она есть и на других устройствах, и без связи.
  function set(patch: Partial<PanelOptions>) {
    setPreview(null)
    void updatePanel(panel, { options: { ...options, ...patch } as Record<string, unknown> })
  }

  async function apply() {
    if (!preview) return
    try {
      await applyAutoBuild(panel, devices, loads, preview)
      setPreview(null)
      onBuilt()
    } catch (applyError) {
      setError(errorMessage(applyError))
    }
  }

  const linked = devices.filter((device) => device.cable_line || device.assembled_at).length
  const toggle = (key: keyof PanelOptions, title: string, note = "") => (
    <label className="flex min-h-11 cursor-pointer items-start gap-2 py-1">
      <input type="checkbox" className="mt-1 h-6 w-6 shrink-0" checked={Boolean(options[key])} onChange={(event) => set({ [key]: event.target.checked } as Partial<PanelOptions>)} />
      <span className="leading-snug">
        {title}
        {note && <span className="block text-sm text-gray-700">{note}</span>}
      </span>
    </label>
  )

  return (
    <section className="panel space-y-4">
      <h2 className="panel-title">Собрать щит автоматически</h2>

      <details className="group border-2 border-gray-200 px-3" open={!devices.length}>
        <summary className="flex min-h-14 cursor-pointer items-center justify-between gap-2 py-2">
          <span className="min-w-0">
            <span className="block font-bold">Вводные устройства</span>
            <span className="block truncate text-sm text-gray-700">{inputSummary(options, three)}</span>
          </span>
          <span className="shrink-0 text-xl group-open:rotate-180">⌄</span>
        </summary>
      <fieldset className="space-y-1 pb-3">
        <div className="grid gap-x-6 sm:grid-cols-2">
          {toggle("loadSwitch", "Выключатель нагрузки", "перед вводом")}
          <label className="block py-1">
            <span className="label">Реверсивный переключатель</span>
            <select className="field" value={options.ats} onChange={(event) => set({ ats: event.target.value as PanelOptions["ats"] })}>
              <option value="">Нет</option>
              <option value="common_n">С общей нейтралью</option>
              <option value="phase_n">Фазы + нейтраль</option>
            </select>
          </label>
          {toggle("meter", "Счётчик", three ? "трёхфазный, 7 модулей" : "однофазный, 6 модулей")}
          <div className="py-1">
            {toggle("inputBreaker", "Вводной автомат")}
            {three && options.inputBreaker && (
              <div className="ml-8 flex gap-2">
                {(["3P", "3P+N"] as const).map((value) => (
                  <button key={value} type="button" aria-pressed={options.inputPoles === value} onClick={() => set({ inputPoles: value })} className={`btn min-h-10 px-3 text-base ${options.inputPoles === value ? "btn-primary" : "border-gray-400 font-medium"}`}>
                    {value}
                  </button>
                ))}
              </div>
            )}
          </div>
          <label className="block py-1">
            <span className="label">Реле напряжения</span>
            <select className="field" value={options.relay} onChange={(event) => set({ relay: event.target.value as PanelOptions["relay"] })}>
              <option value="">Нет</option>
              <option value="single">{three ? "Одно на щит" : "Однофазное"}</option>
              {three && <option value="three">Три однофазных (по фазе)</option>}
              {three && <option value="one3">Одно трёхфазное</option>}
            </select>
          </label>
          {toggle("spd", "УЗИП класса II", "защита от импульсных перенапряжений")}
          {toggle("fireRcd", "Противопожарное УЗО 300 мА", "на весь щит после ввода")}
          {toggle("afdd", "УЗДП (УЗИс)", "защита от искрения")}
          {toggle("contactor", "Контактор — мастер-выключатель", "для потребителей с отметкой «через контактор»")}
          {toggle("essential", "Неотключаемая группа", "дифавтомат мимо контактора")}
          <label className="block py-1">
            <span className="label">Кросс-модуль (шина на рейку)</span>
            <select className="field" value={options.crossblock} onChange={(event) => set({ crossblock: event.target.value as PanelOptions["crossblock"] })}>
              <option value="">Нет</option>
              <option value="7">4 полюса, 7 зажимов</option>
              <option value="11">4 полюса, 11 зажимов</option>
              <option value="15">4 полюса, 15 зажимов</option>
            </select>
          </label>
          {toggle("dinSocket", "Розетка на DIN-рейку")}
        </div>
      </fieldset>
      </details>

      <details className="group border-2 border-gray-200 px-3" open={!devices.length}>
        <summary className="flex min-h-14 cursor-pointer items-center justify-between gap-2 py-2">
          <span className="min-w-0">
            <span className="block font-bold">Группировка линий</span>
            <span className="block truncate text-sm text-gray-700">
              {(Object.keys(GROUP_LABELS) as GroupCategory[])
                .map((category) => `${GROUP_LABELS[category].toLowerCase()}: ${GROUPING_OPTIONS.find((option) => option.value === options.grouping[category])?.title}`)
                .join(", ")}
            </span>
          </span>
          <span className="shrink-0 text-xl group-open:rotate-180">⌄</span>
        </summary>
      <fieldset className="space-y-2 pb-3">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {(Object.keys(GROUP_LABELS) as GroupCategory[]).map((category) => (
            <label key={category} className="block">
              <span className="label">{GROUP_LABELS[category]}</span>
              <select
                className="field"
                value={options.grouping[category]}
                onChange={(event) => set({ grouping: { ...options.grouping, [category]: event.target.value as Grouping } })}
              >
                {GROUPING_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.title}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
        <p className="text-sm text-gray-700">
          «по комнатам» — свой автомат каждому помещению, «каждой линии свой» — на каждого потребителя, число — столько автоматов на всю
          категорию, если позволяет ток.
        </p>
        {directories.floors.length > 1 && (
          <div className="grid gap-x-6 sm:grid-cols-2">
            {toggle("perFloor", "Группировать по этажам", "не смешивать этажи на одном автомате")}
            {toggle("floorRcd", "Отдельные УЗО для каждого этажа")}
          </div>
        )}
      </fieldset>
      </details>

      <fieldset className="space-y-2">
        <legend className="mb-1 font-bold">Шаблон расчёта</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {TEMPLATES.map((item) => (
            <button
              key={item.value}
              type="button"
              aria-pressed={options.template === item.value}
              onClick={() => set({ template: item.value })}
              className={`btn min-h-16 flex-col gap-0 px-2 ${options.template === item.value ? "btn-primary" : "border-gray-400"}`}
            >
              {item.title}
              <span className={`text-sm font-normal ${options.template === item.value ? "text-gray-200" : "text-gray-700"}`}>{item.note}</span>
            </button>
          ))}
        </div>
        {toggle("rcboEverywhere", "Дифавтомат на каждую линию вместо групп под УЗО")}
      </fieldset>

      {loads.length === 0 ? (
        <p className="text-base text-gray-700">Добавьте потребителей: щит собирается из них.</p>
      ) : !preview ? (
        <button
          type="button"
          className="btn btn-primary w-full"
          onClick={() => {
            setError("")
            setPreview(autoBuild(panel, loads, directories.rooms))
          }}
        >
          Собрать щит из потребителей
        </button>
      ) : (
        <div className="space-y-2 border-2 border-gray-950 p-3">
          <p className="font-bold">Что получится</p>
          <ul className="list-disc space-y-0.5 pl-6 text-base">
            <li>
              Линий: {preview.lines}, автоматов и дифавтоматов:{" "}
              {preview.devices.filter((device) => (device.kind === "breaker" || device.kind === "rcbo") && device.name !== "Ввод").length}
            </li>
            <li>УЗО и дифавтоматов с защитой от утечки: {preview.rcds}</li>
            <li>
              Ввод: {preview.inputRating} А, расчётный ток самой загруженной фазы {preview.demand.toFixed(1).replace(".", ",")} А
            </li>
            <li>
              Аппаратов: {preview.devices.length}, рядов: {preview.rows} по {num(panel.rail_modules)} мод.
              {preview.rows > num(panel.rail_rows) && ` (сейчас ${num(panel.rail_rows)}, рядов станет больше)`}
            </li>
          </ul>
          {preview.warnings.map((warning) => (
            <p key={warning} className="font-semibold text-amber-800">
              {warning}
            </p>
          ))}
          {devices.length > 0 && (
            <p className="font-semibold text-red-800">
              Текущие аппараты ({devices.length}) будут заменены.
              {linked > 0 && ` У ${linked} из них есть кабель или отметка о сборке — они пропадут. Сохраните снимок, если хотите вернуться.`}
            </p>
          )}
          <div className="flex gap-2">
            <button type="button" className="btn" onClick={() => setPreview(null)}>
              Отмена
            </button>
            <button type="button" className="btn btn-primary min-w-0 flex-1 px-2" onClick={() => void apply()}>
              Применить
            </button>
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="font-semibold text-red-800">
          {error}
        </p>
      )}
    </section>
  )
}

// --- Проверка щита ---

export function CheckSection({ data, devices, onSelect }: { data: PanelData; devices: PanelDevice[]; onSelect: (id: string) => void }) {
  const issues = checkPanel(data.panel, devices, data.loads, data.cableLines)
  const [showAll, setShowAll] = useState(false)
  const shown = showAll ? issues : issues.slice(0, 8)
  const errors = issues.filter((issue) => issue.level === "error").length

  if (devices.length === 0) return null

  return (
    <section className={`panel space-y-2 ${errors > 0 ? "border-red-700" : issues.length === 0 ? "border-green-700" : ""}`}>
      <h2 className="panel-title">Проверка щита{issues.length > 0 && `: ${issues.length}`}</h2>
      {issues.length === 0 && <p className="font-semibold text-green-800">Замечаний нет.</p>}
      {shown.map((issue, index) => {
        const color = issue.level === "error" ? "text-red-800" : issue.level === "warning" ? "text-amber-800" : "text-gray-700"
        const mark = issue.level === "error" ? "Ошибка" : issue.level === "warning" ? "Внимание" : "Заметка"
        const body = (
          <>
            <span className={`font-bold ${color}`}>{mark}:</span> {issue.text}
          </>
        )
        return issue.deviceId ? (
          <button
            key={index}
            type="button"
            className="block w-full cursor-pointer border-l-4 border-gray-300 py-1 pl-3 text-left text-base leading-snug hover:bg-gray-50"
            onClick={() => {
              onSelect(issue.deviceId!)
              requestAnimationFrame(() => document.getElementById("device-editor")?.scrollIntoView({ behavior: "smooth" }))
            }}
          >
            {body}
          </button>
        ) : (
          <p key={index} className="border-l-4 border-gray-300 py-1 pl-3 text-base leading-snug">
            {body}
          </p>
        )
      })}
      {issues.length > 8 && (
        <button type="button" className="font-semibold underline" onClick={() => setShowAll(!showAll)}>
          {showAll ? "Свернуть" : `Показать все (${issues.length})`}
        </button>
      )}
    </section>
  )
}

// --- Карточка аппарата: его потребители ---

export function DeviceLoads({ data, device }: { data: PanelData; device: PanelDevice }) {
  const { panel, loads, devices, directories } = data
  const attached = loadsOf(device.id, loads)
  const loaded = withLoads([device], loads)[0]
  const current = loadCurrent(num(loaded.power_kw), num(loaded.load_phases), panelVoltage(panel)) * loadFactor(panel)
  const over = num(device.rating) > 0 && current > num(device.rating)
  const others = loads.filter((load) => load.device !== device.id)
  const byId = new Map(devices.map((item) => [item.id, item]))

  return (
    <div className="space-y-2 border-t-2 border-gray-200 pt-3">
      <p className="text-base font-semibold text-gray-700">
        Потребители автомата
        {attached.length > 0 && (
          <span className={over ? "text-red-800" : ""}>
            {" "}
            · {kw(num(loaded.power_kw))} · {amps(current)}
            {num(device.rating) > 0 && ` из ${num(device.rating)} А`}
          </span>
        )}
      </p>
      {attached.length === 0 && <p className="text-base text-gray-700">Не подключены.</p>}
      {attached.map((load) => (
        <div key={load.id} className="flex items-center gap-2 border-2 border-gray-300 p-2 text-base">
          <span className="min-w-0 flex-1 leading-snug break-words">
            <b>{load.name}</b> · {kw(num(load.power_kw))}
            {load.room && ` · ${nameById(directories.rooms, load.room)}`}
          </span>
          <button
            type="button"
            className="btn min-h-11 w-11 shrink-0 border-gray-400 px-0"
            aria-label={`Отключить ${load.name} от автомата`}
            onClick={() => void updateLoads(panel, `${load.name}: отключён от ${device.label}`, [{ load, fields: { device: "" } }])}
          >
            <CloseIcon />
          </button>
        </div>
      ))}
      {others.length > 0 && (
        <select
          className="field"
          aria-label="Подключить потребителя"
          value=""
          onChange={(event) => {
            const load = loads.find((item) => item.id === event.target.value)
            if (load) void updateLoads(panel, `${load.name}: к ${device.label}`, [{ load, fields: { device: device.id } }])
          }}
        >
          <option value="">Подключить потребителя…</option>
          {others.map((load) => {
            const current = load.device ? byId.get(load.device) : undefined
            return (
              <option key={load.id} value={load.id}>
                {load.name} · {kw(num(load.power_kw))}
                {load.room ? ` · ${nameById(directories.rooms, load.room)}` : ""}
                {current ? ` (сейчас ${current.label})` : ""}
              </option>
            )
          })}
        </select>
      )}
    </div>
  )
}

// --- Карточка УЗО и дифавтомата: автоматы снизу и утечка ---

export function RcdGroup({ data, device }: { data: PanelData; device: PanelDevice }) {
  const { panel, devices, loads } = data
  const [, setParams] = useSearchParams()
  const loaded = withLoads(devices, loads)
  const leak = leakage(loaded.find((item) => item.id === device.id) ?? device, loaded, loads, loadFactor(panel))
  const setting = num(device.leak_ma)
  const children = loaded
    .filter((item) => item.parent === device.id)
    .sort((a, b) => num(a.rail_row) - num(b.rail_row) || num(a.sort) - num(b.sort))
  const totalPower = (device.kind === "rcbo" ? [loaded.find((item) => item.id === device.id)!] : children).reduce(
    (sum, item) => sum + num(item?.power_kw),
    0,
  )
  const ratingSum = children.reduce((sum, item) => sum + num(item.rating), 0)
  // Треть уставки — предел для группы линий; одна линия может занимать уставку почти целиком.
  const lineCount = device.kind === "rcbo" ? 1 : children.filter((item) => num(item.power_kw) > 0).length
  const limit = lineCount > 1 ? setting / 3 : setting

  return (
    <div className="space-y-3 border-t-2 border-gray-200 pt-3">
      {setting > 0 && (
        <div>
          <p className="text-base font-semibold text-gray-700">
            Естественная утечка: {leak.toFixed(1).replace(".", ",")} мА из допустимых {limit.toFixed(1).replace(".", ",")} мА
            {lineCount > 1 ? " (треть уставки для группы)" : ""}
          </p>
          <div className="relative mt-1 h-5 bg-gray-100">
            <div
              className={`h-5 ${leak > limit ? "bg-red-600" : "bg-green-600"}`}
              style={{ width: `${Math.min(100, (leak / setting) * 100)}%` }}
            />
            <div className="absolute top-0 h-5 w-0.5 bg-gray-950" style={{ left: "33.3%" }} />
          </div>
        </div>
      )}

      {device.kind === "rcd" && (
        <>
          <p className="text-base font-semibold text-gray-700">
            Автоматы снизу: {children.length} · {kw(totalPower)}
            {ratingSum > 0 && ` · сумма номиналов ${ratingSum} А при УЗО ${num(device.rating)} А`}
          </p>
          {children.map((child) => {
            const current = loadCurrent(num(child.power_kw), num(child.load_phases), panelVoltage(panel)) * loadFactor(panel)
            const over = num(child.rating) > 0 && current > num(child.rating)
            const names = loadsOf(child.id, loads)
              .map((load) => load.name)
              .filter((name) => name !== child.name)
            return (
              <button
                key={child.id}
                type="button"
                className={`block w-full cursor-pointer border-2 p-2 text-left text-base leading-snug ${over ? "border-red-700" : "border-gray-300"}`}
                onClick={() => setParams({ device: child.id }, { replace: true })}
              >
                <span className="flex flex-wrap justify-between gap-2">
                  <b>
                    {child.label} {child.curve}
                    {num(child.rating) || ""}
                  </b>
                  <span className={over ? "font-bold text-red-800" : "text-gray-700"}>
                    {kw(num(child.power_kw))} · {amps(current)}
                  </span>
                </span>
                <span className="block text-gray-700">
                  {child.name}
                  {names.length > 0 && ` — ${names.join(", ")}`}
                  {names.length === 0 && !child.name && "нагрузка не подключена"}
                </span>
              </button>
            )
          })}
          <button
            type="button"
            className="btn w-full"
            onClick={async () => {
              const added = await addDevice(panel, devices, "breaker", num(device.rail_row), device)
              setParams({ device: added.id }, { replace: true })
            }}
          >
            Добавить автомат под это УЗО
          </button>
        </>
      )}
    </div>
  )
}

// Коротко, что включено во вводных устройствах: видно в свёрнутом блоке.
function inputSummary(options: PanelOptions, three: boolean): string {
  const parts = [
    options.loadSwitch && "выключатель нагрузки",
    options.ats && "РП",
    options.meter && "счётчик",
    options.inputBreaker && `ввод ${three ? options.inputPoles : "2P"}`,
    options.relay && "реле напряжения",
    options.spd && "УЗИП",
    options.fireRcd && "УЗО 300 мА",
    options.afdd && "УЗДП",
    options.contactor && "контактор",
    options.essential && "неотключаемая группа",
    options.crossblock && "кросс-модуль",
    options.dinSocket && "розетка на DIN",
  ].filter(Boolean)
  return parts.length ? parts.join(", ") : "ничего не выбрано"
}
