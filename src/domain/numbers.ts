let numbers: Intl.NumberFormat | undefined

export function num(n: number) {
  numbers ??= new Intl.NumberFormat('ru')
  return numbers.format(n).replace(/\s/g, ' ')
}
