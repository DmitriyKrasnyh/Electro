import type { GroupCategory } from "./panelOptions"
import type { LoadKind } from "../types"

// Каталог потребителей: типовая мощность и как защищать линию.
// Числа — распространённая практика для жилых и офисных помещений, их можно менять у каждого потребителя.

export interface CatalogItem {
  key: string
  title: string
  power: number // кВт по умолчанию
  phases: number
  rating: number // номинал автомата для линии
  curve: string
  section: number // мм², медь
  leak: number // уставка защиты от утечки: 30, 10 (влажная зона) или 0 — без УЗО
  wet: boolean // обычно во влажной зоне (ванная, санузел)
  category: GroupCategory | null // групповая линия (сколько автоматов — в настройках) или своя линия
  lineLimit: number // для групповых: наибольшая мощность одной линии, кВт
  loadKind: LoadKind // для подбора номинала
  leakPerLoad: number // естественная утечка самого прибора, мА (сверх 0,4 мА/А по ПУЭ)
}

const item = (fields: Partial<CatalogItem> & Pick<CatalogItem, "key" | "title" | "power" | "rating">): CatalogItem => ({
  phases: 1,
  curve: "C",
  section: fields.rating >= 32 ? 6 : fields.rating >= 25 ? 4 : fields.rating >= 16 ? 2.5 : 1.5,
  leak: 30,
  wet: false,
  category: null,
  lineLimit: 0,
  loadKind: "power",
  leakPerLoad: 1,
  ...fields,
})

export const LOAD_CATALOG: CatalogItem[] = [
  // Групповые линии
  item({ key: "sockets", title: "Розетки", power: 0.8, rating: 16, category: "sockets", lineLimit: 3.5, loadKind: "sockets", leakPerLoad: 0 }),
  item({ key: "wet_sockets", title: "Розетки мокрой зоны", power: 0.8, rating: 16, leak: 10, wet: true, category: "sockets", lineLimit: 3.5, loadKind: "sockets", leakPerLoad: 0 }),
  item({ key: "fridge", title: "Холодильник", power: 0.3, rating: 16, category: "sockets", lineLimit: 3.5, loadKind: "sockets", leakPerLoad: 0.5 }),
  item({ key: "lighting", title: "Освещение", power: 0.3, rating: 10, curve: "B", leak: 30, category: "lighting", lineLimit: 1.5, loadKind: "lighting", leakPerLoad: 0 }),
  item({ key: "ac", title: "Кондиционер", power: 1.5, rating: 16, category: "ac", lineLimit: 3.5 }),
  item({ key: "floor", title: "Тёплый пол", power: 1.5, rating: 16, category: "floor", lineLimit: 3.5 }),
  item({ key: "floor10", title: "Тёплый пол (10 мА)", power: 1.5, rating: 16, leak: 10, wet: true, category: "floor", lineLimit: 3.5 }),
  // Свои линии
  item({ key: "stove", title: "Варочная панель", power: 5.5, rating: 32 }),
  item({ key: "instant", title: "Проточный нагреватель", power: 6, rating: 32, leak: 10, wet: true }),
  item({ key: "oven", title: "Духовой шкаф", power: 3.5, rating: 16 }),
  item({ key: "boiler", title: "Водонагреватель накопительный", power: 2, rating: 16 }),
  item({ key: "washer", title: "Стиральная машина", power: 2, rating: 16, leak: 10, wet: true, leakPerLoad: 1.5 }),
  item({ key: "dryer", title: "Сушильная машина", power: 2, rating: 16, leak: 10, wet: true, leakPerLoad: 1.5 }),
  item({ key: "dishwasher", title: "Посудомоечная машина", power: 1.7, rating: 16, leak: 10, leakPerLoad: 1.5 }),
  item({ key: "motor", title: "Насос, вентилятор, двигатель", power: 1.1, rating: 16, curve: "D", leak: 0, leakPerLoad: 0.5 }),
  item({ key: "lowcurrent", title: "Слаботочный шкаф, СКУД, видео", power: 0.5, rating: 10, leak: 0, loadKind: "other", leakPerLoad: 0.5 }),
  item({ key: "other", title: "Другое", power: 1, rating: 16, loadKind: "other", leakPerLoad: 0 }),
  // Трёхфазные
  item({ key: "stove3", title: "Плита трёхфазная", power: 9, rating: 16, phases: 3 }),
  item({ key: "boiler3", title: "Котёл трёхфазный", power: 9, rating: 16, phases: 3 }),
  item({ key: "heater3", title: "Водонагреватель трёхфазный", power: 9, rating: 16, phases: 3 }),
  item({ key: "line3", title: "Трёхфазная линия", power: 5, rating: 16, phases: 3, loadKind: "other" }),
]

export function catalogItem(key: string): CatalogItem {
  return LOAD_CATALOG.find((entry) => entry.key === key) ?? LOAD_CATALOG.find((entry) => entry.key === "other")!
}

// Справочник: сколько обычно потребляют приборы. Подсказка при вводе мощности.
export const TYPICAL_POWER: { title: string; kw: string }[] = [
  { title: "Варочная панель", kw: "5–7,5" },
  { title: "Духовой шкаф", kw: "2–3,5" },
  { title: "Микроволновка, гриль", kw: "1–1,8" },
  { title: "Чайник, тостер, кофемашина", kw: "1–2,2" },
  { title: "Посудомоечная машина", kw: "1,5–2" },
  { title: "Стиральная, сушильная машина", kw: "1,5–2,5" },
  { title: "Холодильник, телевизор", kw: "0,1–0,3" },
  { title: "Кондиционер (сплит)", kw: "0,7–2,5" },
  { title: "Тёплый пол", kw: "0,12–0,2 на м²" },
  { title: "Водонагреватель накопительный", kw: "1,5–2,5" },
  { title: "Проточный нагреватель", kw: "5–8" },
  { title: "Фен, утюг, пылесос", kw: "1–2,2" },
  { title: "Компьютер, ноутбук", kw: "0,1–0,6" },
  { title: "Полотенцесушитель", kw: "0,3–1" },
]
