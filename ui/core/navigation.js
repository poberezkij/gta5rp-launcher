function settings() {
  navigate('settings')
}
const pages = ['home', 'servers', 'news', 'profile', 'updates', 'settings']
function toggle(value) {
  navigate(value ? 'servers' : 'home')
}
let navigate, render
function bindNavigation(handlers) {
  navigate = handlers.navigate
  render = handlers.render
}

export { bindNavigation, navigate, pages, render, settings, toggle }
