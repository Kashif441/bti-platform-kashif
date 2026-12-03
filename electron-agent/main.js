const { app, BrowserWindow, ipcMain, Tray, Menu, nativeImage, dialog } = require('electron');
const path = require('path');
const fs   = require('fs');
const { spawn } = require('child_process');
const { agentHeaders } = require('./auth-headers');

// Load agent-config.json - when packaged, look next to the .exe; in dev, use __dirname
let _configUser = '';
let _configLoaded = false;
try {
    // PORTABLE_EXECUTABLE_DIR is set by electron-builder portable wrapper to the
    // folder containing bti-agent.exe (where the user also placed agent-config.json).
    // process.execPath in a portable app points to the temp extraction dir, not the .exe.
    const configDir = process.env.PORTABLE_EXECUTABLE_DIR
        || (app.isPackaged ? path.dirname(process.execPath) : __dirname);
    const cfgPath = path.join(configDir, 'agent-config.json');
    if (fs.existsSync(cfgPath)) {
        const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
        if (cfg.server_url)  process.env.BTI_API_URL      = cfg.server_url;
        if (cfg.user_id)     process.env.BTI_USER_EMAIL   = cfg.user_id;
        if (cfg.agent_token) process.env.BTI_AGENT_TOKEN  = cfg.agent_token;
        if (cfg.vt_api_key)  process.env.BTI_VT_API_KEY   = cfg.vt_api_key;
        _configUser   = cfg.user_id || '';
        _configLoaded = true;
        console.log(`[CONFIG] Loaded agent-config.json for user: ${cfg.user_id}`);
    } else {
        console.warn('[CONFIG] agent-config.json not found - agent will run without auth token');
    }
} catch (e) {
    console.warn('[CONFIG] Could not load agent-config.json:', e.message);
}

let mainWindow;
let tray = null;

let _watcherStarted = false;
let _scanWatcher    = null;
let _backupWatcher  = null;
let _quitting       = false;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 500,
    height: 600,
    resizable: false,
    title: 'BTI Campus Endpoint Protection',
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false
    }
  });

  mainWindow.loadFile('consent.html', {
    query: {
      user:       _configUser,
      configured: _configLoaded ? '1' : '0',
    },
  });

  // Minimize to tray on close - monitoring continues silently
  mainWindow.on('close', (e) => {
    if (!app.isQuitting) {
      e.preventDefault();
      mainWindow.hide();
    }
  });
}

app.whenReady().then(() => {
  createWindow();
  createTray();
});

function createTray() {
  // 16x16 blue (#0ea5e9) PNG icon so the tray entry is always visible
  const icon = nativeImage.createFromDataURL(
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAA' +
    'AXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAAAd' +
    'SURBVDhPY+Bb+vI/JZgBXYBUPGrAqAGjBgwWAwCf15sfvApBpQAAAABJRU5ErkJggg=='
  );
  tray = new Tray(icon);
  const contextMenu = Menu.buildFromTemplate([
    { label: 'BTI Endpoint Agent - Running', enabled: false },
    { type: 'separator' },
    { label: 'Show Window', click: () => { if (mainWindow) mainWindow.show() } },
    { type: 'separator' },
    { label: 'Quit Agent', click: () => { app.isQuitting = true; app.quit() } },
  ]);
  tray.setToolTip('BTI Endpoint Protection - Monitoring Active');
  tray.setContextMenu(contextMenu);
  tray.on('double-click', () => { if (mainWindow) mainWindow.show() });
}

// Native folder-picker dialog - called from consent.html via ipcRenderer.invoke
ipcMain.handle('pick-folder', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory'],
    title: 'Select Folder',
  });
  return result.canceled ? null : result.filePaths[0];
});

ipcMain.on('user-consented', (_event, { scanDirs, backupDirs } = {}) => {
  if (_watcherStarted) {
    console.warn('[AGENT] Duplicate user-consented event - monitoring already running, ignoring');
    return;
  }
  const os = require('os');
  const defaultDirs = [
    require('path').join(os.homedir(), 'Downloads'),
    require('path').join(os.homedir(), 'Desktop'),
    require('path').join(os.homedir(), 'Documents'),
  ];
  const finalScanDirs   = (scanDirs   && scanDirs.length)   ? scanDirs   : defaultDirs;
  const finalBackupDirs = (backupDirs && backupDirs.length) ? backupDirs : defaultDirs;

  console.log('[AGENT] Scan dirs:',   finalScanDirs);
  console.log('[AGENT] Backup dirs:', finalBackupDirs);

  let refs;
  try {
    const { startWatcher } = require('./watcher');
    refs = startWatcher(finalScanDirs, finalBackupDirs);
  } catch (err) {
    console.error('[AGENT] Failed to start monitoring:', err.message);
    // startWatcher() throws only if initQueue() fails (Chokidar.watch does not throw
    // synchronously), so there are no partially-created watchers to close here.
    // _watcherStarted stays false - subsequent consent events are allowed through.
    // Note: if initQueue() partially initialized its singleton before throwing,
    // a retry will fail with "already initialized"; agent restart is required.
    return;
  }
  _scanWatcher    = refs.scanWatcher   || null;
  _backupWatcher  = refs.backupWatcher || null;
  _watcherStarted = true;

  const { startUsbMonitor } = require('./usb-monitor');
  startUsbMonitor().catch(err => console.error('[USB MONITOR] Startup error:', err.message));

  const { startVpnMonitor } = require('./vpn-monitor');
  startVpnMonitor();

  const { startVpnExtensionScanner } = require('./vpn-extension-scanner');
  startVpnExtensionScanner();

  // Start Gmail poller - ships emails_sent, emails_after_hours, avg_attachments
  startGmailPoller();

  // Start hourly heartbeat - ships real aggregated features to BTI backend
  startHeartbeat();

  // Window stays visible - user clicks "Minimize to System Tray" themselves
});

/**
 * Sends a feature snapshot to the backend every 60 seconds.
 * This keeps the behavioural baseline populated with real data.
 */
function startHeartbeat() {
  const axios = require('axios');
  const os = require('os');
  const { collectFeatures, getContextIndicators, USERNAME, USER_EMAIL } = require('./feature-collector');

  const BTI_API_BASE = process.env.BTI_API_URL || 'http://127.0.0.1:8000/api/v1';

  async function sendHeartbeat() {
    try {
      const features = await collectFeatures();
      const payload = {
        user_id: USER_EMAIL,
        event_type: 'system_activity',
        action: 'DAILY_AGGREGATE',
        timestamp: new Date().toISOString(),
        asset_tier: 'TIER2',
        context_indicators: getContextIndicators(),
        features,
        metadata: { host: os.hostname(), agent: 'electron-heartbeat' }
      };
      await axios.post(`${BTI_API_BASE}/ingestion/events`, payload, {
        headers: agentHeaders({ 'Content-Type': 'application/json' }),
        timeout: 15000
      });
      console.log(`[HEARTBEAT] Feature snapshot sent - login=${features.login_count} file_ops=${features.file_ops_count}`);
    } catch (err) {
      console.warn(`[HEARTBEAT] Backend unreachable, will retry next cycle: ${err.message}`);
    }
  }

  // Send immediately on startup, then every 60 seconds
  sendHeartbeat();
  setInterval(sendHeartbeat, 60 * 1000);
  console.log('[HEARTBEAT] Feature heartbeat started (every 60s).');
}

/**
 * Spawns gmail_poller.py as a background child process.
 * Polls Gmail SENT folder every 5 minutes and ships
 * emails_sent / emails_after_hours / avg_attachments to BTI pipeline.
 * Silently skips if Python or the poller script is not found.
 */
function startGmailPoller() {
  const scriptPath = path.join(__dirname, '..', 'backend', 'scripts', 'gmail_poller.py');
  const fs = require('fs');

  if (!fs.existsSync(scriptPath)) {
    console.log('[GMAIL] gmail_poller.py not found - email features will be 0');
    return;
  }

  // Prefer 'python' then 'python3'
  const pythonCmd = process.platform === 'win32' ? 'python' : 'python3';

  const proc = spawn(pythonCmd, [scriptPath, '--loop'], {
    env: {
      ...process.env,
      BTI_API_URL:        process.env.BTI_API_URL  || 'http://127.0.0.1:8000/api/v1',
      BTI_USER_ID:        process.env.BTI_USER_EMAIL || require('os').userInfo().username,
      PYTHONIOENCODING:   'utf-8',
      PYTHONUTF8:         '1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  proc.stdout.on('data', data => {
    const lines = data.toString().trim().split('\n');
    lines.forEach(line => { if (line.trim()) console.log(`[GMAIL] ${line}`); });
  });

  proc.stderr.on('data', data => {
    const msg = data.toString().trim();
    if (msg) console.error(`[GMAIL] ${msg}`);
  });

  proc.on('error', err => {
    console.log(`[GMAIL] Could not start poller (${err.message}) - email features will be 0`);
  });

  proc.on('exit', (code, signal) => {
    if (code !== 0 && signal !== 'SIGTERM') {
      console.log(`[GMAIL] Poller exited (code=${code}) - restarting in 60s`);
      setTimeout(startGmailPoller, 60 * 1000);
    }
  });

  console.log('[GMAIL] Gmail poller started (polls every 5 min).');
}

// ── Graceful shutdown ─────────────────────────────────────────────────────────
// Two hooks needed:
//   before-quit  → covers: tray "Quit Agent", app.quit()
//   session-end  → covers: Windows shutdown button, restart, logoff
function sendShutdownEvent() {
  const { execFileSync } = require('child_process');
  const os = require('os');
  const { USERNAME, USER_EMAIL } = require('./feature-collector');
  const BTI_API_BASE = process.env.BTI_API_URL || 'http://127.0.0.1:8000/api/v1';

  const h = new Date().getHours();
  const payload = JSON.stringify({
    user_id:    USER_EMAIL,
    event_type: 'AGENT_SHUTDOWN',
    action:     'GRACEFUL_SHUTDOWN',
    timestamp:  new Date().toISOString(),
    context_indicators: {
      is_after_hours_access:       h < 8 || h >= 18,
      has_recent_data_exfil_alert: false,
      is_privileged_user:          false,
      is_termination_period:       false,
      has_policy_violation_flag:   false,
    },
    features:   {},
    metadata:   { host: os.hostname(), agent: 'electron-heartbeat' },
  });

  try {
    // Synchronous - Windows gives very little time on session-end
    const headerArgs = Object.entries(agentHeaders({ 'Content-Type': 'application/json' }))
      .flatMap(([k, v]) => ['-H', `${k}: ${v}`]);
    execFileSync('curl', ['-s', '-X', 'POST', `${BTI_API_BASE}/ingestion/events`, ...headerArgs,
      '-d', payload, '--max-time', '3'], { timeout: 4000 });
    console.log('[AGENT] Graceful shutdown event sent.');
  } catch (err) {
    console.warn('[AGENT] Could not send shutdown event:', err.message);
  }
}

// Tray quit / programmatic quit - async drain before exit
app.on('before-quit', (event) => {
  // Re-entrant guard: the final app.quit() call fires before-quit a second time.
  // On that second pass _quitting is already true, so we return without calling
  // preventDefault() and Electron proceeds to quit normally.
  if (_quitting) return;
  _quitting = true;
  event.preventDefault();

  (async () => {
    // 1. Stop accepting new files from the file system watchers
    try { if (_scanWatcher)   await _scanWatcher.close();   } catch (_) {}
    try { if (_backupWatcher) await _backupWatcher.close(); } catch (_) {}

    // 2. Drain queue with a 5-second ceiling.  If the timeout fires first,
    //    any in-progress or memory-pending jobs are left on disk and will be
    //    retried on the next process start (at-least-once guarantee).
    if (_watcherStarted) {
      const { closeQueue } = require('./scan-queue');
      try {
        await Promise.race([
          closeQueue(),
          new Promise(r => setTimeout(r, 5000)),
        ]);
      } catch (_) {}
    }

    // 3. Send the shutdown telemetry event (synchronous curl, 3 s max)
    sendShutdownEvent();

    // 4. Allow the window close handler to proceed, then quit
    app.isQuitting = true;
    app.quit();
  })().catch(err => {
    console.error('[AGENT] Shutdown error:', err.message);
    app.isQuitting = true;
    app.quit();
  });
});

// Windows shutdown button / restart / logoff - synchronous path only
// (session-end gives too little time for async operations)
app.on('session-end', sendShutdownEvent);
