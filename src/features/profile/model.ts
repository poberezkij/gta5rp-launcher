export interface Server {
  id: string
  name: string
  online: string
  icon?: string
}

export interface ProfileModel {
  current?: Server
  favorites: Server[]
  empty: 'empty' | 'loading' | 'missing' | 'offline'
  status: string
  edition: string
  rage: string
  retry: () => void
  openSettings: () => void
  openServers: () => void
  documents: () => void
  cabinet: () => void
  select: (id: string) => void
  move: (id: string, adjacent: string) => void
}
