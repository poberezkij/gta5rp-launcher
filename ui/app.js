const $=id=>document.getElementById(id), post=message=>chrome.webview.postMessage(message)
const paths={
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
const num=n=>n.toLocaleString('ru')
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
function settings(){
 popup('Настройки',[
 button((official?'✓ Клиент GTA5RP найден':'Указать GTA5RPLauncher.exe')+'  ·  Выбрать файл',()=>post('choose')),
 button((!direct()?'● ':'○ ')+'Официальный лаунчер',()=>setMode('official')),
 button((direct()?'● ':'○ ')+'RAGE MP  ·  экспериментально',()=>rage?setMode('rage'):toastMissing()),
 node('p',rage?'В официальном клиенте выберите сервер повторно. RAGE MP получает адрес напрямую, но вход зависит от версии клиента.':'Ссылка RAGE MP недоступна. Установите клиент или используйте официальный лаунчер.'),
 ...[['Личный кабинет','profile'],['Бумбокс','music'],['Обращения','support'],['Скачать клиент','download'],['Купить GTA V','buy'],['Проверить обновления Orbit','release']].map(([label,key])=>button(label+' ↗',()=>post(key)))
 ])
}
function toastMissing(){dialog.close();toast('Обработчик RAGE MP не найден')}
function direct(){return rage&&localStorage.mode==='rage'}
function setMode(mode){localStorage.mode=mode;dialog.close();render()}
$('mode').onclick=$('settings').onclick=settings
$('play').onclick=()=>{
 if(direct()){
  if(!current()?.online||offline)return toast('Нет актуального адреса доступного сервера')
  post(current().id)
 }else if(official)post('official')
 else settings()
}
function toggle(value){choosing=value;render()}
$('home').onclick=()=>toggle(false)
$('select').onclick=$('servers').onclick=()=>toggle(!choosing)
$('more').onclick=()=>choosing?toggle(false):post(offline?'ready':'news')
document.onkeydown=e=>{if(e.key==='Escape'&&!dialog.open)toggle(false)}
function render(){
 const s=current(), cards=$('cards')
 $('mode').textContent=(direct()?'RAGE MP · экспериментально':official?'Через официальный лаунчер':'Указать путь к клиенту')+'  ›'
 if(s){
  $('name').textContent=s.name.toUpperCase()
  $('online').replaceChildren(...(offline?[node('span','Данные устарели')]:s.online?[node('span','','dot'),node('b',num(s.players)),node('span','из '+num(s.max)+' игроков')]:[node('span','Сервер недоступен')]))
  $('status').replaceChildren(node('span','','dot'),node('span','Онлайн на '+list.length+' серверах  ·  '+num(list.reduce((a,b)=>a+b.players,0))+' игроков'))
 }
 if(offline){
  $('status').textContent='Нет свежих данных с сайта'
  $('online').textContent='Онлайн недоступен'
 }
 $('home').classList.toggle('active',!choosing)
 $('servers').classList.toggle('active',choosing)
 $('heading').textContent=choosing?'Выбор сервера':'Новости проекта'
 $('more').textContent=choosing?'К новостям  ·  Esc':offline?'Повторить':'Все новости ↗'
 cards.replaceChildren();cards.classList.toggle('grid',choosing)
 if(choosing){
  for(const item of [...list].sort((a,b)=>Number(fav.has(b.id))-Number(fav.has(a.id)))){
   const row=node('div','','row'+(item.id===s.id?' selected':''))
   const choose=button(item.name,()=>{localStorage.server=item.id;toggle(false)})
   choose.append(node('small',offline?'—':item.online?num(item.players)+' / '+num(item.max):'Недоступен'))
   const star=button(fav.has(item.id)?'★':'☆',()=>{
    if(!fav.delete(item.id))fav.add(item.id)
    localStorage.favorites=JSON.stringify([...fav]);render()
   },'star')
   star.title='Избранное';row.append(choose,star);cards.append(row)
  }
  if(!list.length)cards.append(button('Обновить список',()=>post('ready')))
 }else{
  const fallback=[['Личный кабинет','profile'],['С чего начать','wiki'],['Все новости','news']]
  for(let i=0;i<3;i++){
   const article=news[i], title=article?.title||fallback[i][0]
   const art=/приз|подар|розыг/i.test(title)?2:/зим|снег/i.test(title)?1:i===2?0:i
   const card=button('',()=>post(article?.id||fallback[i][1]),'card')
   card.style.setProperty('--x',art*50+'%');card.style.setProperty('--y',art===1?'14%':'55%')
   const date=article?new Date(article.date.slice(0,10)+'T12:00').toLocaleDateString('ru',{day:'numeric',month:'long'}):'GTA5RP'
   card.append(node('small',date),node('span',title.replace(/\p{Extended_Pictographic}|\ufe0f/gu,'').trim()),node('span','↗','arrow'));cards.append(card)
  }
 }
}
chrome.webview.addEventListener('message',({data:d})=>{
 if(d.error||d.started)return toast(d.error||d.started)
 if('official' in d){official=d.official;rage=d.rage;if(dialog.open&&$('title').textContent==='Настройки')settings()}
 if(d.list||d.offline){
  offline=!!d.offline
  if(d.list){list=d.list;news=d.news}
  if(first){first=false;post('preview')}
 }
 render()
})
render();post('ready');setInterval(()=>post('refresh'),120000)

