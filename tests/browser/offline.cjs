// First visit only on #/settings, then go offline and open every other route cold.
const {chromium}=require('playwright');(async()=>{const b=await chromium.launch();const c=await b.newContext({viewport:{width:390,height:844}});const p=await c.newPage();p.on('pageerror',e=>console.log('PE',e.message));
await p.goto('http://localhost:5173/#/settings');await p.evaluate(async()=>{await navigator.serviceWorker.register('/sw.js');await navigator.serviceWorker.ready;});await p.waitForTimeout(1500);
console.log('caches', await p.evaluate(async()=>(await caches.keys()).join(' ')));
await c.setOffline(true);for(const r of ['','matchups','draft','heroes','items','settings','match/159225071','player/187900814']){await p.goto('http://localhost:5173/#/'+r);await p.reload();await p.waitForTimeout(900);console.log(r||'home','->',await p.evaluate(()=>document.title+' | '+(document.querySelector('#view')?.innerText||'').replace(/\s+/g,' ').slice(0,110)));}
await b.close();})();
