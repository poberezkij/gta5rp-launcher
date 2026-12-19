import test from 'node:test'
import assert from 'node:assert/strict'
import { codeOf, matches, ordered, remaining, validPage, eventName } from '../ui/domain/roster.js'
import { divisionOf, divisions, inGroup, markerFor } from '../ui/domain/factions.js'
import { adminProfile, projectTeam } from '../ui/domain/team.js'

const now = Date.parse('2026-12-19T20:45:00Z')
const leader = {
  server:'mirror', position_code:'fib', title:'Federal Investigation Bureau', kind:'state',
  nickname:'Test_Player', status:'listed', term_number:1, points:0, term_days:31,
  observed_at:'2026-12-19T20:30:00+00:00', appointed_on:'2026-11-20',
  source_url:'https://forum.gta5rp.com/threads/spisok-liderov-fraktsii.3424001/post-10107585',
  stale:false, needs_review:false, estimated_boundary:'2026-12-21',
}
const page = (...items) => ({items,count:items.length,next_offset:null})
test('Hub data stays scoped to a known world and source', () => {
  assert.equal(codeOf('Mirror'), 'mirror')
  assert.equal(codeOf('Eclipse?'), undefined)
  assert.ok(validPage(page(leader),'mirror','leaders'))
  assert.ok(validPage(page(),'mirror','leaders'))
  assert.ok(!validPage(page(leader),'eclipse','leaders'))
  assert.ok(!validPage(page(leader,leader),'mirror','leaders'))
  for (const change of [{source_url:'https://example.net/'}, {term_number:-1}, {appointed_on:'2026-02-31'},
      {stale:undefined},{position_code:'toString'},{nickname:{}},{kind:'other'}])
    assert.ok(!validPage(page({...leader,...change}),'mirror','leaders'))
  const update = {...leader,id:'discord:1',source:'discord',event:'removal',status:'announcement',
    source_url:'https://discord.com/channels/1/2/3',nickname:null}
  assert.ok(validPage(page(update),'mirror','leaders/history'))
  assert.ok(!validPage(page({...update,source:'forum'}),'mirror','leaders/history'))
  assert.equal(eventName(update),'Снятие')
  assert.equal(eventName({event:'unlisted',status:'unlisted'}),'Не указан')
})
test('Countdown follows Moscow midnight and hides stale, expired or unconfirmed dates', () => {
  assert.equal(remaining(leader,now,false),2)
  assert.equal(remaining(leader,Date.parse('2026-12-19T21:00:00Z'),false),1)
  assert.equal(remaining(leader,now,true),null)
  for (const change of [{needs_review:true},{term_number:2},{term_number:null},{status:'recruiting'},
      {kind:'office'},{stale:true},{observed_at:'2026-12-19T18:44:00Z'},{estimated_boundary:null},
      {estimated_boundary:'2026-12-22'},{appointed_on:null}])
    assert.equal(remaining({...leader,...change},now,false),null)
  assert.equal(remaining({...leader,observed_at:'2026-12-20T20:59:00Z'},Date.parse('2026-12-20T21:00:00Z'),false),null)
})
test('Roster search accepts abbreviation, name and faction type', () => {
  for (const s of ['fib',' test player ','TeST_PlaYER','Federal']) assert.ok(matches(leader,'state',s))
  assert.ok(!matches(leader,'gang','fib'))
  const gov = {...leader,kind:'governor',title:'Губернатор',position_code:'gov'}
  assert.equal(ordered([leader,gov])[0],gov)
  assert.ok(matches(gov,'state','Губер'))
})
test('Roster and historical positions use the same hierarchy even after a faction disappears', () => {
  const expected = {
    civil: ['gov','wn','ems'], force: ['fib','lspd','lssd','ng','saspa'],
    office: ['prosecutor','justice_dept','judiciary','chief_justice','justice_minister'],
    gang: ['esb','fam','mg','bsg','lsv'], mafia: ['rm','im','am','mm','ym'],
  }
  for (const [group, codes] of Object.entries(expected)) for (const position_code of codes) {
    const row = { position_code }
    assert.equal(divisionOf(row), group)
    assert.ok(inGroup(row, group))
    assert.ok(inGroup(row, 'all'))
    const state = !['gang','mafia'].includes(group)
    assert.equal(inGroup(row,'state'), state)
    assert.equal(inGroup(row,'crime'), !state)
    assert.equal(!!markerFor(position_code), group !== 'office')
  }
  const rows = Object.values(expected).flat().reverse().map(position_code => ({position_code, title:position_code}))
  assert.deepEqual([...new Set(ordered(rows).map(divisionOf))], Object.keys(divisions))
  assert.ok(matches({position_code:'esb'},'crime','банды'))
  assert.ok(!matches(leader,'civil','fib'))
})
test('Wiki marker grid uses the correct sheets and distinct faction tints', () => {
  assert.deepEqual(markerFor('saspa'), {sheet:2, column:10, row:12, tint:'#436efe'})
  assert.deepEqual(markerFor('gov'), {sheet:1, column:15, row:11, tint:undefined})
  assert.equal(markerFor('constructor'),null)
  assert.equal(markerFor('unknown'),null)
  const marks = Object.values(divisions).flatMap(d => d.codes.map(markerFor)).filter(Boolean)
  assert.equal(marks.length,18)
  assert.equal(new Set(marks.map(mark => JSON.stringify(mark))).size,18)
})
test('Discord accounts match the server, exact name and role together', () => {
  const mirror = { server:'mirror', role:'head', nickname:'John Legion' }
  assert.equal(adminProfile(mirror),'279239113012674561')
  assert.equal(adminProfile({...mirror,role:'deputy',nickname:'Dmitriy Zeze'}),'406553847730012161')
  for (const change of [{role:'deputy'},{server:'blaine'},{nickname:'New Head'}])
    assert.equal(adminProfile({...mirror,...change}),null)
  const ids = projectTeam.flatMap(group => group.members.map(([,id]) => id))
  assert.equal(new Set(ids).size,3)
  assert.ok(ids.every(id => typeof id === 'string' && /^\d{18}$/.test(id)))
})
test('Concurrent reads coalesce and offline cache cannot supply another server', async () => {
  const snapshot = {window:globalThis.window,localStorage:globalThis.localStorage}
  try {
    let calls = 0
    const cache = new Map()
    globalThis.localStorage = {getItem:k=>cache.get(k),setItem:(k,v)=>cache.set(k,v)}
    globalThis.window = {__TAURI__:{core:{invoke:async () => {
      if (++calls > 1) throw Error('offline')
      return page(leader)
    }}}}
    const {readRoster} = await import('../ui/core/roster.js')
    const get = () => readRoster('mirror','leaders',0,true)
    await Promise.all([get(),get()])
    assert.equal(calls,1)
    assert.equal((await get()).cached,true)
    cache.set('hub.v1.eclipse.leaders',cache.get('hub.v1.mirror.leaders'))
    assert.equal((await readRoster('eclipse','leaders')).error,true)
  } finally { Object.assign(globalThis,snapshot) }
})
