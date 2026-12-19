import test from 'node:test'
import assert from 'node:assert/strict'
import { codeOf, matches, ordered, remaining, validPage, eventName } from '../ui/domain/roster.js'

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
