/** Client half of @local/dsh-tongtianxia (一统天下): polished sidebar panel. */
window.__ModuleLoader__.load({
  id: '@local/dsh-tongtianxia',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const API = '/ttx-bridge/api';

    async function callApi(path, body) {
      const init = body === undefined
        ? { method: 'GET', cache: 'no-store' }
        : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
      let res;
      try { res = await fetch(API + '/' + path, init); } catch (e) { throw new Error('无法连接插件接口：' + String((e && e.message) || e)); }
      let wire = null;
      try { wire = await res.json(); } catch {}
      if (!res.ok || !wire || wire.ok !== true) throw new Error((wire && wire.error) || ('HTTP ' + res.status));
      return wire.value !== undefined ? wire.value : wire;
    }

    const COLORS = { marvis: '#6366f1', workbuddy: '#0ea5e9', chatbox: '#10b981', doubao: '#f59e0b', autoclaw: '#8b5cf6', trae: '#ef4444', raccoon: '#14b8a6' };
    const CSS = [
      '.ttx-root{padding:22px 26px;display:flex;flex-direction:column;gap:18px;max-width:1060px;width:100%;box-sizing:border-box;overflow-y:auto;font-family:inherit}',
      '.ttx-hero{position:relative;overflow:hidden;border-radius:20px;padding:22px 26px;min-height:112px;box-sizing:border-box;background:linear-gradient(135deg,#4338ca 0%,#2563eb 48%,#0d9488 100%);color:#fff;display:flex;justify-content:space-between;gap:18px;align-items:center;flex-wrap:wrap;box-shadow:0 10px 30px rgba(37,99,235,.22)}',
      '.ttx-hero:after{content:"";position:absolute;right:-60px;top:-70px;width:230px;height:230px;border-radius:50%;background:rgba(255,255,255,.10)}',
      '.ttx-hero:before{content:"";position:absolute;left:40%;bottom:-90px;width:180px;height:180px;border-radius:50%;background:rgba(255,255,255,.07)}',
      '.ttx-hero h1{margin:0;font-size:22px;font-weight:700;letter-spacing:.5px;position:relative;z-index:1}',
      '.ttx-hero p{margin:6px 0 0;font-size:12.5px;opacity:.88;position:relative;z-index:1}',
      '.ttx-hero-actions{display:flex;gap:8px;flex-wrap:wrap;position:relative;z-index:1;align-items:center}',
      '.ttx-hbtn{display:inline-flex;align-items:center;gap:6px;padding:7px 14px;border-radius:10px;font-size:12.5px;font-weight:600;color:#fff;background:rgba(255,255,255,.16);border:1px solid rgba(255,255,255,.38);cursor:pointer;transition:background .15s ease,transform .15s ease;white-space:nowrap}',
      '.ttx-hbtn:hover{background:rgba(255,255,255,.28);transform:translateY(-1px)}',
      '.ttx-hbtn:disabled{opacity:.55;cursor:not-allowed}',
      '.ttx-switch{position:relative;width:46px;height:25px;border-radius:999px;border:1px solid rgba(255,255,255,.5);background:rgba(0,0,0,.18);cursor:pointer;flex:0 0 auto;transition:background .15s ease}',
      '.ttx-switch.on{background:#22c55e;border-color:transparent}',
      '.ttx-switch span{position:absolute;top:2px;left:2px;width:19px;height:19px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.3);transition:left .15s ease}',
      '.ttx-switch.on span{left:23px}',
      '.ttx-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px}',
      '.ttx-stat{border-radius:16px;padding:14px 16px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);display:flex;flex-direction:column;gap:4px}',
      '.ttx-stat .k{font-size:11.5px;color:var(--dsw-alias-label-secondary)}',
      '.ttx-stat .v{font-size:20px;font-weight:700;letter-spacing:.2px}',
      '.ttx-stat .s{font-size:11px;color:var(--dsw-alias-label-secondary)}',
      '.ttx-sect-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}',
      '.ttx-sect-head h2{margin:0;font-size:15.5px;font-weight:700}',
      '.ttx-sect-head .hint{font-size:12px;color:var(--dsw-alias-label-secondary)}',
      '.ttx-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:14px}',
      '.ttx-app{border-radius:18px;padding:16px 16px 14px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1);display:flex;flex-direction:column;gap:12px;transition:transform .15s ease,box-shadow .15s ease,border-color .15s ease}',
      '.ttx-app:hover{transform:translateY(-2px);box-shadow:0 10px 24px rgba(15,23,42,.10);border-color:var(--dsw-alias-border-l2)}',
      '.ttx-app-top{display:flex;align-items:center;gap:11px}',
      '.ttx-avatar{width:40px;height:40px;border-radius:12px;display:flex;align-items:center;justify-content:center;color:#fff;font-weight:700;font-size:16px;flex:0 0 auto;box-shadow:inset 0 -2px 0 rgba(0,0,0,.12)}',
      '.ttx-name{font-size:14.5px;font-weight:700;line-height:1.25}',
      '.ttx-model{font-size:11.5px;color:var(--dsw-alias-label-secondary);margin-top:2px}',
      '.ttx-pill{display:inline-flex;align-items:center;gap:5px;font-size:11px;font-weight:600;padding:3px 9px;border-radius:999px;white-space:nowrap}',
      '.ttx-pill.ok{background:rgba(34,197,94,.14);color:#16a34a}',
      '.ttx-pill.warn{background:rgba(245,158,11,.16);color:#d97706}',
      '.ttx-pill.off{background:rgba(148,163,184,.18);color:#64748b}',
      '.ttx-dot{width:7px;height:7px;border-radius:50%;display:inline-block}',
      '.ttx-metrics{display:grid;grid-template-columns:1fr 1fr;gap:8px}',
      '.ttx-metric{border-radius:11px;padding:8px 10px;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1)}',
      '.ttx-metric .k{font-size:10.5px;color:var(--dsw-alias-label-secondary)}',
      '.ttx-metric .v{font-size:12px;font-weight:600;margin-top:2px;line-height:1.45;word-break:break-word}',
      '.ttx-checkin{font-size:11.5px;line-height:1.55;color:var(--dsw-alias-label-secondary);display:flex;gap:6px;align-items:flex-start}',
      '.ttx-actions{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-top:2px}',
      '.ttx-btn{display:inline-flex;align-items:center;justify-content:center;gap:5px;padding:7px 12px;border-radius:10px;font-size:12px;font-weight:600;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);cursor:pointer;transition:filter .15s ease,transform .15s ease,background .15s ease;white-space:nowrap}',
      '.ttx-btn:hover{filter:brightness(1.04);transform:translateY(-1px)}',
      '.ttx-btn:disabled{opacity:.55;cursor:not-allowed;transform:none}',
      '.ttx-btn.primary{background:linear-gradient(135deg,#4f46e5,#2563eb);color:#fff;border-color:transparent;box-shadow:0 3px 10px rgba(37,99,235,.25)}',
      '.ttx-btn.green{background:linear-gradient(135deg,#059669,#10b981);color:#fff;border-color:transparent}',
      '.ttx-btn.ghost{background:transparent}',
      '.ttx-note{font-size:11.5px;line-height:1.6;color:var(--dsw-alias-label-secondary)}',
      '.ttx-alert{padding:9px 12px;border-radius:10px;background:rgba(239,68,68,.10);border:1px solid rgba(239,68,68,.35);color:#ef4444;font-size:12px}',
      '.ttx-modal{position:fixed;inset:0;z-index:2147483000;background:rgba(15,23,42,.45);backdrop-filter:blur(2px);display:flex;align-items:center;justify-content:center;padding:20px}',
      '.ttx-modal-card{width:min(460px,100%);border-radius:20px;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);box-shadow:0 24px 60px rgba(0,0,0,.32);padding:22px 24px;display:flex;flex-direction:column;gap:14px}',
      '.ttx-modal-card h3{margin:0;font-size:16px;font-weight:700}',
      '.ttx-modal-row{display:flex;align-items:center;justify-content:space-between;gap:12px;font-size:13px}',
      '.ttx-input{padding:8px 11px;border-radius:10px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary);font-size:13.5px}',
      '.ttx-modal-foot{display:flex;justify-content:flex-end;gap:8px;margin-top:4px}',
      '.ttx-foot{font-size:11.5px;line-height:1.7;color:var(--dsw-alias-label-secondary);border-top:1px dashed var(--dsw-alias-border-l1);padding-top:14px}',
    ].join('');

    function ensureStyle() {
      if (typeof document === 'undefined') return;
      if (!document.getElementById('ttx-ui-style')) {
        const el = document.createElement('style'); el.id = 'ttx-ui-style'; el.textContent = CSS; document.head.appendChild(el);
      }
    }

    function NavIcon() {
      return h('svg', { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' },
        h('path', { d: 'M4 6a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H9l-4 3v-3H6a2 2 0 0 1-2-2V6Z' }),
        h('path', { d: 'M17 10h1a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-1v2l-3-2h-3' }),
      );
    }

    function Pill(props) {
      return h('span', { className: 'ttx-pill ' + props.tone },
        h('i', { className: 'ttx-dot', style: { background: props.tone === 'ok' ? '#16a34a' : props.tone === 'warn' ? '#d97706' : '#94a3b8' } }),
        props.children);
    }

    function AppCard(props) {
      const a = props.app, online = props.online, busyW = props.busyW, pending = props.pending, note = props.note;
      const initial = a.name.slice(0, 1);
      const color = COLORS[a.id] || '#6366f1';
      const on = a.connectEnabled !== false;
      const tone = !on ? 'off' : busyW ? 'warn' : online ? 'ok' : 'off';
      const pillText = !on ? '开关已关' : busyW ? '忙碌中' : online ? '已连接' : '未连接';
      return h('div', { className: 'ttx-app' },
        h('div', { className: 'ttx-app-top' },
          h('div', { className: 'ttx-avatar', style: { background: 'linear-gradient(135deg,' + color + ',' + color + 'bb)' } }, initial),
          h('div', { style: { flex: 1, minWidth: 0 } },
            h('div', { className: 'ttx-name' }, a.name),
            h('div', { className: 'ttx-model' }, a.model || '未知模型'),
          ),
          h(Pill, { tone: tone }, pillText),
        ),
        h('div', { className: 'ttx-metrics' },
          h('div', { className: 'ttx-metric' }, h('div', { className: 'k' }, '可用额度'), h('div', { className: 'v' }, a.daily || '未知')),
          h('div', { className: 'ttx-metric' }, h('div', { className: 'k' }, '今日已用'), h('div', { className: 'v' }, a.used || '0')),
        ),
        h('div', { className: 'ttx-checkin' },
          h('span', { style: { color: a.checkinOk ? '#16a34a' : 'var(--dsw-alias-label-secondary)', fontWeight: 600, flex: 'none' } }, a.checkinOk ? '今日已签' : '签到状态'),
          h('span', { style: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' } }, a.checkinText || '未知'),
        ),
        h('div', { className: 'ttx-actions' },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 8 } },
            h('button', {
              type: 'button',
              className: 'ttx-switch ' + (on ? 'on' : ''),
              role: 'switch',
              'aria-checked': !!on,
              'aria-label': a.name + ' 连接开关',
              disabled: pending,
              title: on ? '连接开关已开启：启动时会自动连接；关闭将立即断开并结束占用该应用调试端口的进程' : '连接开关已关闭：不会自动连接，也不会被派发任务',
              onClick: () => props.act('connect-toggle', a.id),
            }, h('span')),
            h('span', { style: { fontSize: 12, fontWeight: 600, color: on ? '#16a34a' : 'var(--dsw-alias-label-secondary)' } },
              pending === 'connect-toggle' ? '切换中…' : (on ? '连接开关 开' : '连接开关 关')),
          ),
          on && !online ? h('button', { type: 'button', className: 'ttx-btn primary', disabled: pending, onClick: () => props.act('connect', a.id) },
            pending === 'connect' ? '连接中…' : '立即连接') : null,
          h('button', { type: 'button', className: 'ttx-btn green', disabled: pending, onClick: () => props.act('checkin', a.id) },
            pending === 'checkin' ? '领取中…' : '每日领积分'),
        ),
        note ? h('div', { className: 'ttx-note', style: { color: note.ok ? '#16a34a' : 'var(--dsw-alias-label-secondary)' } }, note.msg) : null,
      );
    }

    function AutoClaimModal(props) {
      const [on, setOn] = React.useState(props.cfg.enabled);
      const [time, setTime] = React.useState(props.cfg.time || '08:00');
      React.useEffect(() => { setOn(props.cfg.enabled); setTime(props.cfg.time || '08:00'); }, [props.cfg.enabled, props.cfg.time]);
      const save = async () => { if (props.saving) return; await props.onSave({ enabled: !!on, time }); };
      return h('div', { className: 'ttx-modal', onClick: (e) => { if (e.target === e.currentTarget) props.onClose(); } },
        h('div', { className: 'ttx-modal-card', role: 'dialog', 'aria-label': '自动领取设置' },
          h('h3', null, '自动领取设置'),
          h('div', { className: 'ttx-note' }, '到点后自动执行 zaoba 签到（当前支持 WorkBuddy、TRAE CN）。应用需保持登录；若客户端未运行或需扫码会记录在最近结果里。'),
          h('div', { className: 'ttx-modal-row' },
            h('span', null, '启用自动领取'),
            h('button', { type: 'button', className: 'ttx-switch ' + (on ? 'on' : ''), role: 'switch', 'aria-checked': !!on, 'aria-label': '启用自动领取', onClick: () => setOn(!on) }, h('span')),
          ),
          h('div', { className: 'ttx-modal-row' },
            h('span', null, '每日领取时间'),
            h('input', { className: 'ttx-input', type: 'time', value: time, onChange: (e) => setTime(e.target.value) }),
          ),
          props.cfg.lastRunDate ? h('div', { className: 'ttx-note' }, '上次自动执行：' + props.cfg.lastRunDate + (props.cfg.lastResult ? (' · ' + Object.entries(props.cfg.lastResult).map(([k, v]) => k + ':' + (v && (v.status || (v.ok ? 'ok' : 'fail'))) ).join('  ')) : '')) : null,
          h('div', { className: 'ttx-modal-foot' },
            h('button', { type: 'button', className: 'ttx-btn ghost', disabled: props.saving, onClick: props.onClose }, '取消'),
            h('button', { type: 'button', className: 'ttx-btn primary', disabled: props.saving, onClick: save }, props.saving ? '保存中…' : '保存设置'),
          ),
        ),
      );
    }

    function Page() {
      const [enabled, setEnabled] = React.useState(false);
      const [pool, setPool] = React.useState({});
      const [quota, setQuota] = React.useState({});
      const [scan, setScan] = React.useState([]);
      const [auto, setAuto] = React.useState({ enabled: true, time: '08:00', lastRunDate: null, lastResult: null });
      const [autoOpen, setAutoOpen] = React.useState(false);
      const [autoSaving, setAutoSaving] = React.useState(false);
      const [wd, setWd] = React.useState({ enabled: false, stuckMs: 900000, lastRecovery: null });
      const [startup, setStartup] = React.useState(null);
      const [loading, setLoading] = React.useState(true);
      const [saving, setSaving] = React.useState(false);
      const [busy, setBusy] = React.useState('');
      const [err, setErr] = React.useState(null);
      const [notes, setNotes] = React.useState({});

      const reload = React.useCallback(async () => {
        setErr(null);
        try {
          const st = await callApi('state');
          setEnabled(!!st.enabled);
          const [sc, ac, wdRes, su] = await Promise.all([
            callApi('scan'),
            callApi('autoclaim').catch(() => ({ enabled: false, time: '08:00' })),
            callApi('watchdog').catch(() => ({ enabled: false, stuckMs: 900000 })),
            callApi('startup').catch(() => null),
          ]);
          setScan(Array.isArray(sc) ? sc : []);
          if (ac && typeof ac === 'object') setAuto(ac);
          if (wdRes && typeof wdRes === 'object') setWd(wdRes);
          if (su && typeof su === 'object') setStartup(su);
          if (st.enabled) {
            const [p, q] = await Promise.all([callApi('pool'), callApi('quota')]);
            setPool(p || {}); setQuota(q || {});
          }
        } catch (e) { setErr(String((e && e.message) || e)); } finally { setLoading(false); }
      }, []);
      React.useEffect(() => { ensureStyle(); reload(); }, [reload]);
      React.useEffect(() => { const t = setInterval(() => { reload(); }, 15000); return () => clearInterval(t); }, [reload]);

      const toggle = async () => {
        setSaving(true); setErr(null);
        try { await callApi('state', { enabled: !enabled }); await reload(); }
        catch (e) { setErr(String((e && e.message) || e)); } finally { setSaving(false); }
      };

      const act = async (type, id) => {
        if (busy) return;
        if (type === 'connect-toggle') {
          const target = apps.find((x) => x.id === id);
          const next = !(target && target.connectEnabled);
          setBusy(type + ':' + id);
          setNotes((n) => ({ ...n, [id]: { ok: true, msg: next ? '正在开启连接…' : '正在断开连接…' } }));
          try {
            const r = await callApi('connect', { worker: id, enabled: next });
            const reason = (r && (r.error || (r.status && r.status.error))) || '';
            const killed = (r && Array.isArray(r.killedPids)) ? r.killedPids.length : 0;
            const msg = next
              ? (r && r.ok ? ((r.launched ? '开关已开 · 已启动客户端并连接' : '开关已开 · 已连接（运行中）')) : ('开关已开，但连接失败：' + (reason || '未知原因')))
              : ('开关已关 · 已停止连接' + (killed ? ('（结束 ' + killed + ' 个进程）') : '（当前未在运行）'));
            setNotes((n) => ({ ...n, [id]: { ok: next ? !!(r && r.ok) : !!(r && r.ok), msg } }));
            await reload();
          } catch (e) { setNotes((n) => ({ ...n, [id]: { ok: false, msg: String((e && e.message) || e) } })); }
          finally { setBusy(''); }
          return;
        }
        setBusy(type + ':' + id);
        setNotes((n) => ({ ...n, [id]: { ok: true, msg: type === 'connect' ? '连接中…' : '签到中…' } }));
        try {
          const r = await callApi('action', { type, worker: id });
          let msg, ok = !!r.ok;
          if (type === 'connect') {
            msg = r.ok ? (r.launched ? '已启动客户端并连接' : '已连接（运行中）') : ('连接失败：' + (r.error || ''));
          } else {
            if (r.supported === false) { msg = r.message || '暂不支持自动签到'; ok = false; }
            else if (r.ok) { msg = '签到成功：' + (r.message || r.status || ''); }
            else { msg = '签到未完成：' + (r.message || r.error || r.status || ''); }
          }
          setNotes((n) => ({ ...n, [id]: { ok, msg } }));
          await reload();
        } catch (e) { setNotes((n) => ({ ...n, [id]: { ok: false, msg: String((e && e.message) || e) } })); } finally { setBusy(''); }
      };

      const saveAuto = async (patch) => {
        setAutoSaving(true);
        try { const v = await callApi('autoclaim', patch); setAuto(v); setAutoOpen(false); }
        catch (e) { setErr(String((e && e.message) || e)); } finally { setAutoSaving(false); }
      };

      const toggleWatchdog = async () => {
        if (busy === 'watchdog') return;
        setBusy('watchdog');
        try { const v = await callApi('watchdog', { enabled: !wd.enabled }); setWd(v); await reload(); }
        catch (e) { setErr(String((e && e.message) || e)); } finally { setBusy(''); }
      };

      const base = scan.filter((a) => a.installed !== false);
      const apps = base.map((a) => {
        const q = quota[a.id] || {};
        const p = pool[a.id] || {};
        const zaoba = q.zaobaToday || null;
        return {
          id: a.id, name: a.name, port: a.port, model: a.model,
          connectEnabled: a.connectEnabled !== false,
          daily: q.daily || '未知',
          used: q.creditsToday !== undefined && q.creditsToday !== null ? String(q.creditsToday) : (q.dispatchCountToday ? (q.dispatchCountToday + ' 次') : ''),
          checkinText: zaoba ? ((zaoba.status === 'success' || zaoba.status === 'already') ? ('今日已领 · ' + (zaoba.detail || zaoba.status)) : ((zaoba.detail || zaoba.status))) : '未接入每日自动签到（以客户端为准）',
          checkinOk: !!(zaoba && (zaoba.status === 'success' || zaoba.status === 'already')),
        };
      });
      const connected = apps.filter((a) => pool[a.id] && pool[a.id].health && pool[a.id].health.reachable).length;
      const usedSum = apps.reduce((s, a) => { const q = quota[a.id] || {}; const v = Number(q.creditsToday); return s + (Number.isFinite(v) ? v : 0); }, 0);
      const errors = err ? h('div', { className: 'ttx-alert', role: 'alert' }, err) : null;

      return h('div', { className: 'ttx-root' },
        h('div', { className: 'ttx-hero', style: { minHeight: 112, padding: '22px 26px', boxSizing: 'border-box', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 18, flexWrap: 'wrap' } },
          h('div', { style: { position: 'relative', zIndex: 2, minWidth: 240, paddingBottom: 2 } },
            h('h1', { style: { margin: 0, fontSize: 24, fontWeight: 700, lineHeight: '32px', color: '#fff', letterSpacing: 1 } }, '一统天下'),
            h('p', { style: { margin: '6px 0 0', fontSize: 12.5, lineHeight: '18px', color: 'rgba(255,255,255,.9)' } }, 'DSH 主控 · 多 AI 桌面应用工人池 · 免费优先 · 收费兜底'),
          ),
          h('div', { className: 'ttx-hero-actions', style: { position: 'relative', zIndex: 2, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } },
            h('button', { type: 'button', className: 'ttx-switch ' + (enabled ? 'on' : ''), 'aria-label': '一统天下后台服务开关', 'aria-pressed': enabled, disabled: loading || saving, onClick: toggle }, h('span')),
            h('span', { style: { fontSize: 12, fontWeight: 600 } }, enabled ? '后台服务 已开启' : '后台服务 已关闭'),
            h('button', { type: 'button', className: 'ttx-hbtn', disabled: busy === 'watchdog', title: '防卡死：开关默认关闭；开启后工人连续忙碌超过阈值将自动取消/重启', onClick: toggleWatchdog }, '🛡 防卡死：' + (wd.enabled ? '开' : '关')),
            h('button', { type: 'button', className: 'ttx-hbtn', onClick: () => setAutoOpen(true) }, '⚙ 自动领取设置'),
            h('button', { type: 'button', className: 'ttx-hbtn', disabled: loading, onClick: () => reload() }, '⟳ 刷新'),
          ),
        ),
        errors,
        h('div', { className: 'ttx-stats' },
          h('div', { className: 'ttx-stat' }, h('div', { className: 'k' }, '已安装 AI 应用'), h('div', { className: 'v' }, String(apps.length)), h('div', { className: 's' }, '桌面扫描识别')),
          h('div', { className: 'ttx-stat' }, h('div', { className: 'k' }, '已连接'), h('div', { className: 'v', style: { color: '#16a34a' } }, connected + ' / ' + apps.length), h('div', { className: 's' }, 'CDP 调试端口在线')),
          h('div', { className: 'ttx-stat' }, h('div', { className: 'k' }, '今日已用额度'), h('div', { className: 'v' }, usedSum ? String(usedSum) : '0'), h('div', { className: 's' }, '来自插件台账记录')),
          h('div', { className: 'ttx-stat' }, h('div', { className: 'k' }, '每日自动领取'), h('div', { className: 'v', style: { fontSize: 17, color: auto.enabled ? '#16a34a' : 'var(--dsw-alias-label-secondary)' } }, auto.enabled ? ('每日 ' + auto.time) : '已关闭'), h('div', { className: 's' }, 'WorkBuddy · TRAE CN')),
          h('div', { className: 'ttx-stat' }, h('div', { className: 'k' }, '防卡死守护'), h('div', { className: 'v', style: { fontSize: 17, color: wd.enabled ? '#16a34a' : 'var(--dsw-alias-label-secondary)' } }, wd.enabled ? '已开启' : '已关闭'), h('div', { className: 's' }, wd.enabled ? ('连续忙碌 ' + Math.round((Number(wd.stuckMs) || 900000) / 60000) + ' 分钟自动恢复') : '默认关闭 · 可在右上角开启')),
        ),
        h('div', { className: 'ttx-sect-head' },
          h('h2', null, '本机 AI 应用'),
          h('span', { className: 'hint' }, loading ? '读取中…' : '连接开关：开=启动时自动连接并允许派发；关=立即断开且不再连接'),
        ),
        loading ? h('div', { className: 'ttx-note' }, '正在扫描本机应用…')
        : apps.length === 0 ? h('div', { className: 'ttx-note' }, '未扫描到已安装的 AI 应用。')
        : h('div', { className: 'ttx-grid' }, apps.map((a) => h(AppCard, {
            key: a.id, app: a, act,
            online: !!(pool[a.id] && pool[a.id].health && pool[a.id].health.reachable),
            busyW: !!(pool[a.id] && pool[a.id].health && pool[a.id].health.busy),
            pending: busy === ('connect-toggle:' + a.id) ? 'connect-toggle' : busy === ('connect:' + a.id) ? 'connect' : busy === ('checkin:' + a.id) ? 'checkin' : '',
            note: notes[a.id] || null,
          }))),
        h('div', { className: 'ttx-foot' },
          '说明：每个应用都有独立的连接开关并持久保存（workers.json 的 connect 字段）。开关开启时，客户端未运行会带调试端口启动，之后启动 DSH 也会自动连接；开关关闭时立即断开（结束占用该应用调试端口的进程），启动时不再自动连接，也不会被派发任务。已连接状态表示 CDP 端口在线。每日领积分当前自动化的应用为 WorkBuddy 与 TRAE CN（zaoba），其余应用会提示暂不支持。设备上的可用额度以各客户端显示为准，今日已用来自插件台账。' + (startup && startup.lastRunAt ? ('　启动自动连接：' + startup.results.filter((r) => r.action === 'connected').length + '/' + startup.results.length + ' 已连接。') : (startup && startup.running ? '　启动自动连接进行中…' : '')),
        ),
        autoOpen ? h(AutoClaimModal, { cfg: auto, saving: autoSaving, onClose: () => setAutoOpen(false), onSave: saveAuto }) : null,
      );
    }

    let ctx;
    return {
      inject: ['slots', 'locale'],
      apply(clientCtx) {
        ctx = clientCtx;
        ctx.slots.inject('sidebar.panellist', () =>
          ctx.slots.register({ name: 'sidebar.panellist', id: 'ttx', order: 31, label: () => '一统天下' }, NavIcon),
        );
        ctx.slots.inject('main', () =>
          ctx.slots.register({ name: 'main', key: 'ttx' }, Page),
        );
      },
    };
  },
});