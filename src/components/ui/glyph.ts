import { glyphs } from '../../../ui/icons.ts'
import { brands } from '../../../ui/brands.ts'

// Only static, local SVGs can become templates. Unknown names share the fallback.
const templates = new Map<string, Element>()

export function drawGlyph(el: HTMLElement, name: string) {
  el.setAttribute('aria-hidden', 'true')
  el.dataset.glyph = name
  const brand = Object.hasOwn(brands, name)
  const key = brand || Object.hasOwn(glyphs, name) ? name : 'info'
  let svg = templates.get(key)
  if (!svg) {
    const template = document.createElement('template')
    template.innerHTML = brand
      ? '<svg focusable="false" viewBox="0 0 24 24" fill="currentColor"><path d="' + (brands as Record<string, string>)[key] + '"/></svg>'
      : '<svg focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
        (glyphs as Record<string, string>)[key] + '</svg>'
    svg = template.content.firstElementChild!
    templates.set(key, svg)
  }
  el.replaceChildren(svg.cloneNode(true))
  return el
}

export function icon(name: string) {
  return drawGlyph(document.createElement('i'), name)
}
