let patches=null
let version='',available='',unsigned=false,progress=null,project=null,system={},tab='game',slide=0
const excerpts={},expanded=new Map()
const clean=t=>t.replace(/\p{Extended_Pictographic}|\ufe0f/gu,'').trim()
const stamp=s=>new Date(s.includes('T')?s:s.slice(0,10)+'T12:00').toLocaleDateString('ru',{day:'numeric',month:'long',year:'numeric'})
function cover(article){
 const img=node('img')
 img.alt=''
 img.referrerPolicy='no-referrer'
 img.onerror=()=>img.remove()
 loadPicture(img,article.image)
 return img
}
function feedKey(){return JSON.stringify([(project?.length?project:news).slice(0,4),!!cacheNews,localStorage.covers])}
function homepage(){
 const items=project?.length?project:news
 const hero=node('div','','headline')
 content.append(hero)
 if(!items.length){
  hero.append(node('h2',offline?'Не удалось получить новости':'Загружаем новости…'),button('Обновить',()=>post('refresh')))
  return
 }
 hero.dataset.feed=feedKey()
 const pick=items[slide%Math.min(4,items.length)]
 const dots=node('div','','dots')
 items.slice(0,4).forEach((a,i)=>{
  const dot=button('',()=>switchSlide(i),a===pick?'current':'')
  dot.setAttribute('aria-label',clean(a.title))
  dot.setAttribute('aria-pressed',String(a===pick));dots.append(dot)
 })
 hero.append(cover({...pick,image:pick.large||pick.image}),node('b',(cacheNews?'Сохранено · ':'Новости, ')+stamp(pick.date)),node('h1',clean(pick.title)),button('Читать новость',()=>post(pick.id),'read'),dots)
 content.append(heading('Свежее','Все новости  ›',()=>navigate('news')))
 const fresh=node('div','','fresh')
 fillFresh(fresh,items,pick)
 content.append(fresh)
}
function fillFresh(fresh,items,pick){
 for(const a of items.filter(x=>x!==pick).slice(0,3)){
  const card=button('',()=>post(a.id))
  const text=node('div',clean(a.title))
  text.append(node('small',stamp(a.date)))
  card.append(cover(a),text);fresh.append(card)
 }
}
function segments(values,active,select){
 const group=node('div','','segments')
 for(const [id,label] of Object.entries(values))group.append(button(label,()=>select(id),id===active?'chosen':''))
 return group
}
let checkingRelease=false,releaseFailed=false
function syncReleaseMonitor(){
 const enabled=localStorage.check!=='false'
 post(enabled?'watchReleases':'stopReleases')
 if(enabled)checkUpdates()
}
function checkUpdates(manual=false){
 if(progress!==null||checkingRelease)return
 requested=manual
 checkingRelease=true
 post('history')
 if(page==='settings')render()
}
function updateBar(){
 const btn=$('updateNow')
 btn.hidden=!available&&progress===null
 btn.disabled=progress!==null
 btn.classList.toggle('available',!!available)
 btn.textContent=progress===null?(available?'Обновить до '+available:''):progress<100?'Загрузка  '+progress+'%':'Перезапуск…'
 if(btn.hidden)return
 btn.prepend(icon('download'))
 const offered=available
 btn.onclick=()=>popup('Обновить до '+offered+'?',[
  node('p','Лаунчер загрузит подписанную версию с GitHub и перезапустится. Игра останется открытой.'),
  button('Обновить и перезапустить',()=>{dialog.close();if(offered===available)post('install:'+offered);else toast('Список обновлений изменился. Выберите версию заново.')}),
  button('Позже',()=>dialog.close())])
}
function updateNote(){
 return progress!==null?'Обновление…':checkingRelease?'Проверяем GitHub…':releaseFailed?'Не удалось проверить GitHub':!historyData?'Проверка ещё не выполнялась':!historyData.length?'GitHub недоступен':unsigned?'Новый выпуск без проверенной подписи':available?'Доступна версия '+available:'Установлена актуальная версия'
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
let archiveYear='',archivePage=0
const pageSize=20
function archiveSlice(items){
 const years=[...new Set(items.map(item=>item.date.slice(0,4)))]
 if(!years.includes(archiveYear))archiveYear=''
 const filtered=items.filter(item=>item.date.startsWith(archiveYear))
 const last=Math.ceil(filtered.length/pageSize)-1
 archivePage=Math.min(archivePage,last)
 const start=archivePage*pageSize
 const controls=node('div','','archiveBar')
 const year=node('select')
 year.setAttribute('aria-label','Год публикации')
 for(const value of ['',...years])year.add(new Option(value||'Все годы',value,false,value===archiveYear))
 function go(page){archivePage=page;render();content.scrollTop=0}
 year.onchange=()=>{archiveYear=year.value;go(0)}
 controls.append(year,node('small',(start+1)+'–'+Math.min(start+pageSize,filtered.length)+' из '+filtered.length))
 for(const [label,page] of [['В начало',0],['Назад',archivePage-1],['Далее',archivePage+1],['В конец',last]]){
  const btn=button(label,()=>go(page))
  btn.disabled=page<0||page>last||page===archivePage
  controls.append(btn)
 }
 content.append(controls)
 return filtered.slice(start,start+pageSize)
}
function showUpdates(){
 const gameTab=tab==='game'
 const top=node('div','','line top')
 const title=node('div')
 title.append(node('h2','Обновления'),node('small',gameTab?(patches===null?'Загружаем Dev Blog…':patches.length?'Dev Blog GTA5RP · '+patches.at(-1).date.slice(0,4)+'–'+patches[0].date.slice(0,4):'Dev Blog недоступен · новости проекта'):'Релизы лаунчера с GitHub'))
 if(gameTab&&cacheBlog)title.lastChild.textContent+=' · копия от '+stamp(cacheBlog)
 if(gameTab){
  const tools=node('div','','blogTools')
  const refresh=button('',()=>post('devRefresh'))
  refresh.append(icon('refresh-cw'));refresh.setAttribute('aria-label','Обновить журнал')
  tools.append(button('Dev Blog ↗',()=>post('devblog')),refresh)
  top.append(title,tools)
 }else top.append(title)
 top.append(segments({game:'Игра',launcher:'Лаунчер'},tab,id=>{tab=id;render();content.scrollTop=0}))
 content.append(top)
 const data=gameTab?(patches?.length?archiveSlice(patches):gameArticles()):historyData
 if(!gameTab&&releaseFailed&&data?.length)content.append(node('p','GitHub недоступен. Показана сохранённая история.'))
 if(!data?.length){
  content.append(node('p',data?'Не удалось загрузить список':'Загружаем историю…'))
  if(data)content.append(button('Повторить',()=>post(gameTab?'devRefresh':'history')))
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
  flag.append(node('b',item.tag||item.date.slice(5,10).split('-').reverse().join('.')))
  if(gameTab)flag.append(node('span',item.lines?'Dev Blog':'Новость','kind'))
  if(item.tag==='v'+version)flag.append(node('span','Установлена'))
  const {intro,groups}=changes(item.body||'')
  const count=Object.values(groups).flat().length
  flag.append(node('small',count?count+' изм.':''),icon('chevron-down'))
  const categories=item.lines?.filter(line=>!line.startsWith('- '))
  const heading=categories?.length>1?'Обновление GTA5RP':categories?.[0]
  summary.append(flag,node('h3',gameTab?heading||clean(item.title):'GTA5RP Launcher '+item.tag.slice(1)))
  if(item.lines)summary.append(node('small',clean(item.title),'previewPatch'))
  if(intro)summary.append(node('small',intro.split('. ')[0]))
  box.append(summary)
  if(gameTab){
   const text=node('div','','patch')
   text.id='excerpt'+key
   box.append(text)
   if(box.open&&key in excerpts)fillGame(text,key)
   else text.textContent='Загружаем изменения…'

  }else if(count){
   const grid=node('div','','changes')
   for(const [label,lines] of Object.entries(groups)){
    const col=node('div'), head=node('b',label)
    const glyph={'Добавлено':'plus','Изменено':'refresh-cw','Исправлено':'wrench'}[label]
    col.dataset.type=glyph
    head.prepend(icon(glyph))
    head.append(node('small',String(lines.length)))
    col.append(head)
    for(const text of lines)col.append(node('p',text))
    grid.append(col)
   }
   box.append(grid)
  }else box.append(node('p',intro.split('. ').slice(1).join('. ')||'Описание доступно на GitHub.'))
  box.ontoggle=()=>{
   expanded.set(key,box.open)
   if(box.open&&gameTab&&box.isConnected){
    const text=$('excerpt'+key)
    if(!(key in excerpts))post('excerpt:'+key)
    else if(!text.childElementCount)fillGame(text,key)
   }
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
  if(symbol==='paintbrush'){block.append(themePanel())}
  return (key,desc,control)=>{
   const row=node('div','','pref'),text=node('div')
   text.append(node('b',key),node('small',desc))
   if(control?.tagName==='BUTTON'){
    const symbol={'Указать папку':'folder','Изменить':'folder','Проверить':'refresh-cw','Обновить':'download'}[control.textContent]
    if(symbol)control.prepend(icon(symbol))
   }
   if(desc&&/^[a-z]:/i.test(desc))text.classList.add('path')
   if(control?.matches('input[type=checkbox]')){control.setAttribute('role','switch');control.setAttribute('aria-label',key)}
   row.append(text);if(control)row.append(control)
   block.append(row)
  }
 }
 function togglePref(name,def=false){
  const sw=node('input');sw.type='checkbox';sw.checked=(localStorage[name]??String(def))==='true'
  sw.onchange=()=>{localStorage[name]=sw.checked;if(name==='check')syncReleaseMonitor();appearance();noticeCount();refreshPing();launchStatus()}
  return sw
 }
 const gameRows=group('Игра','gamepad-2')
 if(!games.length)gameRows('GTA V не найдена','Выберите папку с GTA5.exe или GTA5_Enhanced.exe',button('Указать папку',()=>post('pickGame')))
 for(const g of games){
  const platform={steam:'Steam',egs:'Epic Games',rgl:'Rockstar'}[g.platform]
  const title='GTA V '+g.edition+(platform?' · '+platform:'')
  const active=selectedGame()?.edition===g.edition
  const control=active?node('small',game?'Следующий запуск':'Выбрана'):button('Выбрать',()=>selectEdition(g.edition))
  if(active)control.prepend(icon('check'))
  gameRows(title,g.dir,direct()?control:node('small','Найдена'))
 }
 gameRows('Официальный клиент',official?system.official:'Укажите GTA5RPLauncher.exe',button('Изменить',()=>post('choose')))
 gameRows('RAGE Multiplayer',system.ragePath||'Путь не найден',button(rage?'Изменить':'Выбрать',()=>post('pickRage')))
 gameRows('Подключение',direct()?'Играть сразу на выбранном сервере':'Выбор сервера в официальном клиенте',segments({rage:'RAGE MP',official:'GTA5RP'},direct()?'rage':'official',id=>{
  if(pending)return toast('Дождитесь запуска игры')
  localStorage.launchMode=id;render()
 }))
 const launcher=group('Лаунчер','rocket')
 launcher('Автозапуск с Windows','Открывать в трее при входе в систему',customSwitch(!!desktop.startup,on=>post(on?'autoOn':'autoOff')))
 launcher('Скрывать в трей','При автоматическом сворачивании после запуска игры',togglePref('tray'))
 launcher('GTA5RP Profit',desktop.profit||'Выберите GTA5RP Profit.exe',button('Изменить',()=>post('pickProfit')))
 if(desktop.profit)launcher('Открыть Profit','Запустить выбранное приложение',button('Открыть',()=>post('profit')))
 launcher('Сворачивать после запуска','При обнаружении запущенной GTA V',togglePref('minimize'))
 launcher('Проверять обновления','При запуске и каждые 30 секунд. Установка по кнопке.',togglePref('check',true))
 launcher('Версия '+version,updateNote(),button(available?'Обновить':'Проверить',()=>available?$('updateNow').click():checkUpdates(true)))
 gameRows('Пинг сервера','Время ответа по ICMP, если хост отвечает. В игре задержка может отличаться.',togglePref('ping'))
 launcher('Журнал диагностики','Последние 40 ошибок на этом компьютере',button('Открыть',showJournal))
 const look=group('Оформление','paintbrush')
 look('Тема','Цвет фона и панелей',options('scheme',{auto:'Как в системе',dark:'Тёмная',light:'Светлая'},'dark'))
 look('Прозрачность','Размытие под всплывающими окнами',togglePref('glass',true))
 look('Зимнее оформление','Автоматически с декабря по февраль',options('season',{auto:'Авто',on:'Вкл',off:'Выкл'},'off'))
 const ui=group('Интерфейс','palette')
 ui('Масштаб','Размер интерфейса',options('scale',{90:'90%',100:'100%',110:'110%',120:'120%'},'100'))
 ui('Счётчик уведомлений','Показывать число непрочитанных событий',togglePref('alerts',true))
 ui('Смена новостей','Менять обложку каждые 11 секунд',togglePref('rotate',true))
 ui('Заставка','Показывать логотип при запуске',togglePref('intro',true))
 ui('Предпросмотр заставки','Нажмите Esc, чтобы пропустить',button('Показать',()=>opening(true)))
 ui('Обложки новостей','Изображения с сайта GTA5RP',togglePref('covers',true))
 ui('Анимации','Движение логотипа и переходы между разделами',segments({system:'Как в системе',true:'Все',false:'Минимум'},localStorage.motion||'true',value=>{
  localStorage.motion=value;appearance();render()
 }))
 group('Компьютер','monitor')
 const about=group('О лаунчере','info')
 about('GTA5RP Launcher '+version,'Разработчик · poberezkij  /  Windows x64',button('GitHub ↗',()=>post('release')))
 about('Поддержка', 'Обращения на сайте GTA5RP',button('Открыть ↗',()=>post('support')))
 about('Установка','Загрузка официального клиента',button('Скачать ↗',()=>post('download')))
 about('GTA V','Магазин по ссылке с сайта GTA5RP',button('Купить ↗',()=>post('buy')))
 about('Сброс настроек','Сохранить пути, избранное и историю',button('Восстановить',resetPreferences))
 searchSettings(nav,links,panels)
 content.onscroll=()=>{
  const visible=links.filter(([el])=>!el.hidden)
  const active=content.scrollHeight-content.clientHeight-content.scrollTop<3?visible.at(-1):visible.filter(([,h])=>h.getBoundingClientRect().top<=content.getBoundingClientRect().top+42).at(-1)||visible[0]
  for(const entry of links)entry[0].classList.toggle('chosen',entry===active)
 }
 content.onscroll()
}
function appearance(){
 configureExtras()
 if(/^#[a-f0-9]{6}$/i.test(localStorage.tint))document.body.style.setProperty('--accent',localStorage.tint)
 const hex=localStorage.tint||'#ff943e'
 const rgb=[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16))
 document.body.style.setProperty('--ink',rgb[0]*.299+rgb[1]*.587+rgb[2]*.114>135?'#161419':'#fff')
 document.body.dataset.accent=localStorage.accent||'orange'
 document.body.classList.toggle('still',localStorage.motion==='false'||(localStorage.motion==='system'&&matchMedia('(prefers-reduced-motion: reduce)').matches))
 document.body.classList.toggle('plain',localStorage.covers==='false')
}


let requested=false
function gameArticles(){
 if(patches===null||patches.length)return patches
 return project?.filter(a=>!/розыгрыш|ч[её]рная пятница|скидк|распродаж|конкурс/i.test(a.title))
}
function topicIcon(title){
 for(const [pattern,name] of [
  [/зима|сезонный|езонный/i,'snowflake'],[/задани|контракт/i,'list-checks'],[/наград|приз/i,'gift'],
  [/бонус|преми|эконом/i,'coins'],[/рейтинг|соревн/i,'trophy'],[/кейс|предложени/i,'package-check'],
  [/оруж|ганпле|войн/i,'crosshair'],[/сем|фракц|перк/i,'shield'],[/мест|точк|карта/i,'map-pin'],
  [/транспорт|авто/i,'car-front'],[/бизнес/i,'briefcase-business'],[/сервер/i,'server'],
  [/исправл/i,'wrench'],[/интерфейс/i,'monitor']])if(pattern.test(title))return name
 return 'sparkles'
}
function fillGame(root,key){
 const lines=key.startsWith('p-')?excerpts[key]:excerpts[key].map(clean).filter(Boolean)
 const topics=[]
 const intro=[]
 let active=null
 const bullet=/^[•●▪–—-]\s*/
 for(const [i,line] of lines.entries()){
  if((key.startsWith('p-')&&!line.startsWith('- '))||(!bullet.test(line)&&line.length<100&&bullet.test(lines[i+1]||''))){
   active={title:line,items:[]}
   topics.push(active)
  }else if(active&&bullet.test(line))active.items.push(line.replace(bullet,''))
  else if(!active)intro.push(line)
 }
 const summary=root.parentElement.querySelector('summary')
 const counts=summary.querySelector('.flags small')
 const total=topics.reduce((s,t)=>s+t.items.length,0)
 counts.textContent=total?total+' изм.':''
 root.replaceChildren()
 if(intro.length)summary.append(node('small',intro[0]))
 if(topics.length){
  const tags=node('div','','tags'), columns=node('div','','topicGrid')
  const sides=[node('div'),node('div')],weights=[0,0]
  columns.append(...sides)
  for(const topic of topics){
   const panel=node('div','','topic'),head=node('b',topic.title)
   head.prepend(icon(topicIcon(topic.title)))
   head.append(node('small',String(topic.items.length)))
   if(!key.startsWith('p-')||topics.length>1)panel.append(head)
   const side=weights[0]<=weights[1]?0:1
   weights[side]+=135
   for(const line of topic.items){
    const p=node('p')
    weights[side]+=line.length+35
    for(const [i,part] of line.split(/(\$?\d+(?:[.,:]\d+)*(?:\s\d{3})*(?:%|\s(?:уровней|дней|часов|минут|секунд|главы))?)/gu).entries())
     p.append(i%2?node('mark',part):part)
    panel.append(p)
   }
   sides[side].append(panel)
   tags.append(node('span',topic.title))
  }
  if(!key.startsWith("p-"))summary.append(tags)
  if(topics.length===1)columns.classList.add("single")
  root.append(columns)
 }else if(lines.length>1)root.append(node('p',lines.slice(1).join(' ')))
 else if(!lines.length)root.append(node('p','Текст доступен на сайте GTA5RP.'))
 const source=button(key.startsWith('p-')?'Открыть в Dev Blog':'Открыть на GTA5RP',()=>post(key),'source')
 source.append(icon('external-link'))
 root.append(source)
}
