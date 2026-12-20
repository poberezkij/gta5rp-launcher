import test from 'node:test'
import assert from 'node:assert/strict'
import { base, encode, migrateTheme, presets } from '../src/domain/themes.ts'
import { importedSettings, repairPreferences } from '../src/domain/preferences.ts'
import { readFileSync } from 'node:fs'
import { launchView } from '../src/domain/launch.ts'
import { sharedProbe } from '../src/domain/probes.ts'

function storageOf(data) {
  return {
    getItem: key => data[key] ?? null,
    setItem: (key, value) => { data[key] = value },
    removeItem: key => { delete data[key] },
    get length() { return Object.keys(data).length },
    key: index => Object.keys(data)[index],
  }
}

test('All 12 palettes from 0.8.49 migrate once without changing game data or consent', () => {
  assert.deepEqual(presets.map(p => p.id), ['original','oled','white'])
  const backgrounds = ['#101114','#000000','#0c151e','#0d1917','#151220','#20131b',
    '#0b1121','#1b1012','#12170f','#191611','#141415','#f7f5ef']
  const profile = {
    server:'server7', 'gameFor.server7':'Enhanced', edition:'Legacy', scale:'110',
    favorites:'["server7","server2"]', watchSlots:'["server4"]', newsSubscriptions:'old',
    playHistory:'history', directNoticeV1:'accepted', reportOfferV3:'off', gamePath:'C:\\Games',
  }
  for (const bg of backgrounds) {
    const light = bg === '#f7f5ef'
    const old = { scheme: light ? 'light' : 'dark',
      [light ? 'themeLight' : 'themeDark']: encode({...base(light),bg,radius:7}) }
    const copy = {...profile,...old}
    const storage = storageOf(copy)
    const expected = light ? 'white' : bg === '#000000' ? 'oled' : 'original'
    assert.equal(migrateTheme(storage, false), expected)
    assert.equal(importedSettings(old, false).skin, expected)
    assert.deepEqual(repairPreferences(storage), [])
    assert.deepEqual(JSON.parse(copy.appearanceBefore852),old)
    for (const [k,v] of Object.entries(profile)) assert.equal(copy[k],v)
    copy.skin = 'white'
    assert.equal(migrateTheme(storage,false),'white')
    assert.deepEqual(JSON.parse(copy.appearanceBefore852),old)
  }
})

test('Resolve system colours once, handle damaged data and reject private settings in imports', () => {
  const values = {scheme:'auto', themeDark:'broken'}
  const storage = storageOf(values)
  assert.equal(migrateTheme(storage,true),'white')
  assert.equal(migrateTheme(storage,false),'white')
  assert.deepEqual(repairPreferences(storage),['themeDark'])
  assert.equal(migrateTheme(storageOf({skin:'broken'}),false),'original')
  for (const invalid of [{skin:'random'}, {appearanceBefore852:'x'}, {reportOfferV3:'on'}, {server:'server3'}])
    assert.throws(() => importedSettings(invalid,false))
  assert.deepEqual(importedSettings({skin:'oled',scale:'120'},false),{skin:'oled',scale:'120'})
})

test('Ping requests share a flight per server, expire, and allow retry after a failure', async () => {
  let now = 0
  const calls = []
  const request = sharedProbe(async id => {
    calls.push(id)
    if (id === 'broken') throw Error('offline')
  }, () => now)
  const first = request('a')
  assert.equal(first,request('a'))
  await Promise.all([first,request('b')])
  now = 5000
  await request('a')
  now = 30000
  await request('a')
  await assert.rejects(request('broken'))
  await assert.rejects(request('broken'))
  assert.deepEqual(calls,['a','b','a','broken','broken'])
})

test('a full round uses three ping slots, deduplicates queued IDs and frees failed slots', async () => {
  let peak = 0, running = 0, completed = 0
  const probe = sharedProbe(async id => {
    peak = Math.max(peak, ++running)
    await new Promise(resolve => setImmediate(resolve))
    running--
    completed++
    if (id === '2') throw Error('unavailable')
  })
  const jobs = Array.from({ length: 8 }, (_, id) => probe(String(id)))
  assert.equal(probe('7'), jobs[7])
  const results = await Promise.allSettled(jobs)
  assert.equal(results.filter(r => r.status === 'rejected').length, 1)
  assert.deepEqual({ peak, running, completed }, { peak: 3, running: 0, completed: 8 })
})

test('Custom colours use a standard theme and their original values stay local', () => {
  const themeDark = encode({...base(false, '#abc123'),bg:'#112244',radius:19})
  const data = {themeDark,scheme:'dark'}
  assert.equal(migrateTheme(storageOf(data),false),'original')
  assert.equal(JSON.parse(data.appearanceBefore852).themeDark,themeDark)
  assert.deepEqual(importedSettings({themeDark},false),{skin:'original'})
})

test('News and Hub outages do not block an available game client', () => {
  const state = {news:[],projectNews:null,patches:null,releaseFailed:true,rage:true}
  assert.equal(launchView(state,{edition:'Enhanced'},true).phase,'ready')
  assert.equal(launchView({...state,offline:true},null,false).phase,'setup')
  assert.equal(launchView({...state,offline:true},{edition:'Legacy'},false).phase,'refresh')
})

test('Windows icon resources include square RGBA images for the tray and desktop', () => {
  const icon = readFileSync(new URL('../launcher.ico',import.meta.url))
  const source = readFileSync(new URL('../src-tauri/icons/star.png',import.meta.url))
  assert.equal(source.readUInt32BE(16),1024)
  assert.equal(source.readUInt32BE(20),1024)
  assert.equal(source[25],6)
  const sizes = []
  for (let i=0; i<icon.readUInt16LE(4); i++) {
    const pos = 6 + 16*i
    const width = icon[pos] || 256
    assert.equal(icon[pos],icon[pos+1])
    const offset = icon.readUInt32LE(pos+12)
    assert.equal(icon.readUInt32BE(offset),0x89504e47)
    assert.equal(icon.readUInt32BE(offset+16),width)
    assert.equal(icon.readUInt32BE(offset+20),width)
    assert.equal(icon[offset+25],6)
    sizes.push(width)
  }
  for (const size of [16,20,24,32,40,48,64,128,256]) assert.ok(sizes.includes(size))
})
