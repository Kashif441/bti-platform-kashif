const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const { spawn } = require('child_process');

let mainWindow;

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
}

app.whenReady().then(() => {
  createWindow();
});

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
 * Sends a daily-aggregate feature snapshot to the backend every hour.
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

  // Send immediately on startup, then every hour
  sendHeartbeat();
  setInterval(sendHeartbeat, 60 * 1000);
  console.log('[HEARTBEAT] Hourly feature heartbeat started.');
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
