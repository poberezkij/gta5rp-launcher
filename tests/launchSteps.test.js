import test from 'node:test'
import assert from 'node:assert/strict'
import { launchSteps } from '../ui/domain/launchSteps.ts'
import { launchView } from '../ui/domain/launch.ts'
import { applyGameStatus } from '../ui/domain/gameStatus.ts'

const attempt = (extra = {}) => ({game:'', pending:'Mirror', waitId:'trial',
  launch:{platform:'steam', edition:'Legacy', already:['steam'], seen:['rage']}, ...extra})
const step = (s, key) => launchSteps(s).find(r => r.name === key)

test('Wait duration never implies Rockstar, anti-cheat or server login', () => {
  const s = {}
  applyGameStatus(s, attempt({elapsed:300, rageRunning:true}))
  assert.equal(step(s,'Steam').status, 'Уже открыт')
  assert.equal(step(s,'Rockstar Games Launcher').tone, 'idle')
  assert.equal(step(s,'Easy Anti-Cheat').tone, 'idle')
  assert.equal(step(s,'GTA V Legacy').tone, 'active')
  assert.equal(step(s,'Epic Games Launcher'), undefined)
  const d = attempt({elapsed:300, rageRunning:true})
  d.launch.seen.push('eac')
  assert.equal(applyGameStatus(s,d).stageChanged,true)
  assert.equal(step(s,'Easy Anti-Cheat').tone, 'done')
  assert.equal(step(s,'Rockstar Games Launcher').tone, 'idle')
  assert.equal(s.runningEdition, '')
})

test('Process-only state blocks a second launch and does not trigger after-launch behaviour', () => {
  const s = {}
  const checking = applyGameStatus(s,attempt({gameStarting:true}))
  assert.equal(checking.started,false)
  assert.equal(step(s,'GTA V Legacy').status, 'Ждём окно игры')
  assert.equal(launchView(s,{},true).disabled,true)
  assert.equal(applyGameStatus(s,{game:'',gameStarting:true,cancelled:'trial'}).started,false)
  assert.equal(s.launchProgress,null)
  assert.equal(launchView(s,{},true).disabled,true)
  assert.equal(applyGameStatus(s,attempt()),null)
  assert.equal(applyGameStatus(s,{game:'Legacy',pid:42}).started,true)
  assert.equal(s.gameStarting,false)
  assert.equal(s.launchProgress,null)
})

test('Only show the selected store and the actual one-time edition', () => {
  const s = {launchChecking:true, launchProgress:{edition:'Enhanced',platform:'egs'}}
  assert.equal(step(s,'Epic Games Launcher').tone,'idle')
  assert.equal(step(s,'Steam'),undefined)
  assert.equal(step(s,'GTA V Enhanced').tone,'idle')
  s.rageSetupStage='download'
  assert.equal(step(s,'RAGE Multiplayer').status,'Скачиваем')
  s.rageSetupStage='confirm'
  assert.equal(step(s,'RAGE Multiplayer').status,'Запрос Windows')
  s.launchProgress.platform='rgl'
  assert.equal(step(s,'Epic Games Launcher'),undefined)
  assert.equal(launchSteps(s).filter(r=>r.name.includes('Rockstar')).length,1)
})
