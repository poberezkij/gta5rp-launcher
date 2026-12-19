import test from 'node:test'
import assert from 'node:assert/strict'
import { agenda, advance, eventTitle, highlights, projectStories, quiet, recruitment,
  serverFeed, subscribed, validEntry } from '../ui/domain/bulletins.js'

const published_at = '2026-12-18T19:24:24.805000+00:00'
const starts_at = '2026-12-19T10:00:00+00:00'
const message = {id:'discord:1', source:'discord', source_url:'https://discord.com/channels/1/2/3',
  kind:'server', title:'Объявление', server:'blaine', published_at}
const event = {...message, id:'discord:1:0', kind:'interview', group_code:'gang', starts_at}
const prefs = {servers:['blaine'],types:['interview'],factions:['fam']}
const article = {id:'article141', title:'Полная статья', url:'https://gta5rp.com/news/a-1', date:published_at}
const site = {id:'project:141', title:article.title, source:'portal', source_url:article.url, server:null,
  kind:'project', published_at}
const now = Date.parse(published_at)

test('Only known endpoints, times, factions and sources can enter the feed or cache', () => {
  assert.ok(validEntry(message,'news'))
  assert.ok(validEntry(event,'events'))
  assert.ok(validEntry(site,'news'))
  assert.ok(validEntry({...event, topic_url:'https://forum.gta5rp.com/threads/abc.123/post-321'},'events'))
  for (const bad of [{topic_url:'https://forum.gta5rp.com/threads/abc.123/?redirect=x'},
    {source_url:'https://discord.com.evil/channels/1/2/3'},{server:'unknown'}, {group_code:'__proto__'},
    {position_code:'wow'},{kind:'constructor'},{starts_at:'13:00'}])
    assert.equal(validEntry({...event,...bad},'events'),false)
})

test('Canonical project links prefer the full portal reader over mirrors in any order', () => {
  const repost = {...message,kind:'project',server:null,primary_url:article.url}
  assert.deepEqual(projectStories([article],[repost,site]),[article])
  assert.deepEqual(projectStories([article],[repost]),[article])
  assert.equal(projectStories([],[repost,site])[0].bulletin,site)
  assert.equal(projectStories([],[repost,repost]).length,1)
})
test('One source can contain multiple signals, edits replace them and deletes erase them', () => {
  const changed = {...event,kind:'applications',deadline_at:starts_at,starts_at:null}
  assert.deepEqual(serverFeed([message],[event,event]),[event])
  assert.deepEqual(serverFeed([message],[changed]),[changed])
  assert.deepEqual(serverFeed([],[event]),[])
  assert.deepEqual(serverFeed([message],[]),[message])
  assert.deepEqual(serverFeed([message],[event,changed]),[event,changed])
})
test('Calendar ignores publication time, missing dates, deadlines and past appointments', () => {
  const later = {...event,starts_at:'2026-12-24T11:00:00Z',kind:'debate'}
  assert.deepEqual(agenda([later,{...event,starts_at:null}, {...event,kind:'applications'},
    {...event,starts_at:'2026-12-15T13:00Z'},event],now),[event,later])
  assert.deepEqual(agenda([event],Date.parse(starts_at)+1),[])
})
test('Applications expire, closures supersede and appointments remain scoped to one server', () => {
  const post = {...event,kind:'applications',deadline_at:starts_at,starts_at:null,position_code:'fam',group_code:null}
  assert.match(eventTitle(post,now),/Открыт/)
  assert.match(eventTitle(post,Date.parse(starts_at)),/истёк/)
  const closed = {...post,kind:'applications_closed',published_at:starts_at}
  const other = {...post,server:'mirror'}
  assert.deepEqual(recruitment([post,other,closed]),[closed,other])
  assert.deepEqual(recruitment([post,{...event,published_at:starts_at}]),[{...event,published_at:starts_at}])
  assert.deepEqual(recruitment([{...post,kind:'removal'}]),[])
})
test('Subscription respects server, faction and collective announcements', () => {
  assert.ok(subscribed(event,prefs))
  assert.ok(!subscribed({...event,server:'mirror'},prefs))
  assert.ok(!subscribed({...event,position_code:'lspd'},prefs))
  assert.ok(!subscribed({...event,group_code:'mafia'},prefs))
  assert.ok(!subscribed(message,prefs))
})
test('First pull is silent, no duplicates on edits, unsubscribing and deletions remove alerts', () => {
  const first = advance([event],prefs,null)
  assert.deepEqual(first.alerts,[])
  const next = {...event,id:'discord:2:0'}
  const second = advance([next,{...next,id:'discord:2:1'},event],prefs,first)
  assert.deepEqual(second.fresh,[next])
  assert.deepEqual(second.alerts,['discord:2'])
  assert.deepEqual(advance([{...next,starts_at:null}],prefs,second).fresh,[])
  assert.deepEqual(advance([next],{...prefs,servers:[]},second).alerts,[])
  assert.deepEqual(advance([],prefs,second).alerts,[])
})
test('Quiet hours use local time across midnight, digest caps new items at three', () => {
  const time = (h,m) => new Date(2026,1,1,h,m)
  const q = {quiet:true,from:'23:00',to:'07:00'}
  assert.ok(quiet(q,time(23,0)))
  assert.ok(quiet(q,time(6,59)))
  assert.ok(!quiet(q,time(7,0)))
  assert.ok(!quiet({...q,quiet:false},time(0,0)))
  assert.ok(quiet({...q,from:'10:00',to:'14:30'},time(14,29)))
  assert.deepEqual(highlights([1,2,3,4,5].map(id => ({id})),[2]),[1,3,4])
})

test('Hub loads atomically, holds the last good cache, and delivers a single Windows notification', async () => {
  const saved = new Map()
  let items = [message], events = [event], requests = 0, notices = 0
  const bridge = async (command, args) => {
    if (command === 'dispatch') {
      assert.equal(args.message,'eventNotice')
      notices++
      return
    }
    assert.equal(args.server,'all')
    requests++
    const rows = args.section === 'events' ? events : items
    return {count:rows.length,items:rows,next_offset:null}
  }
  const w = globalThis.window, s = Object.getOwnPropertyDescriptor(globalThis,'localStorage')
  try {
    globalThis.window = Object.assign(new EventTarget(),{__TAURI__:{core:{invoke:bridge}}})
    Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
      getItem:key => saved.get(key),setItem:(key,value) => saved.set(key,value),
    }})
    const hub = await import('../ui/core/bulletins.js')
    assert.ok(hub.setPreferences({...prefs,windows:true}))
    await Promise.all([hub.refreshBulletins(true),hub.refreshBulletins(true)])
    assert.equal(requests,2)
    assert.equal(notices,0)
    assert.equal(hub.subscriptionItems().length,0)
    const second = {...message,id:'discord:2',source_url:'https://discord.com/channels/1/2/4'}
    items = [second,message]
    events = [{...event,id:'discord:2:0',source_url:second.source_url},event]
    await hub.refreshBulletins(true)
    await hub.refreshBulletins(true)
    assert.equal(notices,1)
    assert.equal(hub.subscriptionItems().length,1)
    events = [{...event,source_url:'https://unknown.example/'}]
    await hub.refreshBulletins(true)
    assert.equal(hub.bulletins().error,true)
    assert.equal(hub.subscriptionItems().length,1)
    items = [message]
    events = [event]
    await hub.refreshBulletins(true)
    assert.equal(hub.bulletins().error,false)
    assert.equal(hub.subscriptionItems().length,0)
    assert.equal(notices,1)
  } finally {
    globalThis.window = w
    if (s) Object.defineProperty(globalThis,'localStorage',s)
    else delete globalThis.localStorage
  }
})
