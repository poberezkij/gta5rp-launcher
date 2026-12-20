import test from 'node:test'
import assert from 'node:assert/strict'
import { remedy } from '../ui/domain/remedies.ts'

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

test('A missing selection never masquerades as a lost connection', () => {
  const [code, , advice, , action] = remedy('Выбранный сервер отсутствует в свежем списке GTA5RP.', 'launch')
  assert.equal(code, 'NET-02')
  assert.match(advice, /выбор сохранён/i)
  assert.equal(action, 'refresh')
})

test('Current timeout cannot focus a missing client, old explicit notices remain usable', () => {
  const timeout = 'Уже 90 секунд нет активного клиента RAGE MP. Проверьте вход в игровой магазин и пути к игре.'
  const [code, , advice, , action] = remedy(timeout, 'timeout')
  assert.equal(code, 'GTA-02')
  assert.match(advice, /Проверка запуска/)
  assert.equal(action, 'settings')
  assert.equal(remedy('Проверьте окно RAGE MP', 'timeout').at(-1), 'focusRage')
  assert.equal(remedy(timeout, 'timeout').at(-1), 'settings')
})

test('Known native launch failures offer relevant actions and cannot retry automatically', () => {
  for (const [message, code, action] of [
    ['Обновление RAGE MP уже запущено', 'RAGE-02', 'close'],
    ['Идёт запуск клиента', 'RAGE-02', 'close'],
    ['GTA V уже запущена. Переключитесь в окно игры.', 'RAGE-02', 'close'],
    ['Не удалось получить состояние игры', 'GTA-04', 'settings'],
    ['Не удалось полностью восстановить настройки RAGE MP', 'RAGE-08', 'settings'],
    ['Локальный updater.exe не прошёл проверку', 'RAGE-07', 'pickRage'],
    ['Файлы RAGE MP изменились.', 'RAGE-07', 'pickRage'],
    ['Сервер загрузки RAGE MP недоступен. Проверьте соединение и повторите попытку.', 'RAGE-04', 'close'],
    ['Сервер недоступен. Обновите список.', 'NET-01', 'refresh'],
    ['Файлы выбранной версии GTA V не найдены.', 'GTA-01', 'pickGame'],
  ]) {
    const result = remedy(message, 'launch')
    assert.equal(result[0], code, message)
    assert.equal(result[4], action, message)
    assert.deepEqual(remedy(message, 'launch'), result)
  }
})

test('Update failures distinguish runtimes, busy launch, rollback and integrity', () => {
  const failure = message => remedy(message, 'install')
  assert.match(failure('Недостаточно места для распаковки в LocalAppData.')[2], /LOCALAPPDATA/)
  assert.doesNotMatch(failure('Недостаточно места для обновления в папке лаунчера.')[2], /LOCALAPPDATA/)
  assert.equal(failure('Дождитесь завершения запуска игры.')[0], 'UPD-06')
  assert.equal(failure('Предыдущий подписанный выпуск не найден')[0], 'UPD-07')
  assert.equal(failure('Подпись релиза не подтверждена')[0], 'UPD-04')
  assert.equal(failure('Ошибка проверки установленного файла')[0], 'UPD-04')
  assert.equal(failure('Обновление не удалось. Восстановлена предыдущая версия лаунчера.')[0], 'UPD-03')
  assert.equal(failure('Не удалось создать резервную ссылку.')[0], 'UPD-05')
})

test('Invalid saved notices do not invoke coercion or invent commands', () => {
  for (const raw of [null, 42, true, [], { toString() { throw Error('coerced') } }]) {
    const result = remedy(raw, { source: 'install' })
    assert.equal(result[0], 'APP-01')
    assert.equal(result[4], 'settings')
  }
})
