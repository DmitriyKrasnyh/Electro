import { useParams } from "react-router"
import { LoadStatus } from "../components/LoadStatus"
import { PageHeader } from "../components/PageHeader"
import { PanelDrawing } from "../components/PanelDrawing"
import { PanelSchema } from "../components/PanelSchema"
import { LinesList, PhaseTable } from "../components/PanelTables"
import { useLoad } from "../hooks/useLoad"
import { formatDateTime } from "../lib/format"
import { withLoads } from "../lib/panelCalc"
import { getSnapshot } from "../lib/panels"

// Снимок щита только для просмотра: как щит выглядел, когда его сохранили.
export default function SnapshotPage() {
  const { id = "", snapshotId = "" } = useParams()
  const { data, error, reload } = useLoad(() => getSnapshot(snapshotId), [snapshotId])

  if (!data) {
    return (
      <>
        <PageHeader title="Снимок щита" backTo={`/panels/${id}`} />
        <main className="page">
          <LoadStatus error={error} onRetry={reload} />
        </main>
      </>
    )
  }

  const devices = withLoads(data.devices, data.loads)
  return (
    <>
      <PageHeader title={`Снимок: ${data.snapshot.name}`} subtitle={`${data.panel.name} · ${formatDateTime(data.snapshot.created)}`} backTo={`/panels/${id}`} />
      <main className="page max-w-6xl">
        <p className="panel text-base">Это сохранённый вариант, только для просмотра. Вернуть щит к нему можно кнопкой «Вернуть» в блоке «Снимки щита».</p>
        <section className="panel space-y-3">
          <h2 className="panel-title">Щит</h2>
          <div className="overflow-x-auto border-2 border-gray-200 bg-white">
            <PanelDrawing panel={data.panel} devices={devices} loads={data.loads} cableLines={data.cableLines} directories={data.directories} />
          </div>
        </section>
        <section className="panel space-y-3">
          <h2 className="panel-title">Отходящие линии</h2>
          <LinesList panel={data.panel} devices={devices} loads={data.loads} cableLines={data.cableLines} directories={data.directories} />
          <PhaseTable panel={data.panel} devices={devices} />
        </section>
        <section className="panel space-y-3">
          <h2 className="panel-title">Однолинейная схема</h2>
          <div className="overflow-x-auto">
            <PanelSchema panel={data.panel} devices={devices} cableLines={data.cableLines} directories={data.directories} />
          </div>
        </section>
      </main>
    </>
  )
}
