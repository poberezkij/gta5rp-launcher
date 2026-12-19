import { previousResult } from '../screens/maintenance.js'
import { state } from '../core/state.js'
import { $, content, dialog } from '../core/dom.js'
import { navigate, pages } from '../core/navigation.js'
import { report, pause } from './common.js'

// A short, repeatable WebView2 run for CI. Never starts the game or an update.
export async function smoke(receive) {
  try {
    const screens = {}
    const server = {id:'server26', name:'Mirror', players:321, max:2000, online:true}
    Object.assign(state, {games:[{edition:'Legacy',active:true}], rage:true, releases:[], patches:[]})
    receive({offline:true, portalIssue:'format', snapshot:{time:Date.now()-60000, rows:[server]}})
    if (!$('status').textContent.includes('Формат') || !$('play').textContent.includes('Обновить'))
      throw Error('Stale address offered for play')
    for (const page of pages) {
      navigate(page)
      const start = performance.now()
      const first = content.firstElementChild
      $(page).click()
      if (!first || first !== content.firstElementChild || state.page !== page || !content.clientWidth)
        throw Error('Unstable page ' + page)
      if (page === 'servers' && !content.querySelector('.serverCount')?.textContent.includes('копия'))
        throw Error('Missing saved count')
      screens[page] = Math.round(performance.now()-start)
    }
    navigate('home')
    receive({list:[server],news:[]})
    if (state.offline || state.savedAt || !$('play').textContent.includes('Играть'))
      throw Error('Refresh did not restore play')
    for (const local of [true,false]) {
      const lookup = document.createElement('p')
      lookup.id = 'previousLookup'
      $('body').replaceChildren(lookup)
      dialog.showModal()
      previousResult('0.8.70', null, local)
      if (!dialog.textContent.includes(local ? 'Восстановить с компьютера' : 'Скачать и восстановить'))
        throw Error('Recovery source not shown')
      dialog.close()
    }
    const start = performance.now()
    await pause(0)
    await report({screens, readyMs:window.agreementReadyMs, eventMs:Math.round(performance.now()-start),
      offlineRecovery:true, staleServers:true})
  } catch (error) {
    await report({error:String(error)})
  }
}
