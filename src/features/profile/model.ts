export interface Server {
  id: string
  name: string
  online: string
  badge: () => HTMLElement
}

export interface ProfileModel {
  current?: Server
  favorites: Server[]
  waiting: boolean
  status: string
  edition: string
  rage: string
  icon: (name: string) => HTMLElement
  openSettings: () => void
  openServers: () => void
  documents: () => void
  cabinet: () => void
  select: (id: string) => void
  move: (id: string, adjacent: string) => void
}
