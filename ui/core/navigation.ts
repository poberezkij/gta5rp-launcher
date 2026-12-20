import type { Page } from '../../src/app/frame.ts'
import { runtime } from './runtime.ts'
function settings() {
  navigate('settings')
}
const pages: Page[] = ['home', 'servers', 'news', 'profile', 'updates', 'settings']
function toggle(value: boolean) {
  navigate(value ? 'servers' : 'home')
}
const navigate = (value: Page) => runtime.navigate(value)
const render = (chromeOnly = false) => runtime.render(chromeOnly)
export { navigate, pages, render, settings, toggle }
