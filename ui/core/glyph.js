import { glyphs } from '../icons.js'
import { brands } from '../brands.js'

export function drawGlyph(el, name) {
  el.setAttribute('aria-hidden', 'true')
  el.dataset.glyph = name
  if (Object.hasOwn(brands, name)) {
    el.innerHTML = '<svg focusable="false" viewBox="0 0 24 24" fill="currentColor"><path d="' + brands[name] + '"/></svg>'
    return el
  }
  el.innerHTML =
    '<svg focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    (glyphs[name] || glyphs.info) +
    '</svg>'
  return el
}

export function icon(name) {
  return drawGlyph(document.createElement('i'), name)
}
