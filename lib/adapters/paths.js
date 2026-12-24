import os from 'node:os';
import path from 'node:path';

/** Per-user local app data dir (Windows %LOCALAPPDATA%), forward slashes. */
export const LOCAL_APPDATA = (process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local')).replace(/\\/g, '/');
