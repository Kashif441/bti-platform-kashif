const chokidar = require('chokidar');
const path = require('path');
const os = require('os');
const fs = require('fs');
const axios = require('axios');
const { uploadBackupFile } = require('./uploader');
const { collectFeatures, getContextIndicators, USERNAME: REAL_USER, USER_EMAIL: REAL_EMAIL } = require('./feature-collector');

const BTI_API_BASE = process.env.BTI_API_URL || 'http://127.0.0.1:8000/api/v1';

// Watch Downloads + Desktop + Documents for full file_ops_count coverage
const WATCH_DIRS = [
  path.join(os.homedir(), 'Downloads'),
  path.join(os.homedir(), 'Desktop'),
  path.join(os.homedir(), 'Documents'),
].filter(d => { try { return fs.existsSync(d); } catch { return false; } });

const USERNAME = REAL_USER || os.userInfo().username || 'AGENT_USER';
// USER_EMAIL is used as user_id in storage backups so files appear under
// the correct BTI account. Set BTI_USER_EMAIL env var to the user's login email.
const USER_EMAIL = REAL_EMAIL || USERNAME;
const AGENT_START_TIME = Date.now();
let isSurveillanceArmed = false;

// In-memory file ops counter — incremented on every new file event, read by feature-collector
let sessionFileOpsCount = 0;
function getSessionFileOps() { return sessionFileOpsCount; }

console.log(`[AGENT WATCHER] 👁️  Initializing surveillance on: ${WATCH_DIRS.join(', ')}`);
console.log(`[AGENT WATCHER] 👤 User Context: ${USERNAME}`);
console.log(`[AGENT WATCHER] ⏳ Scanning existing files to ignore...`);

// Ignore dotfiles, temp files, partial browser downloads, MS Office locks, and Windows junction points
const IGNORE_PATTERNS = [
  /(^|[\/\\])\../,                      // Hidden dotfiles
  /\.crdownload$/i,                     // Chrome / Edge partial download
  /\.tmp$/i,                            // Temp files
  /\.part$/i,                           // Firefox partial download
  /^~\$/,                               // MS Office lock files
  /My (Music|Videos|Pictures)/i,        // Windows junction points inside Documents
  /desktop\.ini$/i,                     // Windows desktop config
];

const watcher = chokidar.watch(WATCH_DIRS, {
  ignored: IGNORE_PATTERNS,
  ignoreInitial: true,     // Do not emit 'add' for existing files
  persistent: true,
  awaitWriteFinish: {
    stabilityThreshold: 1500,
    pollInterval: 200
  }
});

// Armed only when initial directory scan completes
watcher.on('ready', () => {
  isSurveillanceArmed = true;
  console.log(`[AGENT WATCHER] 🟢 SURVEILLANCE ARMED & READY!`);
  console.log(`[AGENT WATCHER] 🛡️  Pre-existing files ignored. Only NEW files created after ${new Date(AGENT_START_TIME).toLocaleTimeString()} will be backed up.`);
});

watcher.on('add', async (filePath) => {
  // Guard 1: Ignore any event triggered before watcher finishes initial scan
  if (!isSurveillanceArmed) {
    return;
  }

  // Guard 2: Timestamp check — ignore files modified or created before agent launch
  try {
    const stats = fs.statSync(filePath);
    const fileTime = Math.max(stats.birthtimeMs || 0, stats.ctimeMs || 0, stats.mtimeMs || 0);
    if (fileTime < (AGENT_START_TIME - 1000)) {
      return; // Pre-existing file, skip completely
    }
  } catch (e) {
    // Proceed if stats temporarily busy
  }

  // Increment session file ops counter on every new file
  sessionFileOpsCount++;

  const filename = path.basename(filePath);
  const ext = path.extname(filename).toLowerCase();
  console.log(`\n[AGENT WATCHER] 🚨 NEW FILE DETECTED: ${filename}`);

  // Ship a BTI risk event with real features
  try {
    const features = await collectFeatures();
    // Use session counter so file_ops_count reflects real activity even without audit policy
    const fileOps = Math.max(features.file_ops_count, sessionFileOpsCount);
    // Executables are higher risk
    const isExe = ['.exe', '.bat', '.cmd', '.ps1', '.vbs', '.msi'].includes(ext);
    const exeCount = isExe ? Math.max(features.exe_file_count, 1) : features.exe_file_count;

    const btiPayload = {
      user_id: USERNAME,
      event_type: 'file_access',
      action: 'FILE_DOWNLOAD',
      resource: filename,
      timestamp: new Date().toISOString(),
      asset_tier: isExe ? 'TIER1' : 'TIER2',
      context_indicators: getContextIndicators({ exfil: isExe }),
      features: {
        ...features,
        file_ops_count: fileOps,
        exe_file_count: exeCount
      },
      metadata: { source_path: filePath, host: os.hostname(), agent: 'electron-watcher' }
    };

    await axios.post(`${BTI_API_BASE}/ingestion/events`, btiPayload, {
      headers: { 'Content-Type': 'application/json', 'X-User-Role': 'admin' },
      timeout: 8000
    });
    console.log(`[AGENT WATCHER] 📡 BTI event dispatched for: ${filename}`);
  } catch (err) {
    console.error(`[AGENT WATCHER] ⚠️  BTI dispatch failed (non-fatal): ${err.message}`);
  }

  // Also back up the file to MinIO for forensic storage
  try {
    const result = await uploadBackupFile(filePath, USER_EMAIL, 'Real-time endpoint new file download detection');
    console.log(`[AGENT WATCHER] ✅ Backed up to MinIO: s3://${result.bucket}/${result.s3_key}`);
  } catch (err) {
    console.error(`[AGENT WATCHER] ❌ MinIO upload failed: ${err.message}`);
  }
});

watcher.on('error', (error) => {
  console.error(`[AGENT WATCHER] Watcher error: ${error.message}`);
});

module.exports = { watcher, getSessionFileOps: () => sessionFileOpsCount };
