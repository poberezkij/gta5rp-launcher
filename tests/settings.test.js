import test from 'node:test'
import assert from 'node:assert/strict'
import { afterLaunch, migratedEntries, setAfterLaunch, settingsClicks, validPreference } from '../ui/domain/preferences.js'

test('legacy migration permits old preferences but leaves local identity and consent behind', () => {
  const input = {
    edition:'Legacy', server:'server26', favorites:'["server26"]', launchMode:'official',
    readItems:'{}', scale:'-1', lastServer:'x', developerSettings:'true', failures:'[]',
    reportOfferV3:'yes', directNoticeV1:'yes', hideStats:'false', session:'test',
  }
  assert.deepEqual(Object.fromEntries(migratedEntries(input)), {
    edition:'Legacy', server:'server26', favorites:'["server26"]', launchMode:'official',
  })
})

test('only five quick clicks on the same settings target open developer tools', () => {
  const click = settingsClicks()
  const four = (target, time) => {
    for (let i = 0; i < 4; i++) assert.equal(click(target, time + i * 100), false)
  }
  four('settings', 0)
  four('settings', 3100)
  assert.equal(click(null, 3500), false)
  four('settings', 3550)
  four('title', 4000)
  assert.equal(click('title', 4400), true)
  four('settings', 4500)
  assert.equal(click('settings', 4900), true)
  assert.equal(click('settings', 4950), false)
  assert.equal(validPreference('developerSettings', 'true'), false)
})

test('one after-launch choice preserves legacy behavior and is independent of closing the window', () => {
  const storage = { onClose: 'tray', tray: 'true' }
  assert.equal(afterLaunch(storage), 'open')
  storage.minimize = 'true'
  assert.equal(afterLaunch(storage), 'tray')
  for (const [mode, minimize, tray] of [
    ['min', 'true', 'false'], ['tray', 'true', 'true'], ['open', 'false', 'false'],
  ]) {
    setAfterLaunch(storage, mode)
    assert.deepEqual(storage, { onClose: 'tray', minimize, tray })
    assert.equal(afterLaunch(storage), mode)
  }
})
