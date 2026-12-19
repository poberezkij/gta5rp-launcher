import { runtime } from './runtime.js'
function settings() {
  navigate('settings')
}
const pages = ['home', 'servers', 'news', 'profile', 'updates', 'settings']
function toggle(value) {
  navigate(value ? 'servers' : 'home')
}
const navigate = value => runtime.navigate(value)
const render = (chromeOnly = false) => runtime.render(chromeOnly)
export { navigate, pages, render, settings, toggle }
