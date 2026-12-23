import { expect, it } from 'vitest'
import { entrySummary, gameTitle, groupPatch, releaseChanges, splitNumbers } from './archive'

it('separates the game summary from its topics and keeps numeric highlights intact', () => {
  const update = groupPatch('article42', ['Описание', 'Бонусы', '• Скидка 50%', 'Транспорт', '- Цена $1 250'])
  expect(update.intro).toBe('Описание')
  expect(update.count).toBe(2)
  expect(update.columns[0][0]?.icon).toBe('coins')
  expect(update.columns[1][0]?.items).toEqual(['Цена $1 250'])
  expect(splitNumbers('Цена $1 250 до 18:30')).toEqual(['Цена ', '$1 250', ' до ', '18:30', ''])
})

it('handles single-title Dev Blog updates, empty excerpts, and new versions', () => {
  const lines = ['Новые задания', '- Один', '- Два']
  const update = groupPatch('p-7', lines)
  expect(gameTitle({ id: 'p-7', title: 'Выпуск', lines, date: '2026-01-01' })).toBe('Новые задания')
  expect(update.blog).toBe(true)
  expect(update.topics[0]?.items).toEqual(['Один', 'Два'])
  expect(groupPatch('article42', []).rest).toContain('GTA5RP')
  expect(releaseChanges('Версия. Примечания\n## Исправлено\n- Ошибка').count).toBe(1)
})

it('hides Dev Blog heading markup while keeping issue numbers and row counts', () => {
  const title = '## Зимнее событие'
  const lines = ['Изменения', '- ' + title, '- Задание #42']
  const item = { id: 'p-8', title, lines, date: '2026-12-22' }
  expect(entrySummary(item).preview).toBe('Зимнее событие')
  expect(groupPatch(item.id, lines).topics[0]?.items).toEqual(['Зимнее событие', 'Задание #42'])
  expect(lines[1]).toBe('- ## Зимнее событие')
})

it('reuses summary data on return but recomputes when a new snapshot keeps the tag or ID', () => {
  const entry = { tag: 'v0.8.98', date: '2026-01-08', body: 'Версия. Примечания\n## Исправлено\n- Ошибка' }
  const first = entrySummary(entry)
  expect(entrySummary(entry)).toBe(first)
  expect(first.notes?.count).toBe(1)
  expect(entrySummary({ ...entry, body: entry.body + '\n- Ещё одна' }).notes?.count).toBe(2)
  const patch = { id: 'p-1', title: 'Игра', date: entry.date, lines: ['Зима', '- Снег'] }
  expect(entrySummary(patch).title).toBe('Зима')
  expect(entrySummary({ ...patch, lines: ['Зима', 'Другое'] }).title).toBe('Обновление GTA5RP')
})

it('retains the additional paragraphs of a fallback news article surrounding a list', () => {
  const update = groupPatch('article42', ['Введение', 'Подробнее', 'Зима', '- Снег', 'Доступно до января'])
  expect(update.intro).toBe('Введение')
  expect(update.rest).toBe('Подробнее')
  expect(update.topics[0]?.items).toEqual(['Снег Доступно до января'])
  expect(update.count).toBe(1)
})

it('retains the first list when release notes repeat a section heading', () => {
  const notes = releaseChanges('Описание\n## Исправлено\n- Один\n## Добавлено\n- Два\n## Исправлено\n- Три')
  expect(notes.count).toBe(3)
  expect(notes.groups['Исправлено']).toEqual(['Один', 'Три'])
})

it('matches collapsed and expanded release summaries without retaining the full groups in preview', () => {
  for (const body of [
    '', 'Коротко. Подробнее', '\n\nЗаголовок\nЕщё строка\n- Текст',
    'Описание. Подробнее\r\n## Исправлено\r\n- Один\r\n## Исправлено\r\n- Два\r\n',
    '## Добавлено\n- А\n## Изменено\n- Б\n## Добавлено\n- В',
    'Неизвестный формат\n## Другое\n- Текст\n## Исправлено\n- Правка',
  ]) {
    const { first, count } = releaseChanges(body)
    expect(entrySummary({ tag: 'v0.9.3', date: '2026-01-01', body }).notes).toEqual({ first, count })
  }
})
