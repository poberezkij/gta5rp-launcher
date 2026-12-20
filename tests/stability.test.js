import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { prepareStorage, onStorageFailure, savePreference } from '../src/core/storage.ts'
import { portalRetries } from '../src/domain/portalStatus.ts'
import { applyPreferences, setAfterLaunch, migratedEntries, importedSettings } from '../src/domain/preferences.ts'

test('denied WebView getter and reads allow temporary settings but not acknowledgements', () => {
  const denied = () => { throw new DOMException('Denied','SecurityError') }
  for (const get of [denied, () => ({ getItem:denied })]) {
    const scope = Object.defineProperty({},'localStorage',{configurable:true,get})
    assert.equal(prepareStorage(scope),false)
    const disk = scope.localStorage
    disk.tray = true
    assert.deepEqual(Object.keys(disk),['tray'])
    assert.equal(disk.getItem('tray'),'true')
    disk.removeItem('tray')
    assert.equal(disk.getItem('tray'),null)
    let warned = false
    onStorageFailure(() => { warned = true })
    assert.equal(warned,true)
    assert.equal(savePreference('directNoticeV1','updater'),false)
  }
})

test('a failed import rolls back changed settings and reports a rollback failure separately', () => {
  for (const failRollback of [false,true]) {
    const state = { onClose:'exit',motion:'true' }
    const storage = {
      getItem: k => state[k],
      setItem(k,v) {
        if (k === 'motion' || (failRollback && v === 'exit')) throw Error()
        state[k] = v
      },
    }
    const failure = applyPreferences(storage,{onClose:'tray',motion:'false'})
    assert.match(failure,failRollback ? /часть/ : /не изменены/)
    assert.equal(state.onClose,failRollback ? 'tray' : 'exit')
  }
  const store = {minimize:'false',tray:'true',removeItem() { throw Error() }}
  assert.match(setAfterLaunch(store,'tray'),/часть/)
  assert.equal(importedSettings({minimize:'true',tray:'true'},false).afterLaunch,'tray')
})

test('migration has explicit boundaries for server IDs and favorite count', () => {
  const favorites = n => JSON.stringify(Array.from({length:n},(_,i) => 'server'+i))
  assert.equal(migratedEntries({server:'server123456',favorites:favorites(64)}).length,2)
  assert.deepEqual(migratedEntries({lastServer:'server1234567',favorites:favorites(65)}),[])
})

test('IPC errors, lost responses and visibility changes cannot lock portal retries', () => {
  const previous = globalThis.setTimeout
  const clear = globalThis.clearTimeout
  const timers = new Map()
  globalThis.setTimeout = (fn,ms) => { timers.set(fn,ms);return fn }
  globalThis.clearTimeout = id => timers.delete(id)
  try {
    for (const [command,success] of [['refresh',{list:[]}],['projects',{project:[]}],['devRefresh',{patches:[]}]]) {
      const sent = []
      let hidden = false
      const observe = portalRetries(c => sent.push(c), () => hidden)
      observe({command,error:'ipc'})
      observe.resume()
      const stale = [...timers.keys()][0]
      observe({command,error:'ipc'})
      hidden = true
      observe.resume()
      hidden = false
      observe.resume()
      stale()
      const current = [...timers.keys()][0]
      assert.equal(timers.get(current),30000)
      current()
      observe.resume()
      assert.deepEqual(sent,[command,command,command])
      observe(success)
      observe.resume()
      assert.equal(timers.size,0)
      assert.equal(sent.length,3)
    }
  } finally { globalThis.setTimeout = previous; globalThis.clearTimeout = clear }
})

test('retired network features are absent from the shipped runtime', () => {
  for (const file of ['src-tauri/Cargo.lock','src-tauri/src/lib.rs','ui/index.html','src/features/profile/controller.ts','src/features/settings/controller.ts','src/app/main.ts','src/app/start.ts']) {
    const text = readFileSync(new URL('../'+file,import.meta.url),'utf8')
    assert.doesNotMatch(text,/\bsentry\b|hubAccount|reportsOn|\/v1\/accounts\/|cdn\.discordapp\.com|mod account;|mod reporting;/i)
  }
})
