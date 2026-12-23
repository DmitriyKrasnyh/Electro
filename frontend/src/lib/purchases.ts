export function purchases<T extends { id: string; minimum: number; left: number }>(
  items: T[],
  requests: { material: string; quantity: number; state: string }[],
) {
  const totals = new Map<string, { open: number; ordered: number }>()
  for (const { material, state, quantity } of requests) {
    if (state !== "ordered" && state !== "open") continue
    const sums = totals.get(material) ?? { open: 0, ordered: 0 }
    sums[state] += Math.round(quantity * 1000)
    totals.set(material, sums)
  }
  return items
    .map((item) => {
      const { open, ordered } = totals.get(item.id) ?? { open: 0, ordered: 0 }
      // Заявка может уже покрывать дефицит. Заказанное покрывает только остаток до минимума.
      const deficit = Math.round(item.minimum * 1000) - Math.round(item.left * 1000) - ordered
      return {
        ...item,
        ordered: ordered / 1000,
        open: open / 1000,
        need: Math.max(open, deficit) / 1000,
        missing: Math.max(0, deficit - open) / 1000,
      }
    })
    .filter((i) => i.need > 0 || i.ordered > 0)
}
