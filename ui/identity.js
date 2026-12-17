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
 $('notices').onclick=()=>{
  const entries=(project||news).slice(0,3)
  if(entries.length)localStorage.lastNews=entries[0].id
  popup('Уведомления',[
   ...(available?[button('Обновить до '+available,()=>{dialog.close();$('updateNow').click()})]:[]),
   ...entries.map(article=>button(clean(article.title)+'  ↗',()=>post(article.id))),
   button('Все обновления',()=>{dialog.close();navigate('updates')})
  ])
  noticeCount()
 }
}
function noticeCount(){
 const items=(project||news).slice(0,3)
 const read=items.findIndex(a=>a.id===localStorage.lastNews)
 const count=(read<0?items.length:read)+Number(!!available)
 $('badge').textContent=count||''
}
function opening(replay=false){
 const veil=$('intro'), scene=$('introLogo'), brand=$('brand')
 if(!replay&&localStorage.intro==='false'){veil.hidden=true;return}
 if(!veil||veil.dataset.active)return
 veil.dataset.active='1'
 veil.hidden=false
 const reduced=document.body.classList.contains('still')
 let done=false
 function end(){
  done=true
  veil.hidden=true
  veil.removeAttribute('data-active')
  document.removeEventListener('keydown',skip)
  veil.getAnimations({subtree:true}).forEach(a=>a.cancel())
  scene.replaceChildren()
 }
 function skip(e){if(e.key==='Escape'||e.key==='Enter'||e.key===' ')end()}
 document.addEventListener('keydown',skip)
 veil.onclick=end
 const ease='cubic-bezier(.2,.82,.22,1)'
 const run=(el,frames,duration,delay=0)=>el.animate(frames,{duration,delay,easing:ease,fill:'both'})
 const sleep=ms=>new Promise(r=>setTimeout(r,ms))
 ;(async()=>{
  await Promise.race([brand.decode().catch(()=>{}),sleep(250)])
  if(done)return
  const hasLogo=brand.naturalWidth>0
  const cuts=hasLogo?[0,30,47,63,79,100]:[0,100]
  for(let n=0;n<cuts.length-1;n++){
   const fragment=hasLogo?node('img'):node('div','GTA5RP')
   if(hasLogo){fragment.src=brand.src;fragment.alt=''}
   fragment.style.clipPath='inset(0 '+(100-cuts[n+1])+'% 0 '+cuts[n]+'%)'
   scene.append(fragment)
   if(!reduced)run(fragment,[{opacity:0,transform:n?'translateX(56px)':'translate(-55px,-65px) rotate(-12deg)'},{opacity:1,transform:'none'}],430,n?610+n*78:70)
  }
  if(!reduced){
   run(scene,[{transform:'perspective(900px) translateX(95%) rotateY(-27deg) scale(2.7)'},{transform:'none'}],760,370)
   run(scene,[{filter:'brightness(1)'},{filter:'brightness(1.7) drop-shadow(0 0 22px #ff9a473d)'},{filter:'brightness(1)'}],460,1100)
  }
  await sleep(reduced?550:1780)
  if(done)return
  const dest=(hasLogo?brand:$('fallback')).getBoundingClientRect(),src=scene.getBoundingClientRect()
  if(!reduced&&dest.width)run(scene,[{transform:'none'},{transform:'translate('+(dest.left+dest.width/2-src.left-src.width/2)+'px,'+(dest.top+dest.height/2-src.top-src.height/2)+'px) scale('+dest.width/src.width+')'}],540)
  run(veil,[{opacity:1},{opacity:0}],reduced?150:320,reduced?0:245)
  await sleep(reduced?160:575)
  if(!done)end()
 })().catch(end)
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
