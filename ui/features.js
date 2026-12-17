let version='',available='',unsigned=false,progress=null,project=null,system={},tab='launcher',slide=0
const excerpts={},expanded=new Map()
const clean=t=>t.replace(/\p{Extended_Pictographic}|\ufe0f/gu,'').trim()
const stamp=s=>new Date(s.includes('T')?s:s.slice(0,10)+'T12:00').toLocaleDateString('ru',{day:'numeric',month:'long',year:'numeric'})
function cover(article){
 const img=node('img')
 img.alt=''
 img.referrerPolicy='no-referrer'
 img.onerror=()=>img.remove()
 if(/^https:\/\/storage\.gta5rp\.com\/images\/news\//.test(article.image))img.src=article.image
 return img
}
function homepage(){
 const items=project?.length?project:news
 const hero=node('div','','headline')
 content.append(hero)
 if(!items.length){
  hero.append(node('h2',offline?'Не удалось получить новости':'Загружаем новости…'),button('Обновить',()=>post('refresh')))
  return
 }
 const pick=items[slide%Math.min(4,items.length)]
 const dots=node('div','','dots')
 items.slice(0,4).forEach((a,i)=>{
  const dot=button('',()=>{slide=i;render()},a===pick?'current':'')
  dot.title=clean(a.title)
  dots.append(dot)
 })
 hero.append(cover({...pick,image:pick.large||pick.image}),node('b','Новости, '+stamp(pick.date)),node('h1',clean(pick.title)),button('Читать новость',()=>post(pick.id),'read'),dots)
 content.append(heading('Свежее','Все новости  ›',()=>navigate('news')))
 const fresh=node('div','','fresh')
 for(const a of items.filter(x=>x!==pick).slice(0,3)){
  const card=button('',()=>post(a.id))
  const text=node('div',clean(a.title))
  text.append(node('small',stamp(a.date)))
  card.append(cover(a),text);fresh.append(card)
 }
 content.append(fresh)
}
function segments(values,active,select){
 const group=node('div','','segments')
 for(const [id,label] of Object.entries(values))group.append(button(label,()=>select(id),id===active?'chosen':''))
 return group
}
function checkUpdates(){
 if(progress!==null)return
 historyData=null
 post('history')
 render()
}
function updateBar(){
 const btn=$('updateNow')
 btn.hidden=!available&&progress===null
 btn.disabled=progress!==null
 btn.textContent=progress===null?'↓  Обновить до '+available:progress<100?'Загрузка  '+progress+'%':'Перезапуск…'
 btn.onclick=()=>popup('Обновить до '+available+'?',[
  node('p','Лаунчер загрузит подписанную версию с GitHub и перезапустится. Игра останется открытой.'),
  button('Обновить и перезапустить',()=>{dialog.close();post('install')}),
  button('Позже',()=>dialog.close())])
}
function updateNote(){
 return progress!==null?'Обновление…':!historyData?'Проверяем GitHub…':!historyData.length?'GitHub недоступен':unsigned?'Новый выпуск без проверенной подписи':available?'Доступна версия '+available:'Установлена актуальная версия'
}
function changes(body){
 const groups={},intro=[]
 let key=''
 for(const line of body.split('\n')){
  const heading=line.match(/^## (Добавлено|Изменено|Исправлено)/)
  if(heading){key=heading[1];groups[key]=[]}
  else if(key&&line.startsWith('- '))groups[key].push(line.slice(2))
  else if(!key&&line.trim())intro.push(line)
 }
 return {intro:intro.join(' '),groups}
}
function showUpdates(){
 const gameTab=tab==='game'
 const top=node('div','','line top')
 const title=node('div')
 title.append(node('h2','Обновления'),node('small',gameTab?'Публикации GTA5RP об игре и событиях':'Релизы лаунчера с GitHub'))
 top.append(title,segments({game:'Игра',launcher:'Лаунчер'},tab,id=>{tab=id;render();content.scrollTop=0}))
 content.append(top)
 const data=gameTab?project:historyData
 if(!data?.length){
  content.append(node('p',data?'Не удалось загрузить список':'Загружаем историю…'))
  if(data)content.append(button('Повторить',()=>post(gameTab?'projects':'history')))
  return
 }
 data.forEach((item,index)=>{
  const key=item.tag||item.id
  const wrapper=node('div','','entry')
  const date=node('time',stamp(item.date))
  const box=node('details')
  box.open=expanded.get(key)??index===0
  const summary=node('summary')
  const flag=node('div','','flags')
  flag.append(node('b',item.tag||'GTA5RP'))
  if(item.tag==='v'+version)flag.append(node('span','Установлена'))
  const {intro,groups}=changes(item.body||'')
  const count=Object.values(groups).flat().length
  flag.append(node('small',count?count+' изм.':''))
  summary.append(flag,node('h3',gameTab?clean(item.title):'GTA5RP Launcher '+item.tag.slice(1)))
  if(intro)summary.append(node('small',intro.split('. ')[0]))
  box.append(summary)
  if(gameTab){
   const text=node('p',excerpts[key]??'Загрузка…')
   text.id='excerpt'+key
   box.append(text,button('Открыть публикацию ↗',()=>post(key),'read'))

  }else if(count){
   const grid=node('div','','changes')
   for(const [label,lines] of Object.entries(groups)){
    const col=node('div'), head=node('b',label)
    head.append(node('small',String(lines.length)))
    col.append(head)
    for(const text of lines)col.append(node('p',text))
    grid.append(col)
   }
   box.append(grid)
  }else box.append(node('p',intro.split('. ').slice(1).join('. ')||'Описание доступно на GitHub.'))
  box.ontoggle=()=>{
   expanded.set(key,box.open)
   if(box.open&&gameTab&&!(key in excerpts)&&box.isConnected)post('excerpt:'+key)
  }
  wrapper.append(date,box);content.append(wrapper)
 })
}
function showSettings(){
 const shell=node('div','','prefs'),nav=node('div','','subnav'),panels=node('div','','panels')
 shell.append(nav,panels);content.append(shell)
 nav.append(node('h2','Настройки'))
 const links=[]
 function group(title,symbol){
  const block=node('div','','block')
  const h=node('h3',title)
  const link=button(title,()=>h.scrollIntoView({block:'start',behavior:document.body.classList.contains('still')?'instant':'smooth'}))
  link.prepend(icon(symbol))
  links.push([link,h]);nav.append(link);panels.append(h,block)
  if(symbol==='monitor'){block.append(diagnostics());return}
  if(symbol==='paintbrush'){block.append(themePanel());return}
  return (key,desc,control)=>{
   const row=node('div','','pref'),text=node('div')
   text.append(node('b',key),node('small',desc))
   if(control?.tagName==='BUTTON'){
    const symbol={'Найти':'search','Выбрать':'folder','Изменить':'folder','Проверить':'refresh-cw','Обновить':'download'}[control.textContent]
    if(symbol)control.prepend(icon(symbol))
   }
   if(desc&&/^[a-z]:/i.test(desc))text.classList.add('path')
   row.append(text);if(control)row.append(control)
   block.append(row)
  }
 }
 function togglePref(name,def=false){
  const sw=node('input');sw.type='checkbox';sw.checked=(localStorage[name]??String(def))==='true'
  sw.onchange=()=>{localStorage[name]=sw.checked;appearance()}
  return sw
 }
 const gameRows=group('Игра','gamepad-2')
 for(const g of system.games||[])gameRows('GTA V '+g.edition,g.dir,node('small',g.active?'В RAGE MP':'Найдена'))
 gameRows('Поиск GTA V','Установки Steam и путь в RAGE MP',button('Найти',()=>{post('system');toast('Проверяем папки игры')}))
 gameRows('Официальный клиент',official?system.official:'Укажите GTA5RPLauncher.exe',button('Изменить',()=>post('choose')))
 gameRows('RAGE Multiplayer',system.ragePath||'Путь не найден',button(rage?'Изменить':'Выбрать',()=>post('pickRage')))
 gameRows('Подключение',direct()?'Играть сразу на выбранном сервере':'Выбор сервера в официальном клиенте',segments({rage:'RAGE MP',official:'GTA5RP'},direct()?'rage':'official',id=>{
  if(pending)return toast('Дождитесь запуска игры')
  localStorage.launchMode=id;render()
 }))
 const launcher=group('Лаунчер','rocket')
 launcher('Сворачивать после запуска','При обнаружении запущенной GTA V',togglePref('minimize'))
 launcher('Проверять обновления','Проверка GitHub при запуске. Установка по кнопке.',togglePref('check',true))
 launcher('Версия '+version,updateNote(),button(available?'Обновить':'Проверить',()=>available?$('updateNow').click():checkUpdates()))
 group('Оформление','paintbrush')
 const ui=group('Интерфейс','palette')
 ui('Заставка','Показывать логотип при запуске',togglePref('intro',true))
 ui('Предпросмотр заставки','Нажмите Esc, чтобы пропустить',button('Показать',()=>opening(true)))
 ui('Обложки новостей','Изображения с сайта GTA5RP',togglePref('covers',true))
 ui('Анимации','Движение логотипа и переходы между разделами',segments({system:'Как в системе',true:'Все',false:'Минимум'},localStorage.motion||'true',value=>{
  localStorage.motion=value;appearance();render()
 }))
 group('Компьютер','monitor')
 const about=group('О лаунчере','info')
 about('GTA5RP Launcher '+version,'Неофициальное приложение для Windows x64',button('GitHub ↗',()=>post('release')))
 about('Поддержка', 'Обращения на сайте GTA5RP',button('Открыть ↗',()=>post('support')))
 about('Установка','Загрузка официального клиента',button('Скачать ↗',()=>post('download')))
 about('GTA V','Магазин по ссылке с сайта GTA5RP',button('Купить ↗',()=>post('buy')))
 content.onscroll=()=>{
  const active=content.scrollHeight-content.clientHeight-content.scrollTop<3?links.at(-1):links.filter(([,h])=>h.getBoundingClientRect().top<=content.getBoundingClientRect().top+42).at(-1)||links[0]
  for(const entry of links)entry[0].classList.toggle('chosen',entry===active)
 }
 content.onscroll()
}
function appearance(){
 if(/^#[a-f0-9]{6}$/i.test(localStorage.tint))document.body.style.setProperty('--accent',localStorage.tint)
 document.body.dataset.accent=localStorage.accent||'orange'
 document.body.classList.toggle('still',localStorage.motion==='false'||(localStorage.motion==='system'&&matchMedia('(prefers-reduced-motion: reduce)').matches))
 document.body.classList.toggle('plain',localStorage.covers==='false')
}
