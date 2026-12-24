const port = Number(process.argv[2]);
const urlMatch = process.argv[3] || '';
const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const page = list.find(p => p.type === 'page' && (!urlMatch || String(p.url).includes(urlMatch))) || list.find(p => p.type === 'page');
if (!page) { console.log('NO_PAGE'); process.exit(0); }
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r,j)=>{ws.addEventListener('open',r,{once:true});ws.addEventListener('error',j,{once:true});});
let q=0; const P=new Map();
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&P.has(m.id)){const p=P.get(m.id);P.delete(m.id);m.error?p.j(new Error(JSON.stringify(m.error))):p.r(m.result);}});
const send=(method,params={})=>new Promise((r,j)=>{const id=++q;P.set(id,{r,j});ws.send(JSON.stringify({id,method,params}));});
const expr = `(() => {
 const norm=v=>String(v==null?'':v).replace(/\\s+/g,' ').trim();
 const out=[];
 for (const el of document.querySelectorAll('button,[role=\"button\"],[class*=model],[data-testid*=model]')) {
   const r=el.getBoundingClientRect(); if(r.width<2||r.height<2) continue;
   const text=norm(el.innerText).slice(0,80);
   const aria=el.getAttribute('aria-label')||el.getAttribute('title')||'';
   const cls=String(el.className).slice(0,160);
   if (/模型|快速|专家|深度|Pro|Flash|DeepSeek|GPT|Claude|Gemini|Hy|GLM|豆包|kimi|qwen/i.test(text+' '+aria+' '+cls)) {
     out.push({tag:el.tagName,text,aria,cls,rect:{x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)}});
   }
 }
 const uniq=[]; const seen=new Set();
 for(const x of out){const k=x.text+'|'+x.aria+'|'+x.cls; if(!seen.has(k)){seen.add(k);uniq.push(x);}}
 return {title:document.title, candidates:uniq.slice(0,60), bodyTail:norm(document.body.innerText).slice(-500)};
})()`;
const res=await send('Runtime.evaluate',{expression:expr,returnByValue:true});
console.log(JSON.stringify(res.result?.value||res.exceptionDetails,null,2)); ws.close();