import test from 'node:test'
import assert from 'node:assert/strict'
import { remedy } from '../ui/domain/remedies.js'

test('Failure actions are scoped to the cause and never execute arbitrary commands', () => {
  for (const [text, source, cmd] of [
    ['GTA V или RAGE MP уже запущены', '', 'close'],
    ['Не удалось обновить адрес сервера', '', 'refresh'],
    ['Изменился установщик RAGE MP. Проверьте обновления лаунчера.', 'launch', 'history'],
    ['Сервер загрузки RAGE MP недоступен.', 'launch', 'close'],
    ['Windows не запустила установщик RAGE MP', 'launch', 'settings'],
    ['Укажите ragemp_v.exe', '', 'pickRage'],
    ['Файлы выбранной версии GTA V не найдены', '', 'pickGame'],
    ['RAGE MP не запустился', 'timeout', 'settings'],
    ['Ошибка соединения', 'install', 'history'],
    ['server:foo', 'install:0', 'settings'],
  ])
    assert.equal(remedy(text, source).at(-1), cmd)
})
