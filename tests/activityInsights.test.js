import test from 'node:test'
import assert from 'node:assert/strict'
import { comparePlaytime, playStreak, exportHistory, planRestore } from '../ui/domain/activityInsights.js'

const date = (d, h = 0) => +new Date(2024, 2, d, h)
const game = (start, end) => ({start, end, edition:'Legacy', server:'Mirror'})
const hour = 3600000
test('Same local month and week progress including a shorter month and a year boundary', () => {
  const games = [game(date(0, 23),date(1,1)), game(date(24,11),date(24,15)), game(date(17,23),date(18,1))]
  assert.deepEqual(comparePlaytime(games, new Date(date(31,12))), { week: 2*hour, month: hour })
  const ny = new Date(2025,0,1,13)
  assert.deepEqual(comparePlaytime([game(+new Date(2024,11,25,12),+new Date(2024,11,25,16))],ny),
    {week:hour,month:0})
})
test('Consecutive local days count midnight correctly, keep yesterday, ignore gaps and duplicates', () => {
  const rows = [game(date(0, 23),date(2)), game(date(1, 21), date(1, 23)), game(date(-2,1), date(-2,2))]
  assert.equal(playStreak(rows,date(1,23)),2)
  assert.equal(playStreak(rows,date(2,12)),2)
  assert.equal(playStreak(rows,date(3,12)),0)
  assert.equal(playStreak([],date(3,12)),0)
})
test('Restore combines without replacing existing sessions and is repeatable', () => {
  const original = [game(1, 5),game(20,25)]
  const incoming = [game(1, 10),game(7, 9),game(7,9)]
  const text = exportHistory(incoming, 50)
  const {sessions, changes} = planRestore(text,original,50)
  assert.equal(changes,2)
  assert.deepEqual(sessions,[game(20,25),game(1,10),game(7,9)])
  assert.equal(planRestore(text,sessions,50).changes,0)
  assert.deepEqual(original,[game(1,5),game(20,25)])
})
test('Invalid data, extra fields, future sessions and capacity overflow never replace history', () => {
  const rows = [game(3,5)]
  for (const json of ['{}', '{', '[]']) assert.throws(() => planRestore(json,rows,100))
  const data = JSON.parse(exportHistory(rows,100))
  for (const bad of [null, game(3,3),game(0,101),{...rows[0], server:'<a>'},{...rows[0], path:'local'},
    {...rows[0],edition:'other'}]) {
    assert.throws(() => planRestore(JSON.stringify({...data,sessions:[rows[0],bad]}),rows,100))
  }
  const full = Array.from({length:2000}, (_,i) => game(i+10,i+11))
  assert.throws(() => planRestore(JSON.stringify(data),full,3000), /2 000/)
  assert.deepEqual(rows,[game(3,5)])
})
