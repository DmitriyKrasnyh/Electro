import type { LoadKind } from "../types"

// Каталог потребителей: типовая мощность и как защищать линию.
// Числа — распространённая практика для жилых и офисных помещений, их можно менять у каждого потребителя.

export type Protection = "rcd30" | "none"

export interface CatalogItem {
  key: string
  title: string
  power: number // кВт по умолчанию
  phases: number
  rating: number // номинал автомата для линии
  curve: string
  section: number // мм², медь
  protection: Protection // влажная зона всегда переводит на 10 мА
  wet: boolean // обычно во влажной зоне (ванная, санузел)
  dedicated: boolean // своя линия; иначе потребители одного типа в помещении объединяются
  lineLimit: number // для объединяемых: наибольшая мощность одной линии, кВт
  loadKind: LoadKind // для подбора номинала
  leakPerLoad: number // естественная утечка самого прибора, мА (сверх 0,4 мА/А по ПУЭ)
}

export const LOAD_CATALOG: CatalogItem[] = [
  { key: "lighting", title: "Освещение", power: 0.3, phases: 1, rating: 10, curve: "B", section: 1.5, protection: "none", wet: false, dedicated: false, lineLimit: 1.5, loadKind: "lighting", leakPerLoad: 0 },
  { key: "sockets", title: "Розетки", power: 1.5, phases: 1, rating: 16, curve: "C", section: 2.5, protection: "rcd30", wet: false, dedicated: false, lineLimit: 3.5, loadKind: "sockets", leakPerLoad: 0 },
  { key: "fridge", title: "Холодильник", power: 0.3, phases: 1, rating: 16, curve: "C", section: 2.5, protection: "rcd30", wet: false, dedicated: false, lineLimit: 3.5, loadKind: "sockets", leakPerLoad: 0.5 },
  { key: "stove", title: "Электроплита", power: 7, phases: 1, rating: 32, curve: "C", section: 6, protection: "rcd30", wet: false, dedicated: true, lineLimit: 0, loadKind: "power", leakPerLoad: 1 },
  { key: "oven", title: "Духовой шкаф", power: 3.5, phases: 1, rating: 16, curve: "C", section: 2.5, protection: "rcd30", wet: false, dedicated: true, lineLimit: 0, loadKind: "power", leakPerLoad: 1 },
  { key: "boiler", title: "Водонагреватель", power: 2, phases: 1, rating: 16, curve: "C", section: 2.5, protection: "rcd30", wet: true, dedicated: true, lineLimit: 0, loadKind: "power", leakPerLoad: 1 },
  { key: "washer", title: "Стиральная машина", power: 2.2, phases: 1, rating: 16, curve: "C", section: 2.5, protection: "rcd30", wet: true, dedicated: true, lineLimit: 0, loadKind: "power", leakPerLoad: 1.5 },
  { key: "dishwasher", title: "Посудомоечная машина", power: 2, phases: 1, rating: 16, curve: "C", section: 2.5, protection: "rcd30", wet: false, dedicated: true, lineLimit: 0, loadKind: "power", leakPerLoad: 1.5 },
  { key: "floor", title: "Тёплый пол", power: 1.5, phases: 1, rating: 16, curve: "C", section: 2.5, protection: "rcd30", wet: false, dedicated: true, lineLimit: 0, loadKind: "power", leakPerLoad: 1 },
  { key: "ac", title: "Кондиционер", power: 2.5, phases: 1, rating: 16, curve: "C", section: 2.5, protection: "rcd30", wet: false, dedicated: true, lineLimit: 0, loadKind: "power", leakPerLoad: 1 },
  { key: "motor", title: "Насос, вентилятор, двигатель", power: 1.1, phases: 1, rating: 16, curve: "D", section: 2.5, protection: "none", wet: false, dedicated: true, lineLimit: 0, loadKind: "power", leakPerLoad: 0.5 },
  { key: "lowcurrent", title: "Слаботочный шкаф, СКУД, видео", power: 0.5, phases: 1, rating: 10, curve: "C", section: 1.5, protection: "none", wet: false, dedicated: true, lineLimit: 0, loadKind: "other", leakPerLoad: 0.5 },
  { key: "other", title: "Другое", power: 1, phases: 1, rating: 16, curve: "C", section: 2.5, protection: "rcd30", wet: false, dedicated: true, lineLimit: 0, loadKind: "other", leakPerLoad: 0 },
]

export function catalogItem(key: string): CatalogItem {
  return LOAD_CATALOG.find((item) => item.key === key) ?? LOAD_CATALOG[LOAD_CATALOG.length - 1]
}
