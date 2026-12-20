import { writable } from 'svelte/store'
import type { Server } from '../servers/model.ts'

export interface QuickServer extends Pick<Server, 'id' | 'name' | 'icon' | 'players' | 'max'> {
  favorite: boolean
  selected: boolean
  previous?: string
  load: { percent: number; level: string } | null
}
export interface Sidebar {
  rows: QuickServer[]
  choose: (id: string) => void
  latest?: { title: string; date: string; caption: string; open: () => void }
}
export const sidebar = writable<Sidebar>()
