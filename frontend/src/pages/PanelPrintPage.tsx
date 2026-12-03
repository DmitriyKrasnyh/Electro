import { useParams } from "react-router"
import { LoadStatus } from "../components/LoadStatus"
import { PageHeader } from "../components/PageHeader"
import { PanelDrawing } from "../components/PanelDrawing"
import { PanelSchema } from "../components/PanelSchema"
import { LinesList, PhaseTable } from "../components/PanelTables"
import { useLoad } from "../hooks/useLoad"
import { formatDate, nameById } from "../lib/format"
import { deviceDescription, devicesInRow, effectivePhase, loadsOf, num, template, withLoads } from "../lib/panelCalc"
import { getPanelData } from "../lib/panels"

// Всё для печати: наклейки над аппаратами в натуральную величину (модуль 18 мм),
// таблица на дверцу щита, рисунок щита и однолинейная схема.
// Печать через браузер: «Печать» → принтер или «Сохранить как PDF».

const MODULE_MM = 18

export default function PanelPrintPage() {
  const { id = "" } = useParams()
  const { data, error, reload } = useLoad(() => getPanelData(id), [id])

  if (!data) {
    return (
      <>
        <PageHeader title="Печать щита" backTo={`/panels/${id}`} />
        <main className="page">
          <LoadStatus error={error} onRetry={reload} />
        </main>
      </>
    )
  }

  const { panel, cableLines, directories, loads } = data
  const devices = withLoads(data.devices, loads)
  const lines = new Map(cableLines.map((line) => [line.id, line]))
  const rows = Math.max(num(panel.rail_rows), 1, ...devices.map((device) => num(device.rail_row) + 1))
  const ordered = Array.from({ length: rows }, (_, row) => devicesInRow(devices, row)).flat()

  return (
    <>
      <div className="no-print">
        <PageHeader
          title={`Печать: ${panel.name}`}
          backTo={`/panels/${panel.id}`}
          right={
            <button type="button" className="btn btn-header shrink-0 px-3" onClick={() => window.print()}>
              Печать
            </button>
          }
        />
      </div>
      <main className="page print-page max-w-6xl bg-white">
        <p className="no-print text-base text-gray-700">
          Наклейки печатаются в натуральную величину: печатайте в масштабе 100 %, без «подогнать по странице».
        </p>

        <section className="space-y-2">
          <h2 className="text-xl font-bold">
            {panel.name}. Наклейки над аппаратами
          </h2>
          {Array.from({ length: rows }, (_, row) => {
            const inRow = devicesInRow(devices, row)
            if (inRow.length === 0) return null
            return (
              <div key={row}>
                <p className="text-sm text-gray-700">Ряд {row + 1}</p>
                {/* На экране телефона полоса шире экрана — прокручивается; при печати печатается целиком. */}
                <div className="overflow-x-auto print:overflow-visible">
                <div className="flex border border-gray-950" style={{ width: `${num(panel.rail_modules) * MODULE_MM}mm` }}>
                  {inRow.map((device) => (
                    <div
                      key={device.id}
                      className="flex shrink-0 flex-col items-center justify-center overflow-hidden border-r border-gray-950 px-0.5 text-center leading-none"
                      style={{ width: `${num(device.width) * MODULE_MM}mm`, height: "14mm" }}
                    >
                      {device.kind !== "blank" && (
                        <>
                          <span style={{ fontSize: "7pt", fontWeight: 700 }}>{device.label}</span>
                          <span style={{ fontSize: "5.5pt" }} className="mt-0.5 break-words">
                            {device.name}
                          </span>
                        </>
                      )}
                    </div>
                  ))}
                </div>
                </div>
              </div>
            )
          })}
        </section>

        <section className="space-y-2 print-break">
          <h2 className="text-xl font-bold">{panel.name}. Таблица на дверцу</h2>
          <p className="text-sm">
            {[nameById(directories.floors, panel.floor), nameById(directories.rooms, panel.room), num(panel.phases) === 3 ? "~3 400 В" : "~1 230 В"]
              .filter(Boolean)
              .join(" · ")}{" "}
            · {formatDate(new Date().toISOString())}
          </p>
          <div className="overflow-x-auto print:overflow-visible">
          <table className="w-full min-w-xl border-collapse text-sm">
            <thead>
              <tr>
                {["Обозн.", "Назначение", "Аппарат", "Фаза", "Кабель"].map((head) => (
                  <th key={head} className="border border-gray-950 px-1 py-0.5 text-left">
                    {head}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ordered
                .filter((device) => device.kind !== "blank")
                .map((device) => {
                  const line = device.cable_line ? lines.get(device.cable_line) : undefined
                  return (
                    <tr key={device.id}>
                      <td className="border border-gray-950 px-1 py-0.5 font-bold">{device.label || template(device.kind).prefix}</td>
                      <td className="border border-gray-950 px-1 py-0.5">
                        {device.name}
                        {loadsOf(device.id, loads).length > 0 && (
                          <span className="block text-xs text-gray-700">{loadsOf(device.id, loads).map((load) => load.name).join(", ")}</span>
                        )}
                      </td>
                      <td className="border border-gray-950 px-1 py-0.5">{deviceDescription(device)}</td>
                      <td className="border border-gray-950 px-1 py-0.5">
                        {num(device.load_phases) === 3 || num(device.poles) >= 3 ? "L1-L3" : effectivePhase(device, devices)}
                      </td>
                      <td className="border border-gray-950 px-1 py-0.5">
                        {line ? `${line.marking}, ${line.laid_brand || line.cable_brand} ${line.cores}` : ""}
                      </td>
                    </tr>
                  )
                })}
            </tbody>
          </table>
          </div>
        </section>

        <section className="print-break space-y-2">
          <h2 className="text-xl font-bold">{panel.name}. Отходящие линии</h2>
          <LinesList panel={panel} devices={devices} loads={loads} cableLines={cableLines} directories={directories} />
          <PhaseTable panel={panel} devices={devices} />
        </section>

        <section className="print-break space-y-2">
          <h2 className="text-xl font-bold">{panel.name}. Однолинейная схема</h2>
          <div className="print-fit overflow-x-auto">
            <PanelSchema panel={panel} devices={devices} cableLines={cableLines} directories={directories} />
          </div>
          <p className="text-sm">Черновик подбора. Проверил: ____________________</p>
        </section>

        <section className="print-break space-y-2">
          <h2 className="text-xl font-bold">{panel.name}. Расположение аппаратов</h2>
          <div className="print-fit overflow-x-auto">
            <PanelDrawing panel={panel} devices={devices} cableLines={cableLines} directories={directories} />
          </div>
        </section>
      </main>
    </>
  )
}
