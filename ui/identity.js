function icon(name){
 const el=document.createElement('i')
 el.setAttribute('aria-hidden','true')
 el.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">'+glyphs[name]+'</svg>'
 return el
}
function readyIcons(){
 const names={home:'house',news:'newspaper',changes:'scroll-text',person:'user',gear:'settings',chat:'users',server:'server',refresh:'refresh-cw'}
 for(const el of document.querySelectorAll('[data-icon]'))el.replaceWith(icon(names[el.dataset.icon]||el.dataset.icon))
 for(const el of document.querySelectorAll('.links button'))el.append(icon('external-link'))
 for(const [name,id] of [['min','minus'],['max','square'],['close','x']])
  document.querySelector('[data-go='+name+']').replaceChildren(icon(id))
 $('dismiss').replaceChildren(icon('x'))
 const bell=$('notices')
 const tray=node('section','','notices')
 tray.id='noticeTray'
 tray.hidden=true
 document.body.append(tray)
 bell.setAttribute('aria-controls',tray.id)
 bell.setAttribute('aria-expanded','false')
 function hide(){tray.hidden=true;bell.setAttribute('aria-expanded','false')}
 bell.onclick=()=>{
  if(!tray.hidden)return hide()
  tray.hidden=false
  bell.setAttribute('aria-expanded','true')
  noticeCount()
 }
 document.addEventListener('pointerdown',e=>{if(!tray.contains(e.target)&&!bell.contains(e.target))hide()})
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!tray.hidden){e.stopImmediatePropagation();hide();bell.focus()}},true)
 window.addEventListener('resize',()=>{if(!tray.hidden)noticeCount()})
}
function noticeCount(){
 const tray=$('noticeTray')
 const read=new Set(storedArray('readItems'))
 const entries=(project||news).slice(0,3).map(a=>({id:a.id,title:clean(a.title),date:a.date,kind:'newspaper',open:()=>post(a.id)}))
 const latest=available||version
 if(latest){
  const release=historyData?.find(r=>r.tag==='v'+latest)
  entries.unshift({id:(available?'new':'installed')+latest,title:available?'Доступна версия '+latest:'Установлена версия '+latest,kind:'download',date:release?.date,
   desc:available?'Скачать с GitHub и перезапустить':release?.body?.split('\n')[0],
   open:()=>{if(available)$('updateNow').click();else{tab='launcher';navigate('updates')}}})
 }
 entries.unshift(...storedArray('failures').filter(item=>item?.desc).map(item=>({...item,kind:"circle-alert",open:()=>showFailure(item.desc)})))
 function mark(items){
  for(const entry of items)read.add(entry.id)
  localStorage.readItems=JSON.stringify([...read].slice(-100))
  noticeCount()
 }
 const count=entries.filter(e=>!read.has(e.id)).length
 $('badge').textContent=localStorage.alerts==='false'?'':count||''
 if(tray.hidden)return
 const bounds=$('notices').getBoundingClientRect()
 tray.style.right=Math.max(8,innerWidth-bounds.right)+'px'
 tray.style.top=document.querySelector('header').getBoundingClientRect().bottom+'px'
 const top=heading('Уведомления','Прочитать все',()=>mark(entries))
 top.querySelector('button').disabled=!count
 tray.replaceChildren(top)
 let group=''
 for(const entry of entries.sort((a,b)=>Date.parse(b.date||0)-Date.parse(a.date||0))){
  const date=new Date(entry.date||Date.now())
  const day=date.toDateString()===new Date().toDateString()?'Сегодня':date.toLocaleDateString('ru',{day:'numeric',month:'long',year:'numeric'})
  const type=entry.kind==='download'?'Лаунчер':entry.kind==='newspaper'?'Новости':'Ошибки'
  if(day!==group){group=day;tray.append(node('h3',day,'noticeDay'))}
  const row=button('',()=>{mark([entry]);$('notices').click();entry.open()},'notice '+(read.has(entry.id)?'':'unread'))
  const text=node('div'), label=node('b',entry.title)
  label.dataset.tip=entry.title
  text.append(node("small",type,"noticeType"),label)
  if(entry.desc)text.append(node('small',entry.desc))
  const time=node('small','')
  if(entry.date){
   const date=new Date(entry.date.replace(' ','T')),mins=Math.max(0,Math.floor((Date.now()-date)/60000))
   time.textContent=mins<1?'только что':mins<60?mins+' мин назад':mins<1440?Math.floor(mins/60)+' ч назад':date.toLocaleDateString('ru',{day:'numeric',month:'short'})
  }
  row.append(icon(entry.kind),text,time)
  tray.append(row)
 }
}
async function opening(replay=false){
 const veil=$('intro'), scene=$('introLogo'), brand=$('brand')
 if(veil.dataset.active)return
 if(!replay&&localStorage.intro==='false'){veil.hidden=true;return}
 const reduced=document.body.classList.contains('still')
 const light=document.body.classList.contains('light')
 const curtain=veil.querySelector('.curtain')
 const animations=[]
 let done=false
 function end(){
  if(done)return
  done=true
  veil.hidden=true
  delete veil.dataset.active
  document.removeEventListener('keydown',skip,true)
  veil.onclick=null
  for(const a of animations)a.cancel()
  scene.replaceChildren()
 }
 function skip(e){
  if(['Escape','Enter',' '].includes(e.key)){
   e.preventDefault()
   e.stopImmediatePropagation()
   end()
  }
 }
 veil.classList.toggle('replay',replay)
 veil.dataset.active='1'
 veil.hidden=false
 veil.onclick=end
 document.addEventListener('keydown',skip,true)
 const soft='cubic-bezier(.22,.74,.18,1)'
 const glide='cubic-bezier(.65,0,.24,1)'
 function run(el,frames,duration,delay=0,easing=soft){
  const animation=el.animate(frames,{duration,delay,easing,fill:'both'})
  animations.push(animation)
  return animation
 }
 function imageLayer(src,cls=''){
  const img=node('img','',cls)
  img.alt=''
  img.src=src+'.svg'
  return img
 }
 try{
  const suffix=light?'-light':''
  const star=imageLayer('star','sweep star')
  const letters=imageLayer('letters'+suffix,'sweep')
  const full=imageLayer('logo'+suffix)
  const loaded=await Promise.race([
   Promise.allSettled([star.decode(),letters.decode(),full.decode(),brand.decode()]),
   new Promise(resolve=>setTimeout(resolve,450))
  ])
  if(done)return
  const layers=!reduced&&loaded&&star.naturalWidth&&letters.naturalWidth
  if(layers){
   scene.append(star,letters)
   // Keep the star centred during its entrance. Its two arcs lead the wordmark.
   run(star,[{opacity:0,transform:'translateY(4%) scale(.86)'},{opacity:1,transform:'none'}],410,80)
   run(star,[{maskPosition:'76% 0%'},{maskPosition:'0% 0%'}],460,300,glide)
   run(letters,[{maskPosition:'90% 0%'},{maskPosition:'0% 0%'}],420,460,glide)
   run(letters,[{opacity:0,transform:'translateX(-2%)'},{opacity:1,transform:'none'}],320,490)
  }else{
   scene.append(full.naturalWidth?full:node('div','GTA5RP'))
  }
  const dest=(brand.hidden?$('fallback'):brand).getBoundingClientRect()
  const src=scene.getBoundingClientRect()
  if(!reduced&&dest.width&&src.width){
   const dx=dest.left+dest.width/2-src.left-src.width/2
   const dy=dest.top+dest.height/2-src.top-src.height/2
   const dock='translate('+dx+'px,'+dy+'px) scale('+dest.width/src.width+')'
   const center='translate(0%,0%) scale(1)'
   if(!layers)run(scene,[{opacity:0},{opacity:1}],400,120)
   run(scene,[
    {offset:0,transform:layers?'translate(33.25%,0%) scale(1)':center,easing:glide},
    {offset:.21,transform:layers?'translate(33.25%,0%) scale(1)':center,easing:glide},
    {offset:.56,transform:center},
    {offset:.77,transform:center,easing:glide},
    {offset:1,transform:dock}
   ],1520,0,'linear')
   run(curtain,[{opacity:1},{opacity:0}],340,1180,'ease-in-out')
   await animations.at(-1).finished
  }else{
   await run(veil,[{opacity:1},{opacity:0}],160,420).finished
  }
 }catch(error){
  if(!done)console.warn('Intro unavailable',error)
 }finally{end()}
}
function themePanel(){
 const panel=node('div','','themes')
 const colors={orange:['Закат','#ff8a36'],gold:['Золото','#ffc928'],ice:['Лёд','#74cfff'],blue:['Океан','#569aff'],purple:['Сирень','#b395ff'],rose:['Роза','#ff81ad'],lime:['Лайм','#bcdf59'],green:['Мята','#53d4aa'],red:['Коралл','#ff7166'],sand:['Песок','#e6c691'],steel:['Сталь','#a8b8ce'],white:['Серебро','#eeeeef']}
 const input=node('input')
 input.type='color'
 input.value=localStorage.tint||'#ff943e'
 function apply(name,color){
  localStorage.accent=name;localStorage.tint=color
  input.value=color
  appearance()
  for(const entry of panel.children)entry.classList.toggle('picked',entry.dataset.theme===name)
 }
 for(const [key,[title,color]] of Object.entries(colors)){
  const pick=button(title,()=>apply(key,color))
  pick.dataset.theme=key
  pick.style.setProperty('--swatch',color)
  pick.classList.toggle('picked',key===(localStorage.accent||'orange'))
  panel.append(pick)
 }
 input.oninput=()=>apply('custom',input.value)
 const custom=node('label','Свой цвет')
 custom.append(input)
 panel.append(custom)
 return panel
}
function diagnostics(){
 const wrap=node('div','','diagnostics')
 const cells=[
 ['memory-stick','Оперативная память',system.ram?system.ram+' ГБ':'Нет данных'],
 ['hard-drive','Диск '+(system.drive||''),system.free!=null?'Свободно '+system.free+' ГБ':'Нет данных'],
 ['gamepad-2','GTA V',system.games?.map(g=>g.edition).join(' · ')||'Не найдена'],
 ['rocket','RAGE Multiplayer',rage?'Установлен':'Не найден'],
 ['cpu','Процессор',system.cpu||'Нет данных'],
 ['monitor','Видеокарта',system.gpu?.join(' · ')||'Нет данных']]
 const title=node('div','','machine')
 const label=node('div')
 label.append(node('b',rage&&edition?'Игра и RAGE MP найдены':'Проверка компьютера'),node('small','Сведения об игре и оборудовании'))
 title.append(icon(rage&&edition?'circle-check':'circle-alert'),label,button('Обновить',()=>post('system')))
 wrap.append(title)
 for(const [symbol,name,value] of cells){
  const cell=node('div','','component'),text=node('div')
  text.append(node('b',name),node('small',value))
  cell.append(icon(symbol),text);wrap.append(cell)
 }
 return wrap
}
