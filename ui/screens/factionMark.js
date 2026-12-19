import { node } from '../core/dom.js'
import { markerFor } from '../domain/factions.js'
import { shortName } from '../domain/roster.js'

const sheets = new Map()
const cell = 64

function readSheet(number) {
  if (!sheets.has(number)) {
    const source = new Image()
    source.src = 'http://covers.localhost/?src=wiki-map-' + number
    const ready = source.decode().then(() => {
      if (source.naturalWidth !== 16 * cell || source.naturalHeight !== 16 * cell)
        throw Error('Unexpected GTA5RP map grid')
      return source
    }).catch(() => {
      // Keep filtering responsive while offline. A later render can retry.
      setTimeout(() => sheets.delete(number), 30000)
      return null
    })
    sheets.set(number, ready)
  }
  return sheets.get(number)
}

function drawMark(image, { column, row, tint }) {
  const tile = node('canvas')
  tile.width = tile.height = cell
  const ctx = tile.getContext('2d')
  if (!ctx) return null
  const draw = () => ctx.drawImage(image, column * cell, row * cell, cell, cell, 0, 0, cell, cell)
  draw()
  if (tint) {
    // Match the wiki's multiply layer while preserving the original transparent outline.
    ctx.globalCompositeOperation = 'multiply'
    ctx.fillStyle = tint
    ctx.fillRect(0, 0, cell, cell)
    ctx.globalCompositeOperation = 'destination-in'
    draw()
  }
  return tile
}

export function factionMark(code) {
  const short = shortName(code)
  const badge = node('span', short, 'lifeMark')
  badge.setAttribute('aria-hidden', 'true')
  badge.title = short
  const marker = markerFor(code)
  if (marker) readSheet(marker.sheet).then(image => {
    if (!image || !badge.isConnected) return
    const tile = drawMark(image, marker)
    if (tile) badge.replaceChildren(tile)
  })
  return badge
}
