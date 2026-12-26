/** On plugin start: scan installed AI desktop apps and connect (launch with CDP) those not reachable. */
export async function autoConnectInstalled({ scan, getStatus, launch, log = () => {} }) {
  const results = [];
  for (const app of scan || []) {
    if (!app || app.installed !== true) continue;
    // Per-app connection switch (workers.json connect flag): off means never connect.
    if (app.connectEnabled === false) { results.push({ worker: app.id, action: 'skipped', reason: 'connect-switch-off' }); continue; }
    if (app.enabled === false) { results.push({ worker: app.id, action: 'skipped', reason: 'disabled' }); continue; }
    let reachable = false;
    try {
      const st = await getStatus(app.id);
      reachable = !!(st && st.ok && st.reachable);
    } catch { reachable = false; }
    if (reachable) { results.push({ worker: app.id, action: 'connected', already: true }); continue; }
    try {
      const r = await launch(app.id);
      log('startup-connect launched ' + app.id);
      results.push({ worker: app.id, action: 'connected', launched: true, method: r && r.method });
    } catch (e) {
      const error = String((e && e.message) || e);
      log('startup-connect failed ' + app.id + ': ' + error);
      results.push({ worker: app.id, action: 'failed', error });
    }
  }
  return results;
}
