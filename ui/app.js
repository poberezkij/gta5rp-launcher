const $=id=>document.getElementById(id), post=message=>chrome.webview.postMessage(message)
const paths={
 home:'M3 10L12 2L21 10V21H15V14H9V21H3Z',
 news:'M5 4H21V20H5Q2 20 2 17V9H5M5 4V17M9 8H17M9 12H17M9 16H14',
 person:'M16 7A4 4 0 1 1 8 7A4 4 0 1 1 16 7M4 21V19Q4 14 12 14T20 19V21',
 changes:'M6 4H19V17H8V20H22V17H19M6 4Q2 4 2 8H6V20H8M10 8H15M10 12H15',
 chat:'M3 4H21V17H10L4 21V17H3ZM7 10H17',
 refresh:'M20 5V11H14M20 11A8 8 0 1 0 19 16',
 wallet:'M20 8H5a2 2 0 0 1 0-4h13v4M3 6v12a2 2 0 0 0 2 2h15V8m0 4h-5v4h5',
 gear:'M9 5l1-3h4l1 3 3 1 2 0 2 4-2 2v1l2 2-2 4-3-1-2 1-1 3h-4l-1-3-2-1-3 1-2-4 2-2v-2l-2-2 2-4 3 1z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
 play:'M6 4Q6 2 8 3L21 11Q23 12 21 13L8 21Q6 22 6 20Z',
 server:'M3 4H21V10H3ZM3 14H21V20H3ZM6 7H7M6 17H7'}
for(const i of document.querySelectorAll('i')){
 const key=i.dataset.icon
 i.innerHTML='<svg viewBox="0 0 24 24" fill="'+(key==='play'?'currentColor':'none')+'" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="'+paths[key]+'"/></svg>'
}
document.querySelectorAll('[data-go]').forEach(b=>b.onclick=()=>post(b.dataset.go))
const dialog=document.querySelector('dialog'), out=document.querySelector('output')
let list=[],news=[],choosing=false,offline=false,official=false,rage=false,timer,first=true
let fav=new Set(JSON.parse(localStorage.favorites||'[]'))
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
$('community').onclick=()=>popup('Сообщество',[
 ['Форум','forum'],['Вики','wiki'],['Discord','discord'],['Telegram','telegram'],['ВКонтакте','vk'],['YouTube','youtube']
].map(([label,key])=>button(label+' ↗',()=>post(key))))
function settings(){navigate('settings')}
function direct(){return rage&&localStorage.mode==='rage'}
$('mode').onclick=$('settings').onclick=settings
$('play').onclick=()=>{
 if(direct()){
  if(!current()?.online||offline)return toast('Нет актуального адреса доступного сервера')
  post(current().id)
 }else if(official)post('official')
 else settings()
}

let page='home',filter='',favoritesOnly=false,edition='',game='',historyData=null
const pages=['home','servers','news','profile','updates','settings']
const content=$('content')
function navigate(value){
 page=value
 if(page==='updates'&&!historyData)post('history')
 if(page==='settings')post('system')
 choosing=value==='servers'
 filter=''
 favoritesOnly=false
 render()
 content.scrollTop=0
}
function toggle(value){navigate(value?'servers':'home')}
for(const id of pages) $(id).onclick=()=>navigate(id)
$('select').onclick=$('all').onclick=()=>toggle(!choosing)
$('refresh').onclick=()=>{post('refresh');$('status').textContent='Обновляем…'}
document.onkeydown=e=>{if(e.key==='Escape'&&!dialog.open)toggle(false)}
function choose(item){localStorage.server=item.id;navigate('home')}
function starFor(item){
 const active=fav.has(item.id)
 const star=button(active?'★':'☆',()=>{
  if(!fav.delete(item.id))fav.add(item.id)
  localStorage.favorites=JSON.stringify([...fav])
  render()
 },active?'star marked':'star')
 star.title=active?'Убрать из избранного':'В избранное'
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
 const favorites=button('☆ Избранное',()=>{
  favoritesOnly=!favoritesOnly
  favorites.classList.toggle('active',favoritesOnly)
  draw()
 },favoritesOnly?'active':'')
 favorites.id='favorites'
 tools.append(input,favorites)
 content.append(heading('Выбор сервера','Назад  ·  Esc',()=>toggle(false)),tools,rows)
 function draw(){
  rows.replaceChildren()
  for(const item of [...list].sort((a,b)=>Number(fav.has(b.id))-Number(fav.has(a.id)))){
   if(favoritesOnly&&!fav.has(item.id)||!item.name.toLowerCase().includes(filter.trim().toLowerCase()))continue
   const row=node('div','','row'+(item.id===current().id?' selected':''))
   const pick=button(item.name,()=>choose(item))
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
 if(!news.length)content.append(node('p',offline?'Нет связи с сайтом GTA5RP':'Загрузка…'))
}
function showProfile(){
 content.append(heading('Локальный профиль','Кабинет GTA5RP ↗',()=>post('profile')))
 const rows=[
  ['Сервер',current()?.name||'—'],
  ['GTA V в RAGE MP',edition||'Не определена'],
  ['Состояние игры',game?'Запущена · '+game:'Не запущена'],
  ['Клиент GTA5RP',official?'Найден':'Не найден'],
  ['Запуск',direct()?'RAGE MP':'Официальный клиент']
 ]
 for(const [key,value] of rows){
  const row=node('div','','article')
  row.append(node('span',key),node('small',value))
  content.append(row)
 }
 content.append(heading('Избранное','Выбрать сервер',()=>toggle(true)))
 const saved=list.filter(s=>fav.has(s.id))
 if(!saved.length)content.append(node('p','Нажмите звезду рядом с названием сервера, чтобы добавить его сюда.'))
 for(const item of saved)content.append(button(item.name,()=>choose(item),'article'))
}
function launchStatus(){
 $('play').disabled=!!game
 $('play').textContent=game?'В ИГРЕ':'ИГРАТЬ'
 const label=game?'GTA V '+game+' запущена':direct()?'RAGE MP · экспериментально':official?'Клиент GTA5RP найден':'Настроить запуск'
 const hint=direct()?('GTA V '+(edition||'· версия неизвестна')):official?'Официальный лаунчер':'Указать путь к клиенту'
 $('mode').replaceChildren(node('b',label),node('small',hint+' ›'))
}
function render(){
 const s=current(),live=s?.online&&!offline
 $('name').textContent=s?.name||'—'
 launchStatus()
 $('status').classList.toggle('on',!!s&&!offline)
 $('status').textContent=offline?'Данные недоступны':s?num(list.reduce((a,b)=>a+b.players,0))+' онлайн':'Получаем данные…'
 for(const id of pages)$(id).classList.toggle('active',id===page)
 $('short').replaceChildren()
 for(const item of list){
  const quick=button('',()=>choose(item),'quick'+(item.id===s.id?' selected':''))
  quick.append(node('b',item.name),node('span',offline||!item.online?'—':num(item.players)),track(item))
  $('short').append(quick)
 }
 const scroll=content.scrollTop
 content.onscroll=null
 document.querySelector('main').classList.toggle('wide',['updates','settings','profile','news'].includes(page))
 const latest=$('latest')
 const item=(project||[]).find(x=>/обновлен|фракци|организац/i.test(x.title))||news[0]
 latest.hidden=!item
 if(item){
  latest.replaceChildren(node('small','Проект · '+stamp(item.date)),node('b',clean(item.title)),node('small','История обновлений  ›'))
  latest.onclick=()=>{tab='game';navigate('updates')}
 }
 content.replaceChildren()
 if(page==='settings'){showSettings();content.scrollTop=scroll;return}
 if(page==='profile')return showProfile()
 if(page==='updates')return showUpdates()
 if(choosing)return showServers()
 if(page==='home')return homepage()
 showNews()
}
chrome.webview.addEventListener('message',({data:d})=>{
 if(d.version)version=d.version
 if('system' in d){system=d.system;if(page==='settings')render();return}
 if('project' in d){project=d.project;render();return}
 if('articleId' in d){
  excerpts[d.articleId]=d.excerpt||'Подробности на сайте GTA5RP.'
  const p=$('excerpt'+d.articleId)
  if(p)p.textContent=excerpts[d.articleId]
  return
 }
 if('progress' in d){progress=d.progress;updateBar();return}
 if(d.installError){progress=null;updateBar();toast(d.installError);return}
 if('history' in d){
  historyData=d.history;available=d.available;unsigned=d.unsigned
  updateBar()
  if(['settings','updates'].includes(page))render()
  return
 }
 if('edition' in d)edition=d.edition
 if('game' in d){
  const changed=game!==d.game
  game=d.game
  if(!('official' in d)){
   if(changed&&game&&localStorage.minimize==='true')post('min')
   if(changed)page==='profile'?render():launchStatus()
   return
  }
 }
 if(d.error||d.started)return toast(d.error||d.started)
 if('official' in d){official=d.official;rage=d.rage;if(dialog.open&&$('title').textContent==='Настройки')settings()}
 if(d.list||d.offline){
  offline=!!d.offline
  if(d.list){list=d.list;news=d.news}
  if(first){first=false;post('preview')}
 }
 render()
})
appearance();render();post('ready');if(localStorage.check!=='false')post('history');setInterval(()=>post('refresh'),120000)
setInterval(()=>post('game'),5000)
const brand=$('brand')
brand.decode().then(()=>{
 brand.hidden=false
 $('fallback').hidden=true
}).catch(()=>{})

async function loadIcons(){
 const res=await fetch('sprite.svg')
 if(!res.ok)return
 const sprite=new DOMParser().parseFromString(await res.text(),'image/svg+xml')
 const keys={home:'house',server:'list-disc',news:'megaphone',changes:'tablet-document',person:'user',chat:'globe',gear:'cogwheel'}
 function icon(name){
  if(!name||!sprite.getElementById(name))return null
  const el=node('i')
  el.innerHTML='<svg><use href="sprite.svg#'+name+'"/></svg>'
  return el
 }
 for(const i of document.querySelectorAll('i[data-icon]')){
  const replacement=icon(keys[i.dataset.icon])
  if(replacement)i.replaceWith(replacement)
 }
 for(const [key,name] of [['discord','social-discord'],['telegram','social-tg']]){
  const el=icon(name)
  if(el)document.querySelector('[data-go='+key+']').prepend(el)
 }
}
loadIcons().catch(()=>{})
