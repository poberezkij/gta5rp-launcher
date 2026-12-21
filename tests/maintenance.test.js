import test from 'node:test'
import assert from 'node:assert/strict'
import { launchChecks, launchView } from '../src/domain/launch.ts'
import { transferLabel } from '../src/domain/updateHistory.ts'
import { remedy } from '../src/domain/remedies.ts'

test('Direct launch requires both game and RAGE MP, never the official launcher', () => {
  const local = { rage: true }
  const game = { edition: 'Enhanced' }
  const checks = launchChecks(local, game)
  assert.deepEqual(checks.map(x => x.name), ['GTA V', 'RAGE MP'])
  assert.equal(checks[0].file, 'Enhanced')
  assert.deepEqual(launchChecks({ ...local, official: true }, game), checks)
  const missing = (s, g) => launchChecks(s, g)
    .filter(x => !x.ok).map(x => x.command)
  assert.deepEqual(missing(local, game), [])
  assert.deepEqual(missing({ official: true }), ['pickGame', 'pickRage'])
  assert.deepEqual(missing({}, game), ['pickRage'])
})

test('running GTA takes priority over an installation signal', () => {
  const result = launchView({ runningEdition: 'Enhanced', rageInstalling: true }, {}, {}, true)
  assert.equal(result.phase, 'running')
  assert.equal(result.disabled, true)
})

test('Download status distinguishes progress, retries, repair and cancellation', () => {
  const s = { updateProgress: 50, updateBytes: 1572864, downloadSize: 3145728,
    updateSpeed: 128 * 1024, updateEta: 12, downloadSource: 'GitHub' }
  assert.equal(transferLabel(s).detail, '1,5 из 3,0 МБ · 128 КБ/с · ~12 с')
  assert.equal(transferLabel({ ...s, updatePhase: 'retry' }).detail, 'GitHub')
  assert.equal(transferLabel({ ...s, updatePhase: 'repair' }).text, 'Проверяем лаунчер…')
  assert.equal(transferLabel({ ...s, cancelling: true }).text, 'Отменяем…')
  assert.equal(transferLabel({ ...s, updatePhase: 'verify' }).detail, '')
})

test('Recovery guidance distinguishes signature, file, client and disk errors', () => {
  assert.equal(remedy('Не совпадает SHA-256', 'install')[0], 'UPD-04')
  assert.equal(remedy('Не удалось заменить файл лаунчера', 'install')[0], 'UPD-05')
  assert.equal(remedy('Недостаточно места', 'install')[0], 'UPD-02')
  assert.equal(remedy('Укажите ragemp_v.exe', 'launch').at(-1), 'pickRage')
  assert.equal(remedy('GTA V уже запущена', 'launch').at(-1), 'close')
})
