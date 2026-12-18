let desktop={},mini=false,retry=false,query='',lastTick=0,liveSession=null
const timings={},sessionKey='playHistory'
const settingKeys=['motion','minimize','check','intro','covers','tint','accent','season','scheme','glass','scale','alerts','rotate','tray','ping','launchMode','edition']
function storedArray(key){
 try{const items=JSON.parse(localStorage[key]||'[]');return Array.isArray(items)?items:[]}catch{return []}
}
let lastSave=0
function recordSession(playing,now=Date.now()){
 if(liveSession&&(!playing||liveSession.edition!==playing||now-lastTick>15000||now<lastTick))saveSession()
 if(!playing){lastTick=0;liveSession=null;return}
 if(!liveSession||liveSession.edition!==playing||now-lastTick>15000||now<lastTick){
  lastSave=0
  liveSession={start:now,end:now,edition:playing}
 }
 lastTick=now
 liveSession.end=now
 if(now-lastSave>=30000)saveSession()
}
function saveSession(){
 if(!liveSession||lastSave===liveSession.end)return
 const now=lastSave=liveSession.end
 const history=storedArray(sessionKey).filter(s=>s.end>now-100*86400000&&s.start!==liveSession.start)
 history.unshift(liveSession)
 localStorage[sessionKey]=JSON.stringify(history.slice(0,2000))
}
function timeSince(history,from,until){
 const intervals=history.filter(s=>s.end>from&&s.start<until).sort((a,b)=>a.start-b.start)
 let total=0,cursor=from
 for(const s of intervals){
  const end=Math.min(until,s.end)
  total+=Math.max(0,end-Math.max(cursor,s.start))
  cursor=Math.max(cursor,end)
 }
 return total
}
function duration(ms){
 const minutes=Math.floor(ms/60000)
 if(!minutes)return ms?'< 1 мин':'0 мин'
 return (minutes>=60?Math.floor(minutes/60)+' ч ':'')+minutes%60+' мин'
}
function sessionPanel(){
 saveSession()
 const panel=node('div','','sessions')
 panel.append(node('h3','Время в GTA V'))
 const now=new Date(),today=new Date(now.getFullYear(),now.getMonth(),now.getDate())
 const monday=new Date(today);monday.setDate(today.getDate()-(today.getDay()+6)%7)
 const history=storedArray(sessionKey)
 const stats=node('div','','sessionStats')
 for(const [text,start] of [['Сегодня',today],['Эта неделя',monday],['Этот месяц',new Date(now.getFullYear(),now.getMonth(),1)]]){
  const stat=node('div')
  stat.append(node('small',text),node('b',duration(timeSince(history,+start,+now))))
  stats.append(stat)
 }
 panel.append(stats,node('small','Учитывается время работы GTA V при открытом лаунчере, включая режим в трее.'))
 const recent=history.filter(s=>s.end>s.start).slice(0,5)
 for(const s of recent){
  const row=node('div','','article')
  row.append(node('span',new Date(s.start).toLocaleString('ru',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'})+' · '+s.edition),node('small',duration(s.end-s.start)))
  panel.append(row)
 }
 content.append(panel)
}
function failure(message){
 const errors=storedArray('failures')
 errors.unshift({id:'err'+Date.now(),date:new Date().toISOString(),title:'Ошибка лаунчера',desc:message,kind:'circle-alert'})
 localStorage.failures=JSON.stringify(errors.slice(0,5))
 noticeCount()
 toast(message)
}
function showFailure(message){
 popup('Диагностика запуска',[
  node('p',message),
  node('p',!selectedGame()?'Укажите папку GTA V в настройках.':!rage?'Выберите ragemp_v.exe в настройках.':offline?'Обновите список серверов и проверьте соединение.':'Проверьте окно RAGE MP и вход в игровой магазин. Если процесс уже открыт, дождитесь запуска или закройте его перед повторной попыткой.'),
  button('Открыть настройки',()=>{dialog.close();navigate('settings')})
 ])
}
function refreshPing(){
 const selected=current()
 if(localStorage.ping==='true'&&selected?.online&&!offline)post('ping:'+selected.id)
}
function pingText(){
 const value=timings[current()?.id]
 return localStorage.ping!=='true'||offline?'':value==null?' · ICMP —':' · '+value+' мс'
}
function miniView(){
 const area=$('miniView'),s=current()
 area.replaceChildren()
 const controls=node('div','','miniTop')
 controls.append(node('b','GTA5RP'),node('small',game?'В игре · '+game:pending?'Запуск…':'Быстрый вход'))
 for(const [title,glyph,action] of [['Полное окно','panel-top','full'],['Свернуть','minus','min'],['Закрыть','x','close']]){
  const el=button('',()=>post(action));el.append(icon(glyph));el.setAttribute('aria-label',title);controls.append(el)
 }
 const picker=node('select')
 picker.setAttribute('aria-label','Сервер')
 for(const item of [...list].sort((a,b)=>Number(fav.has(b.id))-Number(fav.has(a.id)))){
  const opt=node('option',item.name);opt.value=item.id;opt.selected=item.id===s?.id;picker.append(opt)
 }
 picker.disabled=!!pending
 picker.onchange=()=>choose(list.find(i=>i.id===picker.value))
 const info=node('div','','miniInfo')
 info.append(picker,node('small',s&&s.online&&!offline?num(s.players)+' / '+num(s.max)+pingText():'Нет данных'))
 area.append(controls,info)
 if(s)area.append(track(s))
 if(!offline)area.append(node('small',game?'Сервер для следующего запуска':pending?'Ожидаем запуск GTA V':direct()?'Прямой вход через RAGE MP':'Выбор сервера в официальном клиенте'))
 if(offline)area.append(button('Обновить список',()=>post('refresh')))
}
function setMini(value){
 mini=value
 document.body.classList.toggle('mini',value)
 $('noticeTray').hidden=true
 $('notices').setAttribute('aria-expanded','false')
 post('scale:'+(value?'100':localStorage.scale||'100'))
 if(value)miniView()
 else render()
}
function configureExtras(){
 const body=document.body
 body.classList.toggle('light',localStorage.scheme==='light'||(localStorage.scheme==='auto'&&matchMedia('(prefers-color-scheme:light)').matches))
 body.classList.toggle('solid',localStorage.glass==='false')
 const season=localStorage.season||'off'
 body.classList.toggle('winter',season==='on'||season==='auto'&&[11,0,1].includes(new Date().getMonth()))
 post('scale:'+(mini?'100':localStorage.scale||'100'))
}
function resetPreferences(){
 if(pending)return toast('Дождитесь запуска игры')
 popup('Восстановить настройки?',[
  node('p','Вернутся стандартное оформление, режим запуска и уведомления. Автозапуск отключится. Пути, история и избранное сохранятся.'),
  button('Восстановить',()=>{
   for(const k of settingKeys)localStorage.removeItem(k)
   if(desktop.startup)post('autoOff')
   document.body.style.removeProperty('--accent')
   query='';dialog.close();appearance();render()
  }),button('Отмена',()=>dialog.close())])
}
function searchSettings(nav,links,panels){
 const input=node('input')
 input.type='search';input.placeholder='Поиск настроек';input.value=query
 input.setAttribute('aria-label','Поиск настроек')
 nav.children[0].after(input)
 const empty=node('p','Нет подходящих настроек')
 panels.append(empty)
 function apply(){
  let count=0
  for(const [link,h] of links){
   const block=h.nextElementSibling
   const entire=h.textContent.toLowerCase().includes(query)
   for(const row of block.children)row.hidden=!entire&&!row.textContent.toLowerCase().includes(query)
   link.hidden=h.hidden=block.hidden=![...block.children].some(el=>!el.hidden)
   if(!block.hidden)count++
  }
  empty.hidden=!!count
 }
 input.oninput=()=>{query=input.value.toLowerCase().trim();apply();content.scrollTop=0;content.onscroll?.()}
 apply()
}
function customSwitch(checked,onChange){
 const sw=node('input');sw.type='checkbox';sw.checked=checked
 sw.onchange=()=>onChange(sw.checked)
 return sw
}
function options(key,choices,def){
 return segments(choices,localStorage[key]||def,value=>{localStorage[key]=value;appearance();render()})
}
function animatePage(){
 if(document.body.classList.contains('still'))return
 content.animate([{opacity:.4,transform:'translateY(5px)'},{opacity:1,transform:'none'}],{duration:210,easing:'ease-out'})
}
function initTips(){
 const tip=node('div','','hintBubble')
 tip.hidden=true
 tip.setAttribute('aria-hidden','true')
 document.body.append(tip)
 let target=null,delay
 function hide(){clearTimeout(delay);tip.hidden=true;target=null}
 function show(el){
  if(el===target)return
  hide()
  if(!el||dialog.open)return
  target=el
  delay=setTimeout(()=>{
   if(!el.isConnected||dialog.open)return hide()
   tip.textContent=el.dataset.tip||el.getAttribute('aria-label')
   tip.hidden=false
   const rect=el.getBoundingClientRect()
   tip.style.left=Math.max(8,Math.min(innerWidth-tip.offsetWidth-8,rect.left+(rect.width-tip.offsetWidth)/2))+'px'
   tip.style.top=(rect.bottom+tip.offsetHeight+12<innerHeight?rect.bottom+7:rect.top-tip.offsetHeight-7)+'px'
  },420)
 }
 const selector='button[aria-label],[data-tip]'
 document.addEventListener('pointerover',e=>show(e.target.closest(selector)))
 document.addEventListener('pointerout',e=>{if(target&&!target.contains(e.relatedTarget))hide()})
 document.addEventListener('focusin',e=>show(e.target.matches(':focus-visible')?e.target.closest(selector):null))
 document.addEventListener('focusout',hide)
 for(const event of ['pointerdown','keydown','blur','resize','scroll'])window.addEventListener(event,hide,true)
}
function initDesktop(){
 window.addEventListener('pagehide',saveSession)
 $('compact').onclick=()=>post('mini')
 $('hideTray').onclick=()=>post('tray')
 matchMedia('(prefers-color-scheme:light)').addEventListener('change',configureExtras)
 initTips()
 $('status').dataset.tip='Общий онлайн GTA5RP'
 $('mode').dataset.tip='Настройки запуска. ICMP показывает время ответа хоста, если оно доступно.'
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&mini&&!dialog.open)post('full')})
 setInterval(()=>{
  if(document.hidden||mini||page!=='home'||dialog.open||localStorage.rotate==='false'||document.body.classList.contains('still'))return
  const hero=content.querySelector('.headline')
  if(!hero||hero.matches(':hover,:focus-within'))return
  const n=hero.querySelectorAll('.dots button').length
  if(n>1){slide=(slide+1)%n;content.replaceChildren();homepage()}
 },11000)
 setInterval(()=>{if(!document.hidden)refreshPing()},30000)
 setInterval(()=>{if(page==='profile'&&!document.hidden)render()},30000)
}
