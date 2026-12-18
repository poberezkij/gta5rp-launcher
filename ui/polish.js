let inTray=false,lastRefresh=0,cacheNews='',cacheBlog=''
const startupSteps=new Set()
function startupProgress(d){

 if(d.desktop)startupSteps.add('desktop')
 if(d.list||d.offline)startupSteps.add('servers')
 if(d.project)startupSteps.add('news')
 if(d.patches)startupSteps.add('blog')
 $('bootProgress').value=startupSteps.size
 $('bootLabel').textContent=!startupSteps.has('desktop')?'Проверяем установку GTA V':
  !startupSteps.has('servers')?'Получаем серверы':!startupSteps.has('news')?'Загружаем новости':
  !startupSteps.has('blog')?'Читаем Dev Blog':offline?'Автономный режим':'Готово'
}
function journal(area,message){
 const now=Date.now(),log=storedArray('journal').filter(x=>x?.at&&typeof x.message==='string')
 if(log[0]?.message===message&&now-log[0].at<60000)return
 log.unshift({area,at:now,message:String(message).slice(0,350)})
 try{localStorage.journal=JSON.stringify(log.slice(0,40))}catch{}
}
function showJournal(){
 const report=['GTA5RP Launcher '+version+' · Windows x64',
  'GTA V · '+(games.map(g=>g.edition).join(', ')||'не найдена'),
  'RAGE MP · '+(rage?'найден':'не найден'),
  'Серверы · '+(offline?'нет связи':list.length),
  'GitHub · '+updateNote(),'',
  ...storedArray('journal').filter(x=>x?.at&&x.message).map(x=>new Date(x.at).toLocaleString('ru')+' · '+x.area+'\n'+x.message)]
 const area=node('textarea','','logText')
 area.readOnly=true
 area.setAttribute('aria-label','Диагностика')
 area.value=report.join('\n').replace(/[a-z]:[\\/][^\n]*/gi,'[локальный путь]')
 const copy=button('Скопировать отчёт',async()=>{
  area.select()
  try{await navigator.clipboard.writeText(area.value);copy.textContent='Скопировано'}
  catch{copy.textContent=document.execCommand('copy')?'Скопировано':'Нажмите Ctrl+C'}
 })
 popup('Журнал диагностики',[area,copy,button('Очистить журнал',()=>{
  localStorage.removeItem('journal');dialog.close();showJournal()
 })])
}
function loadPicture(img,url){
 if(localStorage.covers==='false'||!/^https:\/\/storage\.gta5rp\.com\/images\/news\//.test(url))return
 img.onerror=()=>{img.onerror=()=>img.remove();img.src=url}
 img.src='http://covers.localhost/?src='+encodeURIComponent(url)
}
function switchSlide(i){
 const hero=content.querySelector('.headline')
 if(!hero||slide===i)return
 const items=project?.length?project:news,pick=items[i]
 if(!pick)return
 const next=cover({...pick,image:pick.large||pick.image})
 hero.querySelector('.incoming')?.remove()
 hero.querySelector('.outgoing')?.remove()
 next.className='incoming'
 hero.prepend(next)
 const visit=hero.querySelector('.dots')?.contains(document.activeElement)
 const finish=()=>{
  if(!next.isConnected||!next.classList.contains('incoming'))return
  const old=hero.querySelector('img:not(.incoming)')
  slide=i
  next.className=''
  hero.querySelector('h1').textContent=clean(pick.title)
  hero.querySelector('b').textContent=(cacheNews?'Сохранено · ':'Новости, ')+stamp(pick.date)
  hero.querySelector('.read').onclick=()=>post(pick.id)
  hero.querySelectorAll('.dots button').forEach((el,k)=>{el.classList.toggle('current',i===k);el.setAttribute('aria-pressed',String(i===k))})
  if(visit)hero.querySelector('.current').focus({preventScroll:true})
  const fresh=content.querySelector('.fresh')
  fresh.replaceChildren()
  fillFresh(fresh,items,pick)
  if(document.body.classList.contains('still')){old?.remove();return}
  if(old){old.className='outgoing';old.animate([{opacity:1},{opacity:0}],{duration:340,fill:'forwards'}).onfinish=()=>old.remove()}
  hero.querySelector('h1').animate([{opacity:0,translate:'0 6px'},{opacity:1,translate:'0 0'}],240)
 }
 if(localStorage.covers==='false'||!pick.image&&!pick.large)finish()
 else{
  next.addEventListener('load',finish,{once:true})
  next.addEventListener('error',finish,{once:true,capture:true})
  setTimeout(finish,2300)
 }
}
function counter(el,value){
 const from=Number(el.dataset.count)
 el.dataset.count=value
 if(!Number.isFinite(from)||from===value||document.body.classList.contains('still')||inTray||document.hidden)return
 const begin=performance.now()
 function frame(time){
  if(el.dataset.count!==String(value)||offline)return
  const t=Math.min(1,Math.max(0,(time-begin)/320))
  el.textContent=num(Math.round(value+(from-value)*(1-t)**3))+' онлайн'
  if(t<1)requestAnimationFrame(frame)
 }
 requestAnimationFrame(frame)
}
