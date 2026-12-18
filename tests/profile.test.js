import test from 'node:test'
import assert from 'node:assert/strict'
import { weeklyProgress, sessionsOn, serverStats } from '../ui/domain/sessions.js'

const hour = 3600000
const monday = new Date(2026, 11, 14)
const start = +monday
const session = {server:'Mirror',edition:'Enhanced', start:start-hour, end:start+hour}
test('Day details split a cross-midnight session without changing the source', () => {
  const part = sessionsOn([session],monday)
  assert.deepEqual(part,[{...session,start}])
  assert.equal(session.start,start-hour)
  assert.deepEqual(sessionsOn([session],new Date(2026,11,15)),[])
})
test('Personal goal uses local Monday, caps at 100 and permits no goal', () => {
  const now = new Date(start+2*hour)
  for(const hours of [0,169,NaN,0.5]) assert.equal(weeklyProgress([session],now,hours),null)
  assert.equal(weeklyProgress([session,session],now,2).percent,50)
  assert.equal(weeklyProgress([{...session,end:+now}],now,1).percent,100)
})
test('Rank by duration, exclude unknown servers and avoid overlapping time', () => {
  const ranking = serverStats([{...session,server:'Blaine',start},session,session,{...session,server:null}],start+hour)
  assert.deepEqual(ranking.map(row=>[row.name,row.ms]),[['Mirror',2*hour],['Blaine',hour]])
})
