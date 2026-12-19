const clean = (t) => t.replace(/\p{Extended_Pictographic}|\ufe0f/gu, '').trim()
let dates, numbers
function stamp(s) {
  const date = new Date(s.includes('T') ? s : s.slice(0, 10) + 'T12:00')
  if (Number.isNaN(date.getTime())) return 'Invalid Date'
  dates ??= new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long', year: 'numeric' })
  return dates.format(date)
}
function num(n) {
  numbers ??= new Intl.NumberFormat('ru')
  return numbers.format(n).replace(/\s/g, ' ')
}

export { clean, num, stamp }
