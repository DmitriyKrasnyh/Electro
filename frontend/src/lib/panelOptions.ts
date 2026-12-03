import type { Panel } from "../types"

// Настройки автосборки щита: вводные устройства, группировка линий и шаблон расчёта.
// Хранятся в panels.options (jsonb). Чего нет в записи, берётся по умолчанию.

export type Grouping = "rooms" | "max" | "1" | "2" | "3" | "4" | "5"
export type GroupCategory = "sockets" | "lighting" | "ac" | "floor"
export type TemplateKey = "minimal" | "simple" | "realistic" | "max"

export interface PanelOptions {
  // Вводные устройства
  loadSwitch: boolean // выключатель нагрузки перед вводом
  ats: "" | "common_n" | "phase_n" // реверсивный переключатель: с общей нейтралью или фазы + нейтраль
  meter: boolean // счётчик
  inputBreaker: boolean // вводной автомат
  inputPoles: "3P" | "3P+N" // для трёхфазного щита
  relay: "" | "single" | "three" | "one3" // реле напряжения: одно (1 фаза), три однофазных, одно трёхфазное
  spd: boolean // УЗИП класса II
  fireRcd: boolean // противопожарное УЗО (300 мА)
  afdd: boolean // УЗДП (УЗИс)
  contactor: boolean // контактор — мастер-выключатель для отмеченных потребителей
  essential: boolean // неотключаемая группа
  crossblock: "" | "7" | "11" | "15" // кросс-модуль: зажимов
  dinSocket: boolean // розетка на DIN-рейку
  // Группировка линий: сколько автоматов на категорию
  grouping: Record<GroupCategory, Grouping>
  perFloor: boolean // не смешивать этажи на одном автомате
  floorRcd: boolean // отдельные УЗО для каждого этажа
  // Шаблон расчёта
  template: TemplateKey
  rcboEverywhere: boolean // дифавтомат на каждую защищённую линию вместо групп УЗО
}

export const DEFAULT_OPTIONS: PanelOptions = {
  loadSwitch: false,
  ats: "",
  meter: false,
  inputBreaker: true,
  inputPoles: "3P",
  relay: "single",
  spd: true,
  fireRcd: false,
  afdd: false,
  contactor: false,
  essential: false,
  crossblock: "",
  dinSocket: false,
  grouping: { sockets: "2", lighting: "2", ac: "1", floor: "1" },
  perFloor: false,
  floorRcd: false,
  template: "realistic",
  rcboEverywhere: false,
}

export function panelOptions(panel: Pick<Panel, "options">): PanelOptions {
  const saved = (panel.options ?? {}) as Partial<PanelOptions>
  return {
    ...DEFAULT_OPTIONS,
    ...saved,
    grouping: { ...DEFAULT_OPTIONS.grouping, ...(saved.grouping ?? {}) },
  }
}

// Шаблоны расчёта: какую нагрузку брать для расчёта и ставить ли 10 мА во влажных зонах.
export const TEMPLATES: { value: TemplateKey; title: string; note: string; loadFactor: number; wet10: boolean }[] = [
  { value: "minimal", title: "Минимальный", note: "30 мА везде, нагрузка вполовину", loadFactor: 0.5, wet10: false },
  { value: "simple", title: "Простой", note: "30 мА везде, полная нагрузка", loadFactor: 1, wet10: false },
  { value: "realistic", title: "Реалистичный", note: "10 мА во влажных зонах, нагрузка вполовину", loadFactor: 0.5, wet10: true },
  { value: "max", title: "Максимальная безопасность", note: "10 мА во влажных зонах, полная нагрузка", loadFactor: 1, wet10: true },
]

export function template(key: TemplateKey) {
  return TEMPLATES.find((item) => item.value === key) ?? TEMPLATES[2]
}

export const GROUP_LABELS: Record<GroupCategory, string> = {
  sockets: "Розетки",
  lighting: "Освещение",
  ac: "Кондиционеры",
  floor: "Тёплые полы",
}

export const GROUPING_OPTIONS: { value: Grouping; title: string }[] = [
  { value: "rooms", title: "по комнатам" },
  { value: "max", title: "каждой линии свой" },
  { value: "1", title: "1" },
  { value: "2", title: "2" },
  { value: "3", title: "3" },
  { value: "4", title: "4" },
  { value: "5", title: "5" },
]

export const RAIL_WIDTHS = [12, 16, 18, 24]
