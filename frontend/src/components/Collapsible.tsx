import type { ReactNode } from "react"
import { ChevronDownIcon } from "./icons"

// Редко нужный блок карточки: свёрнут в одну строку, в ней видно главное значение.
export function Collapsible({
  title,
  value,
  defaultOpen = false,
  children,
}: {
  title: string
  value?: string
  defaultOpen?: boolean
  children: ReactNode
}) {
  return (
    <details open={defaultOpen} className="group">
      <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-3 border-2 border-gray-300 bg-white px-4 py-2 group-open:border-b-0 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          <span className="block font-semibold">{title}</span>
          {value && <span className="block truncate text-base leading-snug text-gray-700">{value}</span>}
        </span>
        <span className="shrink-0 group-open:rotate-180">
          <ChevronDownIcon />
        </span>
      </summary>
      {children}
    </details>
  )
}
