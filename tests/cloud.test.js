import test from 'node:test'
import assert from 'node:assert/strict'
import { changes, restore, snapshot, validate } from '../ui/domain/cloud.js'

function storage() {
  const map = new Map(Object.entries({
    skin:'oled', server:'server2', favorites:'["server2","server1"]', 'gameFor.server2':'Legacy',
    directNoticeV1:'yes', launchMode:'direct', playHistory:'private', path:'C:/', check:'false', profileAlias:'private',
  }))
  return {
    key:i=>[...map.keys()][i], get length(){return map.size}, getItem:k=>map.get(k)??null,
    setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k),
  }
}

test('Cloud snapshot includes only permitted settings and preserves favorite order', () => {
  const data = snapshot(storage())
  assert.deepEqual(data,{version:1,settings:{skin:'oled'},editions:{server2:'Legacy'},
    server:'server2', favorites:['server2','server1']})
  for (const bad of [{version:2}, {settings:{check:'true'}}, {settings:{skin:'mint'}},
    {editions:{x:'Legacy'}}, {editions:{server2:'bad'}}, {server:'x'}, {token:'bad'},
    {favorites:['server2','server2']}, {settings:JSON.parse('{"__proto__":"bad"}')}])
    assert.throws(()=>validate({...data,...bad}))
})
test('Restore previews removals, handles local drift and leaves private values alone', () => {
  const s = storage(), data = { ...snapshot(s), favorites:[], editions:{}, settings:{scale:'110'} }
  const plan = changes(s,data)
  assert.equal(plan.length,4)
  s.setItem('skin','white')
  assert.throws(()=>restore(s,data,plan),/conflict/)
  restore(s,data,changes(s,data))
  assert.deepEqual(snapshot(s),data)
  assert.equal(s.getItem('playHistory'),'private')
  assert.equal(s.getItem('check'),'false')
})
test('A failed write rolls back earlier preference changes', () => {
  const s=storage(), before=snapshot(s)
  const data={...before, settings:{skin:'white',scale:'120'}}
  const write=s.setItem
  s.setItem=(k,v)=>{if(k==='scale')throw Error('quota');write(k,v)}
  assert.throws(()=>restore(s,data,changes(s,data)))
  assert.deepEqual(snapshot(s),before)
})

test('Cloud restore ignores retired news switches on both sides', () => {
  const s = storage()
  s.setItem('covers','false')
  s.setItem('rotate','false')
  const data = snapshot(s)
  assert.deepEqual(data.settings,{skin:'oled'})
  const old = {...data,settings:{skin:'oled',covers:'false',rotate:'true',scale:'110'}}
  const plan = changes(s, old)
  assert.deepEqual(plan,[{key:'scale',old:null,value:'110'}])
  restore(s,old,plan)
  assert.deepEqual(snapshot(s).settings,{skin:'oled',scale:'110'})
  assert.throws(() => validate({...old,settings:{rotate:1}}))
})
