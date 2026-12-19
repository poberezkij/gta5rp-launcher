import { glyphs } from '../../../ui/icons.js'
import { brands } from '../../../ui/brands.js'

export function drawGlyph(el: HTMLElement, name: string) {
  el.setAttribute('aria-hidden', 'true')
  el.dataset.glyph = name
  if (Object.hasOwn(brands, name)) {
    el.innerHTML = '<svg focusable="false" viewBox="0 0 24 24" fill="currentColor"><path d="' + (brands as Record<string, string>)[name] + '"/></svg>'
    return el
  }
  el.innerHTML =
    '<svg focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    ((glyphs as Record<string, string>)[name] || glyphs.info) +
    '</svg>'
  return el
}

export function icon(name: string) {
  return drawGlyph(document.createElement('i'), name)
}
