export interface Article {
  id: string
  title: string
  date: string
  image?: string | null
  large?: string | null
  video?: string | null
}

export interface Story {
  lines?: string[]
  video?: string
  moreVideos?: string[]
  truncated?: boolean
  cached: boolean
  loading: boolean
}

export interface ReaderModel {
  feed: string
  title: string
  issue: string
  unavailable: boolean
  items: Article[]
  selected?: string
  read: string[]
  preview: boolean
  select: (id: string) => Story
  retry: (id: string) => Story
  markRead: (id: string) => void
  open: (id: string) => void
  zoom: (image: HTMLImageElement, title: string) => void
}
