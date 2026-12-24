// Usage: node scripts/cdp-probe.mjs <port> [url-substring]
const port = Number(process.argv[2] || 9440);
const match = process.argv[3] || 'renderer/index.html';
const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const page = list.find((p) => p.type === 'page' && String(p.url).includes(match)) || list.find((p) => p.type === 'page');
if (!page) throw new Error('no page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.addEventListener('open', res, {once:true}); ws.addEventListener('error', rej, {once:true}); });
let seq = 0; const pending = new Map();
ws.addEventListener('message', (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); } });
const send = (method, params={}) => new Promise((resolve,reject) => { const id=++seq; pending.set(id,{resolve,reject}); ws.send(JSON.stringify({id,method,params})); });
const expression = `(() => {
  const norm = (v) => String(v == null ? '' : v).replace(/\\s+/g,' ').trim();
  const rect = (el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; };
  const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 2 && r.height > 2; };
  const editables = [...document.querySelectorAll('textarea,[contenteditable=\"true\"],[role=\"textbox\"]')].filter(visible).map((el) => ({ tag: el.tagName, cls: String(el.className).slice(0,180), placeholder: el.getAttribute('placeholder') || el.getAttribute('data-placeholder') || '', aria: el.getAttribute('aria-label') || '', testid: el.getAttribute('data-testid') || '', dtEid: el.getAttribute('dt-eid') || '', rect: rect(el) }));
  const buttons = [...document.querySelectorAll('button,[role=\"button\"]')].filter(visible).map((el) => ({ text: norm(el.innerText).slice(0,40), aria: el.getAttribute('aria-label') || el.getAttribute('title') || '', cls: String(el.className).slice(0,140), testid: el.getAttribute('data-testid') || '', dtEid: el.getAttribute('dt-eid') || '', disabled: !!(el.disabled || el.getAttribute('aria-disabled') === 'true'), rect: rect(el) })).filter((b) => b.text || b.aria || b.testid || b.dtEid);
  const eids = {};
  document.querySelectorAll('[dt-eid]').forEach((el) => { const k = el.getAttribute('dt-eid'); eids[k] = (eids[k]||0)+1; });
  const testids = {};
  document.querySelectorAll('[data-testid]').forEach((el) => { const k = el.getAttribute('data-testid'); testids[k] = (testids[k]||0)+1; });
  return { url: location.href.slice(0,120), title: document.title, editables, buttons: buttons.slice(0,120), eids, testids, bodyHead: norm(document.body.innerText).slice(0,1600) };
})()`;
const out = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
if (out.exceptionDetails) console.error(out.exceptionDetails); else console.log(JSON.stringify(out.result.value, null, 2));
ws.close();