const serverMarks: Record<string, string> = {
  mirror:
    '<path d="M12 3Q16 -1 20 3L22 5Q28 6 26 12Q30 16 26 20Q28 26 22 27L20 29Q16 33 12 29L10 27Q4 26 6 20Q2 16 6 12Q4 6 10 5Z"/><ellipse cx="16" cy="16" rx="8" ry="12" fill="#ad6424"/><ellipse cx="16" cy="16" rx="7" ry="11" fill="#83d7fa"/><path d="M10 14L18 6Q21 7 22 10L10 22ZM13 24L22 15V18L15 26Z" fill="#dcf7ff"/>',
  chiliad:
    '<path d="M1 27L11 9L14 14L20 3L31 27H23L20 22L17 27Z"/><path d="M20 3L14 14L18 12L20 15L22 12L25 14Z" fill="#ffdf88"/><path d="M4 27L11 15L8 27ZM13 27L20 16L16 27Z" fill="#b6630b"/>',
  blaine:
    '<path d="M24 8C16 -1 7 6 13 13S28 20 23 25S5 28 6 23S13 19 16 22" fill="none" stroke="#ffac0b" stroke-width="5" stroke-linecap="round"/><path d="M19 5Q23 3 28 7L30 12L23 13L19 9Z"/><circle cx="25" cy="8" r="1.25" fill="#512b08"/><path d="M28 12L29 16L26 18M29 16L31 17" stroke="#ffad15" stroke-width="1.4" fill="none"/>',
  downtown:
    '<path d="M3 29V8L17 3V29ZM19 29V12L29 15V29Z"/><path stroke="#905318" stroke-width="2" d="M8 11V25M12 10V25M23 18V25"/>',
  eclipse:
    '<circle cx="19" cy="16" r="12"/><path d="M13 3a13 13 0 0 0 0 26A16 16 0 0 1 13 3Z" fill="#ffc955"/>',
  rockford:
    '<path d="M1 12L8 5H24L31 12L16 28Z"/><path d="M2 12H30M13 5L10 12L16 28L22 12L19 5" stroke="#82420a" stroke-width="2" fill="none"/>',
  redwood: '<path d="M16 1L8 13H11L5 22H14V28H9V30H23V28H18V22H27L21 13H24Z"/>',
  murrieta:
    '<path d="M16 12C6 5 0 15 6 24Q10 31 16 29Q22 31 26 24C32 15 26 5 16 12ZM16 9Q18 1 28 2Q26 10 16 9ZM14 9Q5 9 4 2Q13 2 14 9Z"/>',
}
const marks = new Map<string, Element>()
export function drawBadge(badge: HTMLElement, item: { name: string; icon?: string | null }) {
  badge.className = 'serverBadge'
  badge.setAttribute('aria-hidden', 'true')
  const key = item.name.toLowerCase()
  if (Object.hasOwn(serverMarks, key)) {
    let svg = marks.get(key)
    if (!svg) {
      const template = document.createElement('template')
      template.innerHTML = '<svg viewBox="0 0 32 32" fill="#ffb410" xmlns="http://www.w3.org/2000/svg">' + serverMarks[key] + '</svg>'
      svg = template.content.firstElementChild!
      marks.set(key, svg)
    }
    badge.replaceChildren(svg.cloneNode(true))
    return
  }
  badge.textContent = item.name.slice(0, 1)
  if (item.icon && /^https:\/\/gta5rp\.com\/sidico\/\d+\.png(?:\?v=\d+)?$/.test(item.icon)) {
    const img = document.createElement('img')
    img.alt = ''
    img.referrerPolicy = 'no-referrer'
    img.onload = () => badge.replaceChildren(img)
    img.src = item.icon
    return () => { img.onload = null }
  }
  return undefined
}
