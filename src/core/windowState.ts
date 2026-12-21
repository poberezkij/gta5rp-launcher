import type { Page } from '../app/frame.ts'

interface WindowState {
  page: Page
  inTray: boolean
  duplicate: boolean
}

const data: WindowState = { page: 'home', inTray: false, duplicate: false }
export const windowState: Readonly<WindowState> = data

export function selectPage(page: Page) {
  data.page = page
}

export function setInTray(hidden: boolean) {
  data.inTray = hidden
}

export function recordDuplicateNotice(shown: boolean) {
  data.duplicate = shown
}
