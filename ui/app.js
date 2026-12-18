const $=id=>document.getElementById(id), post=window.orbitPost
readyIcons()
document.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>post(b.dataset.go))
const dialog=document.querySelector('dialog'), out=document.querySelector('output')
let list=[],news=[],choosing=false,offline=false,official=false,rage=false,timer,first=true
let fav=new Set(storedArray('favorites'))
const num=n=>n.toLocaleString('ru').replace(/\s/g,' ')
const current=()=>list.find(s=>s.id===localStorage.server)||list.find(s=>s.name==='Mirror')||list[0]
function node(tag,text='',cls=''){
 const e=document.createElement(tag);e.className=cls;e.textContent=text;return e
}
function button(label,fn,cls){
 const b=node('button',label,cls);b.onclick=fn;return b
}
function toast(text){
 clearTimeout(timer);out.textContent=text;out.hidden=false;timer=setTimeout(()=>out.hidden=true,4500)
}
function popup(title,items){
 $('title').textContent=title
 $('body').replaceChildren(...items)
 dialog.showModal()
}
$('dismiss').onclick=()=>dialog.close()
const socialIcons=new Map()
$('community').onclick=()=>popup('Сообщество',[
 ['Форум','forum'],['Вики','wiki'],['Discord','discord'],['Telegram','telegram'],['ВКонтакте','vk'],['YouTube','youtube']
].map(([label,key])=>{
 const row=button('',()=>post(key),'communityLink')
 const fallback={forum:'messages-square',wiki:'globe',discord:'users',telegram:'send',vk:'users',youtube:'play'}
 row.append(socialIcons.get(key)?.cloneNode(true)||icon(fallback[key]),node('span',label),icon('external-link'))
 return row
}))
function settings(){navigate('settings')}
let games=[]
function selectedGame(){
 return games.find(g=>g.edition===localStorage.edition)||games.find(g=>g.active)||games[0]
}
function selectEdition(value){
 if(pending)return toast('Дождитесь запуска игры')
 if(!games.some(g=>g.edition===value))return
 localStorage.edition=value
 render()
 if(game)toast(value+' выбрана для следующего запуска')
}
let pending=''
function direct(){return localStorage.launchMode!=='official'}
$('mode').onclick=$('settings').onclick=settings
$('play').onclick=()=>{
 if(game||pending)return
 if(direct()){
  if(!selectedGame())return post("pickGame")
  if(!rage){settings();return toast('Укажите ragemp_v.exe в настройках игры')}
  if(!current()?.online||offline)return toast('Нет актуального адреса доступного сервера')
  pending=current().name
  launchStatus()
  post(current().id+":"+selectedGame().edition)
 }else if(official)post('official')
 else settings()
}

let page='home',filter='',favoritesOnly=false,edition='',game='',historyData=null
const pages=['home','servers','news','profile','updates','settings']
const content=$('content')
function navigate(value){
 document.querySelectorAll('.movingMark').forEach(el=>el.remove())
 const previous=$(page).getBoundingClientRect()
 query=''
 page=value
 if(page==='updates'&&(!historyData||releaseFailed))checkUpdates()
 if(page==='settings')post('system')
 choosing=value==='servers'
 filter=''
 favoritesOnly=false
 render()
 content.scrollTop=0
 animatePage()
 if(!document.body.classList.contains('still')){
  const delta=previous.top-$(page).getBoundingClientRect().top
  const marker=document.createElement('span')
  marker.className='movingMark'
  $(page).append(marker)
  marker.animate([{transform:'translateY('+delta+'px)'},{transform:'translateY(0)'}],{duration:210,easing:'ease-out'}).finished.then(()=>marker.remove())
 }
}
function toggle(value){navigate(value?'servers':'home')}
for(const id of pages) $(id).onclick=()=>navigate(id)
$('select').onclick=()=>toggle(!choosing)
$('refresh').onclick=()=>{post('refresh');$('status').textContent='Обновляем…'}
document.onkeydown=e=>{if(e.key==='Escape'&&!dialog.open)toggle(false)}
function choose(item){if(pending)return toast('Идёт запуск '+pending);retry=false;localStorage.server=item.id;refreshPing();navigate('home')}
const serverMarks={
 mirror:'<path d="M12 3Q16 -1 20 3L22 5Q28 6 26 12Q30 16 26 20Q28 26 22 27L20 29Q16 33 12 29L10 27Q4 26 6 20Q2 16 6 12Q4 6 10 5Z"/><ellipse cx="16" cy="16" rx="8" ry="12" fill="#ad6424"/><ellipse cx="16" cy="16" rx="7" ry="11" fill="#83d7fa"/><path d="M10 14L18 6Q21 7 22 10L10 22ZM13 24L22 15V18L15 26Z" fill="#dcf7ff"/>',
 chiliad:'<path d="M1 27L11 9L14 14L20 3L31 27H23L20 22L17 27Z"/><path d="M20 3L14 14L18 12L20 15L22 12L25 14Z" fill="#ffdf88"/><path d="M4 27L11 15L8 27ZM13 27L20 16L16 27Z" fill="#b6630b"/>',
 blaine:'<path d="M24 8C16 -1 7 6 13 13S28 20 23 25S5 28 6 23S13 19 16 22" fill="none" stroke="#ffac0b" stroke-width="5" stroke-linecap="round"/><path d="M19 5Q23 3 28 7L30 12L23 13L19 9Z"/><circle cx="25" cy="8" r="1.25" fill="#512b08"/><path d="M28 12L29 16L26 18M29 16L31 17" stroke="#ffad15" stroke-width="1.4" fill="none"/>',
 downtown:'<path d="M3 29V8L17 3V29ZM19 29V12L29 15V29Z"/><path stroke="#905318" stroke-width="2" d="M8 11V25M12 10V25M23 18V25"/>',
 eclipse:'<circle cx="19" cy="16" r="12"/><path d="M12 3Q-3 15 12 29Q-9 16 12 3"/>',
 rockford:'<path d="M1 12L8 5H24L31 12L16 28Z"/><path d="M2 12H30M13 5L10 12L16 28L22 12L19 5" stroke="#82420a" stroke-width="2" fill="none"/>',
 redwood:'<path d="M16 1L8 13H11L5 22H14V28H9V30H23V28H18V22H27L21 13H24Z"/>',
 murrieta:'<path d="M15 10Q-1 7 6 23Q12 34 22 27Q34 16 17 10L26 9L29 3Q19 2 15 8Q10 1 4 3L9 8Z"/>'
}
function serverBadge(item){
 const badge=node('span',item.name.slice(0,1),'serverBadge')
 badge.setAttribute('aria-hidden','true')
 const mark=serverMarks[item.name.toLowerCase()]
 if(typeof mark==='string'){
  badge.innerHTML='<svg viewBox="0 0 32 32" fill="#ffb410" xmlns="http://www.w3.org/2000/svg">'+mark+'</svg>'
  if(['mirror','chiliad','blaine'].includes(item.name.toLowerCase()))return badge
 }
 if(/^https:\/\/gta5rp\.com\/sidico\/\d+\.png(?:\?v=\d+)?$/.test(item.icon)){
  const img=node('img')
  img.alt=''
  img.referrerPolicy='no-referrer'
  img.onload=()=>badge.replaceChildren(img)
  img.src=item.icon
 }
 return badge
}
function starFor(item){
 const active=fav.has(item.id)
 const star=button('',()=>{
  if(!fav.delete(item.id))fav.add(item.id)
  localStorage.favorites=JSON.stringify([...fav])
  render()
 },active?'star marked':'star')
 star.append(icon('star'))
 star.setAttribute('aria-pressed',String(active))
 star.setAttribute('aria-label',active?'Убрать из избранного':'В избранное')
 return star
}
function track(item){
 const percent=offline||!item.online?0:Math.min(100,item.players/Math.max(1,item.max)*100)
 const el=node('div','',percent>=80?'track high':'track')
 const bar=node('i')
 bar.style.width=percent+'%'
 el.append(bar)
 return el
}
function heading(title,action,fn){
 const line=node('div','','line')
 line.append(node('h2',title),button(action,fn))
 return line
}
function showServers(){
 const tools=node('div','','tools'),input=node('input'),rows=node('div')
 input.type='search';input.placeholder='Поиск сервера';input.value=filter
 input.oninput=()=>{filter=input.value;draw()}
 const favorites=button('Избранное',()=>{
  favoritesOnly=!favoritesOnly
  favorites.classList.toggle('active',favoritesOnly)
  draw()
 },favoritesOnly?'active':'')
 favorites.prepend(icon('star'))
 favorites.id='favorites'
 tools.append(input,favorites)
 content.append(heading('Выбор сервера','Назад  ·  Esc',()=>toggle(false)),tools,rows)
 function draw(){
  rows.replaceChildren()
  for(const item of [...list].sort((a,b)=>Number(fav.has(b.id))-Number(fav.has(a.id)))){
   if(favoritesOnly&&!fav.has(item.id)||!item.name.toLowerCase().includes(filter.trim().toLowerCase()))continue
   const row=node('div','','row'+(item.id===current().id?' selected':''))
   const pick=button(item.name,()=>choose(item))
   pick.prepend(serverBadge(item))
   pick.append(node('small',offline?'—':item.online?num(item.players)+' / '+num(item.max):'Недоступен'))
   row.append(pick,starFor(item));rows.append(row)
  }
  if(!rows.childElementCount)rows.append(node('p',list.length?'Нет подходящих серверов':'Список недоступен'))
 }
 draw()
}
function showNews(){
 const line=heading('Новости проекта','Все новости ↗',()=>post('news'))
 if(page==='home')line.classList.add('feed')
 content.append(line)
 for(const article of project?.length?project:news){
  const title=article.title.replace(/\p{Extended_Pictographic}|\ufe0f/gu,'').trim()
  const date=new Date(article.date.slice(0,10)+'T12:00').toLocaleDateString('ru',{day:'numeric',month:'short'})
  const link=button(title,()=>post(article.id),'article')
  link.append(node('small',date+'  ↗'))
  content.append(link)
 }
 if(!news.length&&!project?.length)content.append(node('p',offline?'Нет связи с сайтом GTA5RP':'Загрузка…'))
}
function showProfile(){
 content.append(heading('Локальный профиль','Кабинет GTA5RP ↗',()=>post('profile')))
 const rows=[
  ['Сервер',current()?.name||'—'],
  ['Выбрана версия',selectedGame()?.edition||'Не определена'],
  ['Состояние игры',game?'Запущена · '+game:'Не запущена'],
  ['Клиент GTA5RP',official?'Найден':'Не найден'],
  ['Запуск',direct()?'RAGE MP':'Официальный клиент']
 ]
 for(const [key,value] of rows){
  const row=node('div','','article')
  row.append(node('span',key),node('small',value))
  content.append(row)
 }
 const last=list.find(i=>i.id===localStorage.lastServer)
 if(last&&direct()){
  const again=button('Снова играть · '+last.name,()=>{choose(last);$('play').click()},'again')
  again.disabled=!!game||!!pending||offline||!last.online
  content.append(again)
 }
 sessionPanel()
 content.append(heading('Избранное','Выбрать сервер',()=>toggle(true)))
 const saved=list.filter(s=>fav.has(s.id))
 if(!saved.length)content.append(node('p','Нажмите звезду рядом с названием сервера, чтобы добавить его сюда.'))
 for(const item of saved){const b=button(item.name,()=>choose(item),'article savedServer');b.prepend(serverBadge(item));content.append(b)}
}
function launchStatus(){
 const ready=current()?.online&&!offline, choice=selectedGame()
 const missing=direct()?(!choice||!rage):!official
 const dock=$('editions'),play=$('play')
 dock.replaceChildren()
 dock.hidden=!direct()||!choice
 if(direct()&&choice){
  if(games.length>1){
   const picker=segments({Legacy:'Legacy',Enhanced:'Enhanced'},choice.edition,selectEdition)
   picker.setAttribute('role','group')
   picker.setAttribute('aria-label','Версия GTA V для следующего запуска')
   for(const b of picker.children){
    b.disabled=!!pending
    b.setAttribute('aria-pressed',String(b.classList.contains('chosen')))
   }
   dock.append(picker)
  }else dock.append(node('b',choice.edition))
 }
 play.disabled=!!game||!!pending||(direct()&&!missing&&!ready)
 play.classList.toggle('running',!!game)
 play.textContent=game?'В игре':pending?'Запуск…':direct()&&!choice?'Указать папку':missing?'Настроить':retry?'Повторить':'Играть'
 if(!play.disabled&&!missing)play.prepend(icon('play'))
 const label=game?'GTA V '+game+' запущена':pending?'Запуск · '+pending:missing?'Настроить игру':direct()?'Прямой вход':'Официальный клиент'
 const hint=game?'Выбор для следующего входа':pending?'Ожидаем GTA V':direct()?(!choice?'GTA V не найдена':!rage?'Укажите ragemp_v.exe':!ready?'Сервер недоступен':'RAGE MP'):'GTA5RP'
 $('mode').replaceChildren(node('b',label),node('small',hint+(direct()?pingText():'')))
}
function render(){
 const restoreFocus=document.activeElement.matches('.subnav input')
 const cursor=restoreFocus?document.activeElement.selectionStart:0
 noticeCount()
 const s=current(),live=s?.online&&!offline
 $('name').textContent=s?.name||'—'
 $('select').querySelector('.serverBadge')?.remove()
 if(s)$('select').prepend(serverBadge(s))
 launchStatus()
 $('status').classList.toggle('on',!!s&&!offline)
 const oldCount=$('status').textContent
 $('status').textContent=offline?'Данные недоступны':s?num(list.reduce((a,b)=>a+b.players,0))+' онлайн':'Получаем данные…'
 if(oldCount!==$('status').textContent&&!document.body.classList.contains('still'))$('status').animate([{opacity:.3},{opacity:1}],220)
 for(const id of pages)$(id).classList.toggle('active',id===page)
 if(s&&!offline)counter($('status'),list.reduce((a,b)=>a+b.players,0))
 const widths=new Map([...$('short').children].map(el=>[el.dataset.id,el.querySelector('.track i').style.width]))
 $('short').replaceChildren()
 for(const item of [...list].sort((a,b)=>Number(fav.has(b.id))-Number(fav.has(a.id)))){
  const quick=button('',()=>choose(item),'quick'+(item.id===s.id?' selected':''))
  quick.append(node('b',item.name),node('span',offline||!item.online?'—':num(item.players)+' / '+num(item.max)),track(item))
  if(fav.has(item.id))quick.firstChild.prepend(icon('star'))
  quick.firstChild.prepend(serverBadge(item))
  quick.dataset.id=item.id
  $('short').append(quick)
  const bar=quick.querySelector('.track i'),from=widths.get(item.id)
  if(from&&from!==bar.style.width&&page==='home'&&!document.body.classList.contains('still'))bar.animate([{width:from},{width:bar.style.width}],{duration:380,easing:'ease-out'})
 }
 const scroll=content.scrollTop
 content.onscroll=null
 document.querySelector('main').classList.toggle('wide',['updates','settings','profile','news'].includes(page))
 const latest=$('latest')
 const item=gameArticles()?.[0]
 latest.hidden=!item
 if(item){
  latest.replaceChildren(node('small',(item.lines?'Dev Blog · ':'Новости · ')+stamp(item.date)),node('b',clean(item.title),'lastPatch'),node('small',item.count?item.count+' изм.   ›':'История обновлений  ›'))
  latest.onclick=()=>{archiveYear='';archivePage=0;tab='game';if(item.lines)expanded.set(item.id,true);navigate('updates')}
 }
 if(page==='home'&&content.querySelector('.headline')?.dataset.feed===feedKey())return
 content.replaceChildren()
 if(page==='settings'){
  showSettings()
  content.scrollTop=scroll
  if(restoreFocus){
   const input=content.querySelector('.subnav input')
   input.focus({preventScroll:true})
   input.setSelectionRange(cursor,cursor)
  }
  return
 }
 if(page==='profile')return showProfile()
 if(page==='updates')return showUpdates()
 if(choosing)return showServers()
 if(page==='home')return homepage()
 showNews()
}
function receive(d){
 if('inTray' in d){
  inTray=d.inTray;document.body.classList.toggle('asleep',inTray)
  if(!inTray&&Date.now()-lastRefresh>110000){offline=true;render();$('status').textContent='Обновляем…';post('refresh')}
  return
 }
 startupProgress(d)
 if(d.unavailable)journal('Сеть',d.unavailable==='project'?'Не удалось загрузить новости':'Не удалось получить Dev Blog')
 if(d.desktop){desktop=d.desktop;if(page==='settings')render();if(version)post('rendered');return}
 if(d.ping){timings[d.ping]=d.ms;launchStatus();return}
 if('patches' in d){
  if(d.patches.length)cacheBlog=d.cached||''
  if(d.patches.length||!patches?.length)patches=d.patches
  else toast('Не удалось обновить Dev Blog. Показаны предыдущие записи.')
  for(const item of patches)excerpts[item.id]=item.lines
  if(page==='home'||page==='updates')render()
  else if(page==='servers')render()
  return
 }
 if(d.version)version=d.version
 if('games' in d){
  games=d.games
  system.games=games
  if(page==='settings')render();else launchStatus()
  return
 }
 if('system' in d){system=d.system;games=system.games;rage=!!system.ragePath;if(page==='settings')render();return}
 if('project' in d){
  if(d.project.length)cacheNews=d.cached||''
  if(d.project.length||!project?.length)project=d.project
  if(page==='home'||page==='news'||page==='updates'&&tab==='game'&&!patches?.length)render()
  else noticeCount()
  return
 }
 if('articleId' in d){
  excerpts[d.articleId]=d.lines
  const p=$('excerpt'+d.articleId)
  if(p)fillGame(p,d.articleId)
  return
 }
 if('progress' in d){progress=d.progress;updateBar();return}
 if(d.installError){progress=null;updateBar();failure(d.installError);return}
 if(d.releaseError){
  checkingRelease=false
  releaseFailed=true
  journal('GitHub','Не удалось проверить обновления')
  if(!historyData)historyData=storedArray('releaseCache').filter(x=>typeof x?.tag==='string'&&typeof x.date==='string'&&typeof x.body==='string')
  if(requested)toast('Не удалось проверить обновления на GitHub')
  requested=false
  if(page==='settings'||page==='updates'&&tab==='launcher')render()
  return
 }
 if('history' in d){
  releaseFailed=false
  checkingRelease=false
  try{localStorage.releaseCache=JSON.stringify(d.history)}catch{}
  historyData=d.history;available=d.available;unsigned=d.unsigned
  updateBar();noticeCount()
  if(requested){requested=false;toast(updateNote())}
  if(page==='settings'||page==='updates'&&tab==='launcher')render()
  return
 }
 if('edition' in d)edition=d.edition
 if('game' in d){
  const changed=game!==d.game||pending!==(d.pending||'')
  pending=d.pending||''
  recordSession(d.game)
  if(d.pending){
   const target=list.find(i=>i.name===d.pending)
   if(target&&localStorage.lastServer!==target.id)localStorage.lastServer=target.id
  }
  if(d.game)retry=false
  if(d.timedOut){retry=true;failure('GTA V пока не обнаружена. Проверьте окно RAGE MP.')}
  game=d.game
  if(!('official' in d)){
   if(changed&&game&&localStorage.minimize==='true')post(localStorage.tray==='true'?'tray':'min')
   if(changed)page==='profile'?render():launchStatus()
   return
  }
 }
 if(d.error){if(pending){pending='';retry=true}launchStatus();return failure(d.error)}
 if(d.started)return toast(d.started)
 if('official' in d){official=d.official;rage=d.rage;if(dialog.open&&$('title').textContent==='Настройки')settings()}
 if(d.list||d.offline){
  lastRefresh=Date.now()
  offline=!!d.offline
  if(offline)journal('Сеть','Список серверов недоступен')
  if(d.list){list=d.list;news=d.news;refreshPing()}
  if(first){first=false;post('preview')}
 }
 render()
}
window.addEventListener('orbit-data',e=>receive(e.detail))
initDesktop();appearance();opening();updateBar();render();post('ready');syncReleaseMonitor()
setInterval(()=>{if(!inTray)post('refresh')},120000)

const brand=$('brand')
brand.decode().then(()=>{
 brand.hidden=false
 $('fallback').hidden=true
}).catch(()=>{})

async function loadIcons(){
 const res=await fetch('sprite.svg')
 if(!res.ok)return
 const sprite=new DOMParser().parseFromString(await res.text(),'image/svg+xml')
 function icon(name){
  if(!name||!sprite.getElementById(name))return null
  const el=node('i')
  el.innerHTML='<svg><use href="sprite.svg#'+name+'"/></svg>'
  return el
 }
 for(const [key,name] of [['discord','social-discord'],['telegram','social-tg'],['vk','social-vk'],['youtube','social-yt']]){
  const el=icon(name)
  if(el){socialIcons.set(key,el);document.querySelector('[data-go='+key+']')?.prepend(el)}
 }
}
loadIcons().catch(()=>{})


let lastScan=Date.now()
window.addEventListener("focus",()=>{if(!pending&&Date.now()-lastScan>15000){lastScan=Date.now();post("scan")}})


if(window.orbitPreview){
 if(localStorage.check==='false')checkUpdates()
 setTimeout(()=>window.__TAURI__.core.invoke("report",{data:{error:"preview timeout",steps:[...startupSteps]}}),35000)
 const timer=setInterval(async()=>{
  if(startupSteps.size<4||!historyData||!$('intro').hidden)return
  clearInterval(timer)
  const screens={}
  for(const name of pages){
   navigate(name)
   screens[name]=content.children.length
   if(['home','settings','updates','servers'].includes(name)){
    await new Promise(resolve=>setTimeout(resolve,450))
    await window.__TAURI__.core.invoke('capture',{name})
    await new Promise(resolve=>setTimeout(resolve,250))
   }
  }
  navigate('updates')
  if(patches.length){
   archivePage=Math.ceil(patches.length/pageSize)-1
   render()
  }
  const last=!!document.getElementById('excerpt'+patches.at(-1)?.id)
  const capture=async name=>{
   await new Promise(resolve=>setTimeout(resolve,480))
   await window.__TAURI__.core.invoke('capture',{name})
   await new Promise(resolve=>setTimeout(resolve,240))
  }
  navigate('home')
  if((project?.length||news.length)>1)switchSlide(1)
  await new Promise(resolve=>setTimeout(resolve,700))
  const pictures=[...content.querySelectorAll('img')].filter(el=>el.naturalWidth&&el.src.startsWith('http://covers.localhost/')).length
  $('notices').click()
  await capture('notifications')
  $('notices').click()
  navigate('settings')
  await new Promise(resolve=>setTimeout(resolve,750))
  const inspect=async name=>{
   const panel=content.querySelector('.diagnostics')
   panel.parentElement.previousElementSibling.scrollIntoView({block:'start',behavior:'instant'})
   await capture(name)
   return [panel.querySelector('.verdict')?.textContent,panel.querySelectorAll('.gauge').length]
  }
  const pc=await inspect('computer')
  const icons=document.querySelectorAll('#short .serverBadge :is(img,svg)').length
  document.body.classList.add('light')
  const enhanced=diagnostics('Enhanced')
  content.querySelector('.diagnostics').replaceWith(enhanced)
  await inspect('enhanced')
  navigate('settings')
  await capture('light')
  showJournal()
  await capture('journal')
  const result={version,pc,icons,pictures,offline,cacheNews,cacheBlog,slide,log:!!document.querySelector('.logText'),logo:brand.naturalWidth,servers:list.length,news:project.length,patches:patches.length,last,games:games.map(g=>g.edition),rage,official,releases:historyData.length,screens,imported:localStorage.orbitImported,sessionCount:storedArray('playHistory').length}
  window.__TAURI__.core.invoke('report',{data:result})
 },400)
}
