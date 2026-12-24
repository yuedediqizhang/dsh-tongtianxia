const port=Number(process.argv[2]); const match=process.argv[3]||''; const selector=process.argv[4];
const list=await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const page=list.find(p=>p.type==='page'&&String(p.url).includes(match))||list.find(p=>p.type==='page');
const ws=new WebSocket(page.webSocketDebuggerUrl); await new Promise((r,j)=>{ws.addEventListener('open',r,{once:true});ws.addEventListener('error',j,{once:true});});
let q=0;const P=new Map();ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&P.has(m.id)){const p=P.get(m.id);P.delete(m.id);m.error?p.j(new Error(JSON.stringify(m.error))):p.r(m.result);}});
const send=(method,params={})=>new Promise((r,j)=>{const id=++q;P.set(id,{r,j});ws.send(JSON.stringify({id,method,params}));});
const ev=async expr=>(await send('Runtime.evaluate',{expression:expr,returnByValue:true,awaitPromise:true})).result?.value;
await ev(`(()=>{const b=document.querySelector(${JSON.stringify(selector)}); if(!b) return 'NO_TRIGGER'; b.click(); return 'CLICKED';})()`);
await new Promise(r=>setTimeout(r,800));
const value=await ev(`(()=>{
 const norm=v=>String(v==null?'':v).replace(/\\s+/g,' ').trim();
 const items=[];
 for(const el of document.querySelectorAll('[role=\"menuitem\"],[role=\"option\"],button,[class*=dropdown] [class*=item],[class*=menu] [class*=item]')){
  const r=el.getBoundingClientRect(); if(r.width<2||r.height<2) continue;
  const text=norm(el.innerText).slice(0,160); if(!text) continue;
  items.push({tag:el.tagName,role:el.getAttribute('role'),text,aria:el.getAttribute('aria-label')||'',cls:String(el.className).slice(0,150),checked:el.getAttribute('aria-checked')||el.getAttribute('aria-selected')||'',rect:{x:Math.round(r.x),y:Math.round(r.y)}});
 }
 const uniq=[];const seen=new Set();for(const x of items){const k=JSON.stringify(x);if(!seen.has(k)){seen.add(k);uniq.push(x);}}
 return {bodyTail:norm(document.body.innerText).slice(-1800),items:uniq.slice(-50)};
})()`);
console.log(JSON.stringify(value,null,2));
await ev(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true})); document.body.click(); 'closed'`);
ws.close();