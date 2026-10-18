const { app, BrowserWindow, ipcMain, Tray, Menu, nativeImage } = require('electron');
const path = require('path');
const { spawn } = require('child_process');

let mainWindow;
let tray = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 480,
    height: 380,
    resizable: false,
    title: 'BTI Campus Endpoint Protection',
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false
    }
  });

  mainWindow.loadFile('consent.html');

  // Minimize to tray on close — monitoring continues silently
  mainWindow.on('close', (e) => {
    if (!app.isQuiting) {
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
  // Blank 16x16 icon — replace with actual icon path if available
  const icon = nativeImage.createEmpty();
  tray = new Tray(icon);
  const contextMenu = Menu.buildFromTemplate([
    { label: 'BTI Endpoint Agent — Running', enabled: false },
    { type: 'separator' },
    { label: 'Show Window', click: () => { if (mainWindow) mainWindow.show() } },
    { type: 'separator' },
    { label: 'Quit Agent', click: () => { app.isQuiting = true; app.quit() } },
  ]);
  tray.setToolTip('BTI Endpoint Protection — Monitoring Active');
  tray.setContextMenu(contextMenu);
  tray.on('double-click', () => { if (mainWindow) mainWindow.show() });
}

ipcMain.on('user-consented', () => {
  console.log('[AGENT] User agreed to policy. Starting background watcher on Downloads...');
  require('./watcher');

  const { startUsbMonitor } = require('./usb-monitor');
  startUsbMonitor();

  const { startVpnMonitor } = require('./vpn-monitor');
  startVpnMonitor();

  const { startVpnExtensionScanner } = require('./vpn-extension-scanner');
  startVpnExtensionScanner();

  // Start Gmail poller — ships emails_sent, emails_after_hours, avg_attachments
  startGmailPoller();

  // Start hourly heartbeat — ships real aggregated features to BTI backend
  startHeartbeat();

  if (mainWindow) {
    mainWindow.hide(); // Runs silently in background
  }
});

/**
 * Sends a feature snapshot to the backend every 60 seconds.
 * This keeps the behavioural baseline populated with real data.
 */
function startHeartbeat() {
  const axios = require('axios');
  const os = require('os');
  const { collectFeatures, getContextIndicators, USERNAME } = require('./feature-collector');

  const BTI_API_BASE = process.env.BTI_API_URL || 'http://127.0.0.1:8000/api/v1';

  async function sendHeartbeat() {
    try {
      const features = await collectFeatures();
      const payload = {
        user_id: USERNAME || os.userInfo().username,
        event_type: 'system_activity',
        action: 'DAILY_AGGREGATE',
        timestamp: new Date().toISOString(),
        asset_tier: 'TIER2',
        context_indicators: getContextIndicators(),
        features,
        metadata: { host: os.hostname(), agent: 'electron-heartbeat' }
      };
      await axios.post(`${BTI_API_BASE}/ingestion/events`, payload, {
        headers: { 'Content-Type': 'application/json', 'X-User-Role': 'admin' },
        timeout: 15000
      });
      console.log(`[HEARTBEAT] Feature snapshot sent — login=${features.login_count} file_ops=${features.file_ops_count}`);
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
    console.log('[GMAIL] gmail_poller.py not found — email features will be 0');
    return;
  }

  // Prefer 'python' then 'python3'
  const pythonCmd = process.platform === 'win32' ? 'python' : 'python3';

  const proc = spawn(pythonCmd, [scriptPath, '--loop'], {
    env: {
      ...process.env,
      BTI_API_URL:        process.env.BTI_API_URL  || 'http://127.0.0.1:8000/api/v1',
      BTI_USER_ID:        process.env.BTI_USER_ID  || require('os').userInfo().username,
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
    console.log(`[GMAIL] Could not start poller (${err.message}) — email features will be 0`);
  });

  proc.on('exit', (code, signal) => {
    if (code !== 0 && signal !== 'SIGTERM') {
      console.log(`[GMAIL] Poller exited (code=${code}) — restarting in 60s`);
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
  const { execSync } = require('child_process');
  const os = require('os');
  const { USERNAME } = require('./feature-collector');
  const BTI_API_BASE = process.env.BTI_API_URL || 'http://127.0.0.1:8000/api/v1';

  const payload = JSON.stringify({
    user_id:    USERNAME || os.userInfo().username,
    event_type: 'AGENT_SHUTDOWN',
    action:     'GRACEFUL_SHUTDOWN',
    timestamp:  new Date().toISOString(),
    features:   {},
    metadata:   { host: os.hostname(), agent: 'electron-heartbeat' },
  });

  try {
    // Synchronous — Windows gives very little time on session-end
    execSync(
      `curl -s -X POST "${BTI_API_BASE}/ingestion/events" -H "Content-Type: application/json" -H "X-User-Role: it_head" -d "${payload.replace(/"/g, '\\"')}" --max-time 3`,
      { timeout: 4000 }
    );
    console.log('[AGENT] Graceful shutdown event sent.');
  } catch (err) {
    console.warn('[AGENT] Could not send shutdown event:', err.message);
  }
}

// Tray quit / programmatic quit
app.on('before-quit', sendShutdownEvent);

// Windows shutdown button / restart / logoff
app.on('session-end', sendShutdownEvent);
