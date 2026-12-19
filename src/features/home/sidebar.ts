import { writable } from 'svelte/store'

export interface QuickServer {
  id: string
  name: string
  icon?: string
  favorite: boolean
  selected: boolean
  players: number
  max: number
  load: { percent: number; level: string } | null
}
export interface Sidebar {
  rows: QuickServer[]
  choose: (id: string) => void
  latest?: { title: string; date: string; caption: string; open: () => void }
}
export const sidebar = writable<Sidebar>()
