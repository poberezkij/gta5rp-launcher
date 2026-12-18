export function swipeStep(dx, dy) {
  return Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.5 ? -Math.sign(dx) : 0
}

// Keep the nearest copy of each card on the track. A card changes ends only offscreen.
export function bannerSlot(card, center, size) {
  const delta = card - center
  return delta - Math.floor((delta + size / 2) / size) * size
}

export function recordFailure(previous, entry) {
  const match = previous.find((item) => {
    const age = Date.parse(entry.date) - Date.parse(item?.date)
    return age >= 0 && age < 1800000 &&
      item.source === entry.source && item.title === entry.title && item.desc === entry.desc
  })
  const count = match && Number.isSafeInteger(match.count) ? match.count : match ? 1 : 0
  return [{ ...entry, count: count + 1 }, ...previous.filter((e) => e && e !== match)].slice(0, 5)
}
