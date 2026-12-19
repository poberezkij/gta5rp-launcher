import test from 'node:test'
import assert from 'node:assert/strict'
import { launchChecks, launchView } from '../ui/domain/launch.js'
import { transferLabel } from '../ui/domain/updateHistory.js'
import { remedy } from '../ui/domain/remedies.js'

test('File checks respect the launch method and preserve the selected edition', () => {
  const local = { rage: true, official: false }
  const game = { edition: 'Enhanced' }
  assert.equal(launchChecks(local, true, game)[0].file, 'Enhanced')
  const missing = (s, direct, g) => launchChecks(s, direct, g)
    .filter(x => x.required && !x.ok).map(x => x.command)
  assert.deepEqual(missing(local, true, game), [])
  assert.deepEqual(missing(local, false, game), ['choose'])
  assert.deepEqual(missing({ official: true }, false), [])
  assert.deepEqual(missing({}, true), ['pickGame', 'pickRage'])
})

test('Official mode blocks duplicate launches and lets the user focus RAGE MP', () => {
  for (const key of ['officialStarting', 'officialRunning']) {
    assert.equal(launchView({ official: true, [key]: true }, false).disabled, true)
  }
  assert.equal(launchView({ official: true, rageRunning: true }, false).action, 'Открыть RAGE MP')
  assert.equal(launchView({ official: true }, false).phase, 'ready')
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
  assert.equal(remedy('Укажите GTA5RPLauncher.exe', 'launch').at(-1), 'choose')
  assert.equal(remedy('GTA V уже запущена', 'launch').at(-1), 'close')
})
