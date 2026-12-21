import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveServer, gameForServer, launchView } from '../src/domain/launch.ts'
import { reorder, recentChange } from '../src/domain/population.ts'
test('A missing saved server never silently redirects to Mirror or the first available server', () => {
  const list = [{ name:'Eclipse', id:'server1' }, {name:'Mirror', id:'server2'}]
  assert.equal(resolveServer(list, 'server3'), undefined)
  assert.equal(resolveServer(list, undefined), list[1])
  assert.equal(resolveServer(list, 'server1'), list[0])
  assert.equal(launchView({rage:true},{},{},false,true).phase,'choose')
  assert.equal(launchView({rage:true, pendingServer:'Eclipse'},{},{},false,true).phase,'pending')
})
test('A missing preferred game never silently changes editions', () => {
  const editions = [{edition:'Legacy'}, {edition:'Enhanced'}]
  assert.equal(gameForServer(editions,'Enhanced','Legacy'),editions[1])
  assert.equal(gameForServer(editions.slice(0,1),'Enhanced','Legacy'),undefined)
  assert.equal(gameForServer(editions.slice(1),'Legacy','Enhanced'),undefined)
  assert.equal(gameForServer(editions.slice(1),null,'Legacy'),undefined)
  assert.equal(gameForServer(editions.slice(1),null,null),editions[1])
})
test('An approximate 15-minute change requires a nearby sample of the same server', () => {
  const rows = [{time:100000, counts:{a:500}},{time:130000,counts:{a:100}}]
  assert.equal(recentChange(rows,'a',420,1000000),-80)
  assert.equal(recentChange(rows,'a',420,5000000),null)
  assert.equal(recentChange(rows,'b',420,1000000),null)
})
test('Dragging favourites preserves the rest of the order', () => {
  const ids = new Set(['a','b','c'])
  assert.deepEqual([...reorder(ids,'a','c')],['b','c','a'])
  assert.deepEqual([...reorder(ids,'c','a')],['c','a','b'])
  assert.equal(reorder(ids,'z','a'),ids)
})
