import type { Task } from "../types"

export type Asset = { file: string; title: string; taken_on?: string | null }
export type DocumentItem = Asset & { id: string; category: string; rooms: string[] }
export type Work = Pick<Task, "id" | "title" | "room" | "system">
export interface Snapshot {
  id?: string
  projects?: { id: string; name: string }[]
  organization?: string
  permissions?: { plans: boolean; documents: boolean; photos: boolean }
  name: string
  floors: { id: string; name: string; plan: string | null }[]
  rooms: { id: string; name: string; floor: string; level: string; x: number; y: number }[]
  works: Work[]
  photos: (Asset & { room: string | null; floor?: string | null })[]
  documents: DocumentItem[]
}

export function portalRooms(data: Snapshot) {
  return data.rooms.map((room) => ({
    ...room,
    works: data.works.filter((w) => w.room === room.id),
    photos: data.photos.filter((p) => p.room === room.id),
    documents: data.documents.filter((d) => d.rooms.includes(room.id)),
  }))
}
