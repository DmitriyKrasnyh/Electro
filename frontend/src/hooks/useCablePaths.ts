import { useEffect, useState } from "react"
import { db } from "../lib/db"
import { supabase } from "../lib/supabase"

interface CablePath {
  kind: string
  points: { x: number; y: number }[]
  color: string
  thickness: number
}
function extract(rows: CablePath[]) {
  return Array.isArray(rows)
    ? rows.filter(
        (row) =>
          row?.kind === "cable" &&
          Array.isArray(row.points) &&
          row.points.length > 1 &&
          row.points.every((p) => Number.isFinite(p?.x) && Number.isFinite(p?.y)),
      )
    : []
}
export function useCablePaths(floor: string, sheet?: string) {
  const [paths, update] = useState<CablePath[]>([])
  useEffect(() => {
    update([])
    if (!sheet) return
    let active = true
    async function read() {
      const saved = await db.meta.get("layers:" + floor + ":" + sheet)
      if (saved && active) {
        try {
          update(extract(JSON.parse(saved.value)))
        } catch {
          /* старая разметка недоступна */
        }
      }
      const { data } = await supabase
        .from("plan_features")
        .select("kind,points,color,thickness")
        .eq("floor", floor)
        .eq("kind", "cable")
      if (data && active) update(extract(data))
    }
    void read().catch(() => {})
    return () => {
      active = false
    }
  }, [floor, sheet])
  return paths
}
