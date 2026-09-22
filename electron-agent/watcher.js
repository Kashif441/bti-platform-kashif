const chokidar = require('chokidar');
const path = require('path');
const os = require('os');
const fs = require('fs');
const { uploadBackupFile } = require('./uploader');

const WATCH_DIR = path.join(os.homedir(), 'Downloads');
const USERNAME = os.userInfo().username || 'AGENT_USER';
const AGENT_START_TIME = Date.now();
let isSurveillanceArmed = false;

console.log(`[AGENT WATCHER] 👁️  Initializing surveillance on: ${WATCH_DIR}`);
console.log(`[AGENT WATCHER] 👤 User Context: ${USERNAME}`);
console.log(`[AGENT WATCHER] ⏳ Scanning existing files to ignore...`);

// Ignore dotfiles, temp files, partial browser downloads, and MS Office locks
const IGNORE_PATTERNS = [
  /(^|[\/\\])\../,        // Hidden dotfiles
  /\.crdownload$/i,       // Chrome / Edge partial download
  /\.tmp$/i,              // Temp files
  /\.part$/i,             // Firefox partial download
  /^~\$/                  // MS Office lock files
];

const watcher = chokidar.watch(WATCH_DIR, {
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

  const filename = path.basename(filePath);
  console.log(`\n[AGENT WATCHER] 🚨 NEW FILE DETECTED: ${filename}`);

  try {
    const result = await uploadBackupFile(filePath, USERNAME, 'Real-time endpoint new file download detection');
    console.log(`[AGENT WATCHER] ✅ Successfully backed up to MinIO S3: s3://${result.bucket}/${result.s3_key}`);
  } catch (err) {
    console.error(`[AGENT WATCHER] ❌ Upload failed: ${err.message}`);
  }
});

watcher.on('error', (error) => {
  console.error(`[AGENT WATCHER] Watcher error: ${error.message}`);
});

module.exports = watcher;
