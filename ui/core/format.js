const clean = (t) => t.replace(/\p{Extended_Pictographic}|\ufe0f/gu, '').trim()
const stamp = (s) =>
  new Date(s.includes('T') ? s : s.slice(0, 10) + 'T12:00').toLocaleDateString('ru', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
const num = (n) => n.toLocaleString('ru').replace(/\s/g, ' ')

export { clean, num, stamp }
