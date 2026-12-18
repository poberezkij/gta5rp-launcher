async function bootstrap(){
 const tauri=window.__TAURI__
  if(window.orbitPreview){
   window.addEventListener('error',e=>tauri.core.invoke('report',{data:{error:e.message,line:e.lineno}}))
   window.addEventListener('unhandledrejection',e=>tauri.core.invoke('report',{data:{error:String(e.reason)}}))
  }
  if(location.hash.startsWith('#settings=')){
   try{
    const values=JSON.parse(decodeURIComponent(location.hash.slice(10)))
    for(const [key,value] of Object.entries(values)){
     if(typeof value==='string'&&localStorage.getItem(key)===null)localStorage.setItem(key,value)
    }
    localStorage.setItem('orbitImported','1')
   }catch{}
   history.replaceState(null,'',location.pathname)
  }else if(!localStorage.orbitImported&&!location.hash){
   if(await tauri.core.invoke('legacy').catch(()=>false))return
  }
  await tauri.event.listen('orbit',event=>window.dispatchEvent(new CustomEvent('orbit-data',{detail:event.payload})))
  window.orbitPost=message=>tauri.core.invoke('dispatch',{message}).catch(error=>window.dispatchEvent(new CustomEvent('orbit-data',{detail:{error:String(error)}})))
  document.addEventListener('mousedown',e=>{
   if(e.button===0&&e.target.closest('header,aside')&&!e.target.closest('button,input,select,a')){
    window.orbitPost(e.detail===2?'max':'drag')
   }
  })
 const app=document.createElement('script')
 app.src='app.js'
 document.body.append(app)
}
bootstrap()
