import { useEffect, useState, type FormEvent, type ReactNode } from "react"
import { Link, useParams, useSearchParams } from "react-router"
import { ArrowLeftIcon, ArrowRightIcon, CheckIcon } from "../components/icons"
import { LoadStatus } from "../components/LoadStatus"
import { PageHeader } from "../components/PageHeader"
import { PanelDrawing, PHASE_COLORS, type PhaseFilter } from "../components/PanelDrawing"
import { RAIL_WIDTHS } from "../lib/panelOptions"
import { ZoomBar } from "../components/ZoomBar"
import { useDrawingScale } from "../hooks/useDrawingScale"
import { LinesList, PhaseTable } from "../components/PanelTables"
import { InfoSection, SnapshotsSection, SpecSection } from "../components/PanelSpec"
import { AutoBuildSection, CheckSection, DeviceLoads, LoadsSection, RcdGroup } from "../components/PanelLoads"
import { PanelSchema } from "../components/PanelSchema"
import { useLoad } from "../hooks/useLoad"
import type { Directories } from "../lib/data"
import { errorMessage, formatDateTime, nameById } from "../lib/format"
import {
  CURVES,
  DEVICE_LIBRARY,
  LOAD_KINDS,
  LOAD_KIND_LABELS,
  MAX_VOLTAGE_DROP,
  PHASES,
  autoLabels,
  balancePhases,
  descendants,
  deviceDescription,
  formatSection,
  num,
  phaseLoads,
  rowWidth,
  suggest,
  suggestEnclosure,
  suggestInput,
  template,
  withLoads,
} from "../lib/panelCalc"
import {
  addDevice,
  createDeviceCable,
  deleteDevice,
  getPanelData,
  moveDevice,
  moveDeviceTo,
  setAssembled,
  updateDevice,
  updateDevices,
  updatePanel,
  type DeviceFields,
} from "../lib/panels"
import type { CableLine, DeviceKind, LoadKind, Panel, PanelDevice, Phase } from "../types"

type PanelData = Awaited<ReturnType<typeof getPanelData>>

// «2,5» и «2.5» одинаково: на русской клавиатуре телефона запятая.
function parseNumber(value: string): number {
  const result = Number(value.trim().replace(",", "."))
  return Number.isFinite(result) ? result : 0
}
const numText = (value: unknown) => (num(value) ? String(num(value)).replace(".", ",") : "")

export default function PanelPage() {
  const { id = "" } = useParams()
  const { data, error, reload } = useLoad(() => getPanelData(id), [id])
  const [params, setParams] = useSearchParams()
  const [message, setMessage] = useState("")
  const [phaseFilter, setPhaseFilter] = useState<PhaseFilter>("")
  const zoom = useDrawingScale()
  const selectedId = params.get("device") ?? ""

  // На телефоне карточка аппарата ниже рисунка: после нажатия сразу показываем её.
  useEffect(() => {
    if (!selectedId || window.innerWidth >= 1024) return
    requestAnimationFrame(() => document.getElementById("device-editor")?.scrollIntoView({ behavior: "smooth", block: "start" }))
  }, [selectedId])

  function select(deviceId: string) {
    setParams(deviceId && deviceId !== selectedId ? { device: deviceId } : {}, { replace: true })
  }

  if (!data) {
    return (
      <>
        <PageHeader title="Щит" backTo="/panels" />
        <main className="page">
          <LoadStatus error={error} onRetry={reload} />
        </main>
      </>
    )
  }

  const { panel, devices } = data
  // Аппараты с мощностью от подключённых потребителей: для рисунка, расчётов и проверки.
  const loaded = withLoads(devices, data.loads)
  const selected = devices.find((device) => device.id === selectedId)
  const empty = devices.length === 0

  const loadsBlock = (
    <>
      <LoadsSection data={data} devices={loaded} />
      <AutoBuildSection data={data} onBuilt={() => setMessage("Щит собран из потребителей. Проверьте и поправьте при необходимости.")} />
    </>
  )

  // Действия для всего щита сразу показывают, что сделали: правка большая и не всегда заметна.
  async function run(action: () => Promise<void>, done: string) {
    setMessage("")
    try {
      await action()
      setMessage(done)
    } catch (actionError) {
      setMessage(errorMessage(actionError))
    }
  }

  return (
    <>
      <PageHeader
        title={panel.name}
        subtitle={[nameById(data.directories.floors, panel.floor), nameById(data.directories.rooms, panel.room)].filter(Boolean).join(" · ")}
        backTo="/panels"
        right={
          <Link to={`/panels/${panel.id}/print`} className="btn btn-header shrink-0 px-3">
            Печать
          </Link>
        }
      />
      <main className="page max-w-6xl">
        <p className="border-2 border-amber-600 bg-amber-50 p-3 text-base leading-snug font-semibold text-amber-900">
          Подбор аппаратов и сечений — черновик. Перед сборкой его проверяет человек с допуском.
        </p>

        {empty && loadsBlock}

        <section className="panel space-y-3">
          <h2 className="panel-title">Щит</h2>
          <details className="text-base text-gray-700">
            <summary className="cursor-pointer font-semibold text-gray-950">Как читать рисунок</summary>
            <p className="mt-1">
              Нажмите на аппарат, чтобы изменить его или назначить кабель. На компьютере аппарат можно перетащить мышью, на
              телефоне — стрелками в карточке. Провода к аппаратам рисуются сами по полю «Питается от». Справа — отходящие
              кабели: <span className="font-semibold text-green-800">зелёный</span> проведён,{" "}
              <span className="font-semibold text-gray-600">серый пунктир</span> ещё нет, <span className="font-semibold text-red-700">красный</span> кабель не
              назначен. Рисунок можно увеличить кнопками или двумя пальцами.
            </p>
          </details>
          <div className="flex flex-wrap items-center justify-between gap-2">
          <ZoomBar {...zoom} />
          {num(panel.phases) === 3 && (
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Показать фазу">
              <span className="text-base font-semibold">Фаза:</span>
              {(["", "L1", "L2", "L3"] as PhaseFilter[]).map((value) => (
                <button
                  key={value || "all"}
                  type="button"
                  aria-pressed={phaseFilter === value}
                  onClick={() => setPhaseFilter(value)}
                  className={`btn min-h-11 px-3 text-base ${phaseFilter === value ? "btn-primary" : "border-gray-400 font-medium"}`}
                  style={value && phaseFilter !== value ? { borderBottom: `5px solid ${PHASE_COLORS[value]}` } : undefined}
                >
                  {value || "Все"}
                </button>
              ))}
            </div>
          )}
          </div>
          <div className="overflow-x-auto border-2 border-gray-200 bg-white">
            <PanelDrawing
              panel={panel}
              devices={loaded}
              loads={data.loads}
              cableLines={data.cableLines}
              directories={data.directories}
              selected={selectedId}
              phaseFilter={phaseFilter}
              scale={zoom.scale}
              onSelect={select}
              onMove={(deviceId, row, index) => {
                const device = devices.find((item) => item.id === deviceId)
                if (device) void moveDeviceTo(panel, device, devices, row, index)
              }}
            />
          </div>
          <AddDeviceBar panel={panel} devices={devices} onAdded={(device) => select(device.id)} />
          <div className="grid gap-2 sm:grid-cols-2">
            {num(panel.phases) === 3 && (
              <button
                type="button"
                className="btn w-full px-2"
                onClick={() =>
                  void run(async () => {
                    const phases = balancePhases(panel, loaded)
                    await updateDevices(
                      panel,
                      "распределение по фазам",
                      devices.filter((device) => phases.has(device.id)).map((device) => ({ device, fields: { phase: phases.get(device.id) } })),
                    )
                  }, "Однофазные нагрузки распределены по фазам.")
                }
              >
                Распределить по фазам
              </button>
            )}
            <button
              type="button"
              className="btn w-full px-2"
              onClick={() =>
                void run(async () => {
                  const labels = autoLabels(devices, num(panel.rail_rows))
                  await updateDevices(
                    panel,
                    "нумерация аппаратов",
                    devices.filter((device) => labels.has(device.id)).map((device) => ({ device, fields: { label: labels.get(device.id) } })),
                  )
                }, "Аппараты пронумерованы по порядку на рейках.")
              }
            >
              Пронумеровать по порядку
            </button>
          </div>
          {message && <p className="font-semibold">{message}</p>}
        </section>

        {selected && (
          <DeviceEditor
            key={`${selected.id}:${selected.updated}`}
            data={data}
            device={selected}
            onClose={() => select("")}
          />
        )}

        <CheckSection data={data} devices={loaded} onSelect={select} />

        {!empty && loadsBlock}

        <Summary panel={panel} devices={loaded} />

        <section className="panel space-y-3">
          <h2 className="panel-title">Отходящие линии</h2>
          <LinesList panel={panel} devices={loaded} loads={data.loads} cableLines={data.cableLines} directories={data.directories} />
        </section>

        <section className="panel space-y-3">
          <h2 className="panel-title">Однолинейная схема</h2>
          <div className="overflow-x-auto border-2 border-gray-200 bg-white p-2">
            <PanelSchema panel={panel} devices={loaded} cableLines={data.cableLines} directories={data.directories} scale={zoom.scale} />
          </div>
          <p className="text-base text-gray-700">Схема строится по полю «Питается от» у каждого аппарата.</p>
        </section>

        <SpecSection data={data} devices={loaded} />
        <InfoSection data={data} devices={loaded} />
        <SnapshotsSection data={data} />
        <PanelSettings panel={panel} directories={data.directories} />
      </main>
    </>
  )
}

// --- Добавление аппарата из библиотеки ---

function AddDeviceBar({ panel, devices, onAdded }: { panel: Panel; devices: PanelDevice[]; onAdded: (device: PanelDevice) => void }) {
  const [open, setOpen] = useState(false)
  const rows = num(panel.rail_rows)
  // По умолчанию в первый ряд, где ещё есть место.
  const freeRow = Array.from({ length: rows }, (_, row) => row).find((row) => rowWidth(devices, row) < num(panel.rail_modules)) ?? rows - 1
  const [row, setRow] = useState(freeRow)

  if (!open) {
    return (
      <button type="button" className="btn btn-primary w-full" onClick={() => setOpen(true)}>
        Добавить аппарат
      </button>
    )
  }

  async function add(kind: DeviceKind) {
    const device = await addDevice(panel, devices, kind, Math.min(row, rows - 1))
    setOpen(false)
    onAdded(device)
  }

  return (
    <div className="space-y-3 border-2 border-gray-950 p-3">
      <label className="block">
        <span className="label">В какой ряд</span>
        <select className="field" value={row} onChange={(event) => setRow(Number(event.target.value))}>
          {Array.from({ length: rows }, (_, index) => (
            <option key={index} value={index}>
              Ряд {index + 1}: занято {rowWidth(devices, index)} из {num(panel.rail_modules)} мод.
            </option>
          ))}
        </select>
      </label>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {DEVICE_LIBRARY.map((item) => (
          <button key={item.kind} type="button" className="btn min-h-16 flex-col gap-0 px-2 text-base" onClick={() => void add(item.kind)}>
            {item.title}
            <span className="text-sm font-normal text-gray-700">{item.width} мод.</span>
          </button>
        ))}
      </div>
      <button type="button" className="btn w-full" onClick={() => setOpen(false)}>
        Отмена
      </button>
    </div>
  )
}

// --- Редактор аппарата ---

function DeviceEditor({ data, device, onClose }: { data: PanelData; device: PanelDevice; onClose: () => void }) {
  const { panel, devices } = data
  const t = template(device.kind)
  const [form, setForm] = useState({
    label: device.label,
    name: device.name,
    model: device.model,
    poles: String(num(device.poles) || 1),
    width: numText(device.width),
    rating: numText(device.rating),
    curve: device.curve,
    leak_ma: numText(device.leak_ma),
    power_kw: numText(device.power_kw),
    load_phases: num(device.load_phases) === 3 ? 3 : 1,
    load_kind: device.load_kind as LoadKind | "",
    phase: device.phase as Phase | "",
    length_m: numText(device.length_m),
    parent: device.parent,
  })
  const [error, setError] = useState("")
  const [saving, setSaving] = useState(false)
  const set = (patch: Partial<typeof form>) => setForm((current) => ({ ...current, ...patch }))

  // С подключёнными потребителями мощность, фазы и тип считаются по ним, вручную не вводятся.
  const attached = data.loads.filter((load) => load.device === device.id)
  const computed = withLoads([device], data.loads)[0]
  const powerFields = attached.length
    ? { power_kw: num(computed.power_kw), load_phases: num(computed.load_phases), load_kind: computed.load_kind, length_m: parseNumber(form.length_m) || num(computed.length_m) }
    : { power_kw: parseNumber(form.power_kw), load_phases: form.load_phases, load_kind: form.load_kind, length_m: parseNumber(form.length_m) }
  const hint = powerFields.power_kw > 0 ? suggest(powerFields) : null
  const below = descendants(device.id, devices)
  const parentOptions = devices.filter((other) => other.id !== device.id && !below.has(other.id) && other.kind !== "blank")

  function fieldsFromForm(): Partial<DeviceFields> {
    return {
      label: form.label.trim(),
      name: form.name.trim(),
      model: form.model.trim(),
      poles: Math.min(4, Math.max(1, Math.round(parseNumber(form.poles)) || 1)),
      width: Math.max(0.5, parseNumber(form.width) || 1),
      rating: parseNumber(form.rating),
      curve: form.curve,
      leak_ma: parseNumber(form.leak_ma),
      // Мощность от потребителей не записываем в аппарат: она считается на лету.
      ...(attached.length ? {} : { power_kw: powerFields.power_kw, load_phases: form.load_phases, load_kind: form.load_kind }),
      phase: form.phase,
      length_m: parseNumber(form.length_m),
      parent: form.parent,
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setSaving(true)
    setError("")
    try {
      await updateDevice(panel, device, fieldsFromForm())
    } catch (saveError) {
      setError(errorMessage(saveError))
    } finally {
      setSaving(false)
    }
  }

  function applySuggestion() {
    if (!hint) return
    const threePhase = form.load_phases === 3
    // Розетки защищаем дифавтоматом. Остальное — обычный автомат.
    set({
      rating: String(hint.rating),
      curve: hint.curve,
      ...(device.kind === "breaker" || device.kind === "rcbo"
        ? { poles: threePhase ? "3" : device.kind === "rcbo" ? "2" : "1", width: threePhase ? (device.kind === "rcbo" ? "4" : "3") : device.kind === "rcbo" ? "2" : "1" }
        : {}),
      ...(device.kind === "rcbo" && !parseNumber(form.leak_ma) ? { leak_ma: "30" } : {}),
    })
  }

  async function handleDelete() {
    if (!window.confirm(`Удалить ${device.label || t.title} из щита?`)) return
    await deleteDevice(panel, device, devices)
    onClose()
  }

  const showProtection = t.protective || device.kind === "switch" || device.kind === "contactor" || device.kind === "custom"

  return (
    <section id="device-editor" className="panel scroll-mt-36 space-y-4 border-gray-950">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-bold">
          {device.label || t.title} <span className="font-semibold text-gray-700">· {t.title}</span>
        </h2>
        <div className="flex shrink-0 gap-2">
          <button
            type="button"
            className="btn px-3 lg:hidden"
            onClick={() => document.querySelector('svg[role="img"]')?.scrollIntoView({ behavior: "smooth", block: "center" })}
          >
            К рисунку
          </button>
          <button type="button" className="btn px-3" onClick={onClose}>
            Закрыть
          </button>
        </div>
      </div>

      {/* Перестановка на рейках */}
      <div className="grid grid-cols-4 gap-2">
        <MoveButton label="Влево" onClick={() => void moveDevice(panel, device, devices, "left")}>
          <ArrowLeftIcon />
        </MoveButton>
        <MoveButton label="Вправо" onClick={() => void moveDevice(panel, device, devices, "right")}>
          <ArrowRightIcon />
        </MoveButton>
        <MoveButton label="Ряд выше" onClick={() => void moveDevice(panel, device, devices, "up")}>
          <span className="rotate-90">
            <ArrowLeftIcon />
          </span>
        </MoveButton>
        <MoveButton label="Ряд ниже" onClick={() => void moveDevice(panel, device, devices, "down")}>
          <span className="-rotate-90">
            <ArrowLeftIcon />
          </span>
        </MoveButton>
      </div>

      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Обозначение">
            <input className="field" value={form.label} placeholder={t.prefix ? `${t.prefix}1` : ""} onChange={(event) => set({ label: event.target.value })} />
          </Field>
          <Field label="Назначение" wide>
            <input className="field" value={form.name} placeholder="Например, розетки пом. 12" onChange={(event) => set({ name: event.target.value })} />
          </Field>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Field label="Полюсов">
            <select className="field" value={form.poles} onChange={(event) => set({ poles: event.target.value })}>
              {[1, 2, 3, 4].map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Ширина, мод.">
            <input className="field" inputMode="decimal" value={form.width} onChange={(event) => set({ width: event.target.value })} />
          </Field>
          {showProtection && (
            <Field label="Номинал, А">
              <input className="field" inputMode="decimal" value={form.rating} onChange={(event) => set({ rating: event.target.value })} />
            </Field>
          )}
          {(device.kind === "breaker" || device.kind === "rcbo" || device.kind === "custom") && (
            <Field label="Характеристика">
              <select className="field" value={form.curve} onChange={(event) => set({ curve: event.target.value })}>
                <option value="">—</option>
                {CURVES.map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </Field>
          )}
          {(device.kind === "rcbo" || device.kind === "rcd" || device.kind === "custom") && (
            <Field label="Утечка, мА">
              <input className="field" inputMode="decimal" value={form.leak_ma} onChange={(event) => set({ leak_ma: event.target.value })} />
            </Field>
          )}
        </div>

        <Field label="Описание для закупки (если пусто — составится само)">
          <input className="field" value={form.model} placeholder={deviceDescription({ ...device, ...fieldsFromForm(), model: "" } as PanelDevice)} onChange={(event) => set({ model: event.target.value })} />
        </Field>

        <Field label="Питается от">
          <select className="field" value={form.parent} onChange={(event) => set({ parent: event.target.value })}>
            <option value="">Ввод щита (ни от чего)</option>
            {parentOptions.map((other) => (
              <option key={other.id} value={other.id}>
                {[other.label || template(other.kind).title, other.name].filter(Boolean).join(" — ")}
              </option>
            ))}
          </select>
        </Field>

        {/* Нагрузка: для подбора номинала, сечения и фаз. У УЗО своей нагрузки нет: она у автоматов снизу. */}
        {device.kind !== "rcd" && <fieldset className="space-y-3 border-2 border-gray-200 p-3">
          <legend className="px-1 text-base font-semibold">Нагрузка</legend>
          {attached.length > 0 ? (
            <p className="text-base leading-snug">
              По потребителям: <b>{num(computed.power_kw).toLocaleString("ru-RU")} кВт</b>, {num(computed.load_phases) === 3 ? "3 фазы" : "1 фаза"}. Список — ниже.
            </p>
          ) : null}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {!attached.length && <Field label="Тип">
              <select className="field" value={form.load_kind} onChange={(event) => set({ load_kind: event.target.value as LoadKind | "" })}>
                <option value="">—</option>
                {LOAD_KINDS.map((value) => (
                  <option key={value} value={value}>
                    {LOAD_KIND_LABELS[value]}
                  </option>
                ))}
              </select>
            </Field>}
            {!attached.length && <Field label="Мощность, кВт">
              <input className="field" inputMode="decimal" value={form.power_kw} onChange={(event) => set({ power_kw: event.target.value })} />
            </Field>}
            {!attached.length && <Field label="Фаз у нагрузки">
              <select className="field" value={form.load_phases} onChange={(event) => set({ load_phases: Number(event.target.value) })}>
                <option value={1}>1</option>
                <option value={3}>3</option>
              </select>
            </Field>}
            <Field label="Длина линии, м">
              <input className="field" inputMode="decimal" value={form.length_m} onChange={(event) => set({ length_m: event.target.value })} />
            </Field>
          </div>
          {num(panel.phases) === 3 && powerFields.load_phases !== 3 && (
            <div>
              <p className="label">Фаза</p>
              <div className="grid grid-cols-4 gap-2">
                {(["", ...PHASES] as const).map((value) => (
                  <button
                    key={value || "auto"}
                    type="button"
                    aria-pressed={form.phase === value}
                    onClick={() => set({ phase: value })}
                    className={`btn px-1 ${form.phase === value ? "btn-primary" : "border-gray-400 font-medium"}`}
                    style={value && form.phase !== value ? { borderBottom: `6px solid ${PHASE_COLORS[value]}` } : undefined}
                  >
                    {value || "Как у питающего"}
                  </button>
                ))}
              </div>
            </div>
          )}
          {hint && (
            <div className="space-y-2 bg-gray-50 p-3 text-base leading-snug">
              <p>
                Ток {hint.current.toFixed(1).replace(".", ",")} А → автомат <b>{hint.curve}{hint.rating}</b>, кабель медь{" "}
                <b>{formatSection(hint.section, hint.cores)} мм²</b>
                {hint.drop > 0 && `, падение напряжения ${hint.drop.toFixed(1).replace(".", ",")} %`}.
              </p>
              {hint.sectionRaisedForDrop && <p className="text-amber-800">Сечение увеличено: иначе падение напряжения больше {MAX_VOLTAGE_DROP} %.</p>}
              {hint.needsRcd && device.kind === "breaker" && <p className="text-amber-800">Для розеток нужна защита от утечки 30 мА: дифавтомат или УЗО выше.</p>}
              {showProtection && (
                <button type="button" className="btn w-full" onClick={applySuggestion}>
                  Подставить номинал
                </button>
              )}
            </div>
          )}
        </fieldset>}

        {error && (
          <p role="alert" className="font-semibold text-red-800">
            {error}
          </p>
        )}
        <button type="submit" className="btn btn-primary w-full" disabled={saving}>
          Сохранить аппарат
        </button>
      </form>

      {(device.kind === "rcd" || device.kind === "rcbo") && <RcdGroup data={data} device={device} />}
      {device.kind !== "rcd" && device.kind !== "blank" && <DeviceLoads data={data} device={device} />}

      {device.kind !== "rcd" && <CableBlock data={data} device={device} suggestedCores={hint ? formatSection(hint.section, hint.cores) : ""} />}

      <div className="space-y-2 border-t-2 border-gray-200 pt-3">
        {device.assembled_at ? (
          <>
            <p className="font-semibold text-green-800">
              Собрано и подключено: {nameById(data.directories.users, device.assembled_by)}, {formatDateTime(device.assembled_at)}
            </p>
            <button type="button" className="btn w-full" onClick={() => void setAssembled(panel, device, false)}>
              Снять отметку о сборке
            </button>
          </>
        ) : (
          <button type="button" className="btn w-full border-green-700 text-green-800" onClick={() => void setAssembled(panel, device, true)}>
            <CheckIcon />
            Собрано и подключено
          </button>
        )}
        <button type="button" className="btn btn-danger w-full" onClick={() => void handleDelete()}>
          Удалить аппарат
        </button>
      </div>
    </section>
  )
}

function MoveButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className="btn flex-col gap-0 px-1 text-sm" aria-label={label} onClick={onClick}>
      {children}
      <span>{label}</span>
    </button>
  )
}

function Field({ label, wide = false, children }: { label: string; wide?: boolean; children: ReactNode }) {
  return (
    <label className={`block min-w-0 ${wide ? "sm:col-span-2" : ""}`}>
      <span className="label">{label}</span>
      {children}
    </label>
  )
}

// --- Отходящий кабель: линия кабельного журнала ---

function CableBlock({ data, device, suggestedCores }: { data: PanelData; device: PanelDevice; suggestedCores: string }) {
  const { panel, cableLines, directories } = data
  const line = cableLines.find((item) => item.id === device.cable_line)
  const [mode, setMode] = useState<"" | "pick" | "new">("")
  const [query, setQuery] = useState("")
  const [error, setError] = useState("")

  // Линии этого щита сверху: обычно ищут среди них.
  const candidates = cableLines
    .filter((item) => {
      const q = query.trim().toLowerCase()
      return !q || [item.marking, item.from_point, item.to_point, nameById(directories.rooms, item.room)].some((text) => text.toLowerCase().includes(q))
    })
    .sort((a, b) => Number(b.from_point === panel.name) - Number(a.from_point === panel.name) || a.sort - b.sort)
    .slice(0, 30)

  return (
    <div className="space-y-3 border-t-2 border-gray-200 pt-3">
      <p className="text-base font-semibold text-gray-700">Отходящий кабель</p>
      {line ? (
        <div className="border-2 border-gray-300 p-3 text-base leading-snug">
          <p className="font-bold">{line.marking}</p>
          <p>
            {line.laid_brand || line.cable_brand} {line.cores}
            {num(line.design_length) ? `, ${num(line.design_length)} м` : ""}
          </p>
          <p>
            {line.from_point} → {line.to_point || nameById(directories.rooms, line.room)}
          </p>
          <p className={line.laid_at ? "font-semibold text-green-800" : "text-gray-700"}>{line.laid_at ? "Проведён" : "Ещё не проведён"}</p>
        </div>
      ) : (
        <p className="text-base text-gray-700">Кабель не назначен.</p>
      )}

      {mode === "" && (
        <div className="grid gap-2 sm:grid-cols-3">
          <button type="button" className="btn px-2" onClick={() => setMode("pick")}>
            Выбрать из журнала
          </button>
          <button type="button" className="btn px-2" onClick={() => setMode("new")}>
            Новая линия
          </button>
          {line && (
            <button type="button" className="btn px-2" onClick={() => void updateDevice(panel, device, { cable_line: "" })}>
              Отвязать
            </button>
          )}
        </div>
      )}

      {mode === "pick" && (
        <div className="space-y-2">
          <input className="field" placeholder="Поиск: маркировка, откуда, куда" value={query} onChange={(event) => setQuery(event.target.value)} />
          <ul className="max-h-80 space-y-1 overflow-y-auto">
            {candidates.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className="w-full cursor-pointer border-2 border-gray-300 p-2 text-left text-base leading-snug active:bg-gray-100"
                  onClick={async () => {
                    await updateDevice(panel, device, { cable_line: item.id })
                    setMode("")
                  }}
                >
                  <span className="font-semibold">{item.marking}</span> · {item.cable_brand} {item.cores}
                  <span className="block text-gray-700">
                    {item.from_point} → {item.to_point || nameById(directories.rooms, item.room)}
                  </span>
                </button>
              </li>
            ))}
            {candidates.length === 0 && <li className="text-gray-700">Ничего не найдено.</li>}
          </ul>
          <button type="button" className="btn w-full" onClick={() => setMode("")}>
            Отмена
          </button>
        </div>
      )}

      {mode === "new" && (
        <NewCableForm
          panel={panel}
          device={device}
          directories={directories}
          lines={cableLines}
          suggestedCores={suggestedCores}
          onCancel={() => setMode("")}
          onError={setError}
          onDone={() => setMode("")}
        />
      )}
      {error && (
        <p role="alert" className="font-semibold text-red-800">
          {error}
        </p>
      )}
    </div>
  )
}

interface NewCableFormProps {
  panel: Panel
  device: PanelDevice
  directories: Directories
  lines: CableLine[]
  suggestedCores: string
  onCancel: () => void
  onError: (text: string) => void
  onDone: () => void
}

function NewCableForm({ panel, device, directories, lines, suggestedCores, onCancel, onError, onDone }: NewCableFormProps) {
  const taken = new Set(lines.map((line) => line.marking.toLowerCase()))
  let defaultMarking = `${panel.name}-${device.label || "W"}`
  for (let n = 2; taken.has(defaultMarking.toLowerCase()); n++) defaultMarking = `${panel.name}-${device.label || "W"}-${n}`
  const [marking, setMarking] = useState(defaultMarking)
  const [brand, setBrand] = useState("ВВГнг(А)-LS")
  const [cores, setCores] = useState(suggestedCores || (num(device.load_phases) === 3 ? "5×2,5" : "3×2,5"))
  const [toPoint, setToPoint] = useState(device.name)
  const [floor, setFloor] = useState(panel.floor)
  const [room, setRoom] = useState("")
  const [length, setLength] = useState(numText(device.length_m))
  const [saving, setSaving] = useState(false)

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    if (!marking.trim() || !brand.trim() || !cores.trim()) {
      onError("Заполните маркировку, марку кабеля и жилы.")
      return
    }
    setSaving(true)
    onError("")
    try {
      await createDeviceCable(panel, device, {
        marking: marking.trim(),
        cable_brand: brand.trim(),
        cores: cores.trim(),
        to_point: toPoint.trim() || nameById(directories.rooms, room),
        floor,
        room,
        design_length: parseNumber(length),
      })
      onDone()
    } catch (saveError) {
      onError(errorMessage(saveError))
      setSaving(false)
    }
  }

  const floorRooms = directories.rooms.filter((item) => item.floor === floor)

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-3 border-2 border-gray-950 p-3">
      <p className="text-base text-gray-700">Линия появится в кабельном журнале (система «Электрика»), откуда — {panel.name}.</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Маркировка">
          <input className="field" value={marking} onChange={(event) => setMarking(event.target.value)} />
        </Field>
        <Field label="Марка кабеля">
          <input className="field" value={brand} onChange={(event) => setBrand(event.target.value)} />
        </Field>
        <Field label="Жилы × сечение">
          <input className="field" value={cores} onChange={(event) => setCores(event.target.value)} />
        </Field>
      </div>
      <Field label="Куда идёт">
        <input className="field" value={toPoint} placeholder="Например, розетки у окна" onChange={(event) => setToPoint(event.target.value)} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Этаж">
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
        </Field>
        <Field label="Помещение">
          <select className="field" value={room} disabled={!floor} onChange={(event) => setRoom(event.target.value)}>
            <option value="">Не указано</option>
            {floorRooms.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Длина, м">
          <input className="field" inputMode="decimal" value={length} onChange={(event) => setLength(event.target.value)} />
        </Field>
      </div>
      <div className="flex gap-2">
        <button type="button" className="btn" onClick={onCancel}>
          Отмена
        </button>
        <button type="submit" className="btn btn-primary min-w-0 flex-1 px-2" disabled={saving}>
          Добавить линию
        </button>
      </div>
    </form>
  )
}

// --- Итоги: фазы, ввод, корпус ---

function Summary({ panel, devices }: { panel: Panel; devices: PanelDevice[] }) {
  const loads = phaseLoads(panel, devices)
  const input = suggestInput(panel, devices)
  const enclosure = suggestEnclosure(devices)
  const totalKw = devices.reduce((sum, device) => sum + num(device.power_kw), 0)
  const phases = num(panel.phases) === 3 ? PHASES : (["L1"] as Phase[])
  const max = Math.max(...phases.map((phase) => loads[phase]), 1)
  const min = Math.min(...phases.map((phase) => loads[phase]))
  const imbalance = num(panel.phases) === 3 && max > 1 ? ((max - min) / max) * 100 : 0
  const firstInput = devices.find((device) => !device.parent && template(device.kind).protective)

  return (
    <section className="panel space-y-3">
      <h2 className="panel-title">Расчёт щита</h2>
      <div className="space-y-2">
        {phases.map((phase) => (
          <div key={phase} className="flex items-center gap-2 text-base">
            <span className="w-8 font-bold" style={{ color: PHASE_COLORS[phase] }}>
              {phase}
            </span>
            <div className="h-5 flex-1 bg-gray-100">
              <div className="h-5" style={{ width: `${(loads[phase] / max) * 100}%`, background: PHASE_COLORS[phase] }} />
            </div>
            <span className="w-20 text-right tabular-nums">{loads[phase].toFixed(1).replace(".", ",")} А</span>
          </div>
        ))}
      </div>
      <dl className="space-y-1 text-base">
        <Row label="Установленная мощность" value={`${totalKw.toLocaleString("ru-RU")} кВт`} />
        {imbalance > 0 && <Row label="Перекос фаз" value={`${imbalance.toFixed(0)} %`} alert={imbalance > 15} />}
        <Row
          label={`Расчётный ток (Kс ${num(panel.demand_factor).toLocaleString("ru-RU")})`}
          value={`${input.current.toFixed(1).replace(".", ",")} А`}
        />
        <Row
          label="Вводной автомат, не меньше"
          value={`${num(panel.phases) === 3 ? "3P" : "2P"} ${input.rating} А${firstInput && num(firstInput.rating) && num(firstInput.rating) < input.rating ? ` (сейчас ${num(firstInput.rating)} А — мало)` : ""}`}
          alert={Boolean(firstInput && num(firstInput.rating) && num(firstInput.rating) < input.rating)}
        />
        <Row label="Модулей занято" value={`${enclosure.modules}, с запасом 20 % — ${enclosure.withReserve}`} />
        <Row label="Корпус" value={`на ${enclosure.enclosure} модулей`} />
      </dl>
      <PhaseTable panel={panel} devices={devices} />
      {imbalance > 15 && <p className="text-base text-amber-800">Перекос больше 15 %: нажмите «Распределить по фазам» или поменяйте фазы вручную.</p>}
    </section>
  )
}

function Row({ label, value, alert = false }: { label: string; value: string; alert?: boolean }) {
  return (
    <div className="flex flex-wrap gap-x-2">
      <dt className="text-gray-700">{label}:</dt>
      <dd className={`font-semibold ${alert ? "text-red-800" : ""}`}>{value}</dd>
    </div>
  )
}

// --- Список аппаратов для закупки ---

// --- Настройки щита ---

function PanelSettings({ panel, directories }: { panel: Panel; directories: Directories }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState(panel.name)
  const [floor, setFloor] = useState(panel.floor)
  const [room, setRoom] = useState(panel.room)
  const [phases, setPhases] = useState(num(panel.phases) === 1 ? 1 : 3)
  const [rows, setRows] = useState(String(num(panel.rail_rows) || 2))
  const [modules, setModules] = useState(String(num(panel.rail_modules) || 12))
  const [demand, setDemand] = useState(numText(panel.demand_factor) || "0,8")
  const [comment, setComment] = useState(panel.comment)
  const [voltage, setVoltage] = useState(num(panel.voltage) === 220 ? 220 : 230)
  const [inputRating, setInputRating] = useState(numText(panel.input_rating))
  const [error, setError] = useState("")

  if (!open) {
    return (
      <button type="button" className="btn w-full" onClick={() => setOpen(true)}>
        Настройки щита: название, ряды, ширина реек
      </button>
    )
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    const k = parseNumber(demand)
    const rowCount = Math.round(parseNumber(rows))
    const width = Math.round(parseNumber(modules))
    if (!name.trim() || rowCount < 1 || rowCount > 20 || width < 4 || width > 72 || k <= 0 || k > 1) {
      setError("Проверьте: название не пустое, рядов 1–20, модулей в ряду 4–72, Kс от 0,1 до 1.")
      return
    }
    try {
      await updatePanel(panel, {
        name: name.trim(),
        floor,
        room,
        phases,
        rail_rows: rowCount,
        rail_modules: width,
        demand_factor: k,
        comment: comment.trim(),
        voltage,
        input_rating: parseNumber(inputRating),
      })
      setOpen(false)
    } catch (saveError) {
      setError(errorMessage(saveError))
    }
  }

  const floorRooms = directories.rooms.filter((item) => item.floor === floor)

  return (
    <form onSubmit={handleSubmit} noValidate className="panel space-y-3">
      <h2 className="panel-title">Настройки щита</h2>
      <Field label="Название">
        <input className="field" value={name} onChange={(event) => setName(event.target.value)} />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Этаж">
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
        </Field>
        <Field label="Помещение">
          <select className="field" value={room} disabled={!floor} onChange={(event) => setRoom(event.target.value)}>
            <option value="">Не указано</option>
            {floorRooms.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Field label="Ввод, фаз">
          <select className="field" value={phases} onChange={(event) => setPhases(Number(event.target.value))}>
            <option value={1}>1</option>
            <option value={3}>3</option>
          </select>
        </Field>
        <Field label="Рядов">
          <input className="field" inputMode="numeric" value={rows} onChange={(event) => setRows(event.target.value)} />
        </Field>
        <Field label="Модулей в ряду">
          <select className="field" value={modules} onChange={(event) => setModules(event.target.value)}>
            {[...new Set([...RAIL_WIDTHS, Number(modules) || 12])].sort((a, b) => a - b).map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Коэф. спроса">
          <input className="field" inputMode="decimal" value={demand} onChange={(event) => setDemand(event.target.value)} />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Номинал ввода для расчётов, А">
          <input className="field" inputMode="decimal" placeholder="считать по нагрузке" value={inputRating} onChange={(event) => setInputRating(event.target.value)} />
        </Field>
        <Field label="Напряжение">
          <select className="field" value={voltage} onChange={(event) => setVoltage(Number(event.target.value))}>
            <option value={230}>230/400 В</option>
            <option value={220}>220/380 В</option>
          </select>
        </Field>
      </div>
      <Field label="Комментарий">
        <textarea className="field py-3" rows={2} value={comment} onChange={(event) => setComment(event.target.value)} />
      </Field>
      {error && (
        <p role="alert" className="font-semibold text-red-800">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <button type="button" className="btn" onClick={() => setOpen(false)}>
          Отмена
        </button>
        <button type="submit" className="btn btn-primary min-w-0 flex-1 px-2">
          Сохранить
        </button>
      </div>
    </form>
  )
}
