/**
 * usb-monitor.js
 * Detects USB insertion/removal and watches files copied to/from the drive.
 * Reports all activity to BTI backend in real time.
 *
 * Key design decisions:
 *  - Drive detection polls every 10 s via async execFile (non-blocking).
 *  - File watcher uses ignoreInitial:false + explicit 'ready' event to build a
 *    baseline of pre-existing files.  This is more reliable than ignoreInitial:true
 *    on Windows FAT32/exFAT with usePolling:true, which can emit false 'add' events
 *    for files present before the first polling cycle completes.
 *  - watchPath always includes a trailing backslash (E:\) so chokidar watches the
 *    drive root, not the drive's current working directory (E: without backslash).
 *  - 'change' events detect files modified on the USB drive.
 *  - 'unlink' events distinguish baseline-file removals (possible USB→PC move) from
 *    deletions of files that were added after the drive was mounted.
 */

const os   = require('os');
const path = require('path');
const fs   = require('fs');
const { execFile }    = require('child_process');
const { EventEmitter } = require('events');
const axios    = require('axios');
// chokidar removed - file watching now uses a plain setInterval + readdirSync loop
const { agentHeaders }  = require('./auth-headers');
const { collectFeatures, getContextIndicators, USERNAME: REAL_USER } = require('./feature-collector');

// ── Baseline ignore patterns ─────────────────────────────────────────────────
// Applied during the synchronous readdirSync baseline scan AND as chokidar
// ignored patterns.  autorun.inf is included because Windows silently deletes
// it on USB insertion (security policy), which would otherwise generate a
// spurious remove_from_usb event.
const BASELINE_IGNORE_RE = [
    /^\./,                          // hidden files / macOS metadata
    /^System Volume Information$/i,
    /^\$RECYCLE\.BIN$/i,
    /^Thumbs\.db$/i,
    /^desktop\.ini$/i,
    /^autorun\.inf$/i,              // Windows removes this on insertion
];

function _shouldIgnoreBaseline(name) {
    return BASELINE_IGNORE_RE.some(re => re.test(name));
}

/**
 * Recursively scans a directory using readdirSync and adds every file path
 * (normalized, lowercase) to the baseline Set.
 *
 * Uses the same ignore list as the chokidar watcher so the two sets of paths
 * stay consistent.  Runs synchronously so the baseline is complete before the
 * watcher starts - eliminates every timing-based false-positive class.
 */
function _buildBaselineSync(dirPath, baseline, remainingDepth) {
    if (remainingDepth < 0) return;
    let entries;
    try {
        entries = fs.readdirSync(dirPath, { withFileTypes: true });
    } catch { return; }

    for (const entry of entries) {
        if (_shouldIgnoreBaseline(entry.name)) continue;
        const fullPath = path.join(dirPath, entry.name);
        try {
            if (entry.isDirectory()) {
                _buildBaselineSync(fullPath, baseline, remainingDepth - 1);
            } else if (entry.isFile()) {
                baseline.add(path.normalize(fullPath).toLowerCase());
            }
        } catch { /* skip inaccessible entries */ }
    }
}

const BTI_API_BASE = process.env.BTI_API_URL || 'http://127.0.0.1:8000/api/v1';
const USERNAME  = REAL_USER || os.userInfo().username || 'AGENT_USER';
const HOSTNAME  = os.hostname();

const POLL_INTERVAL_MS = 10000;

// ── Per-drive watcher state ───────────────────────────────────────────────────

// Map: drive letter → chokidar watcher instance
const driveWatchers = new Map();
// Map: drive letter → Set of normalized lowercase file paths present at mount time
const driveBaselines = new Map();
// Map: drive letter → boolean - true once chokidar 'ready' fires for that drive
const driveReady = new Map();
// Set of drive letters currently known to be inserted
let knownDrives = new Set();

// ── Test configuration (overridden by _setTestConfig) ────────────────────────
let _cfg = {
    pollIntervalMs: 250,   // chokidar polling interval - how often directory is scanned
    // usePolling:true is required on USB drives on Windows.  Native FS events
    // (ReadDirectoryChangesW) fire bulk change notifications for existing files
    // ~30-60s after mount (Defender, indexer, Autoplay), which bypass
    // ignoreInitial:true and cause false positives.  Polling reads the directory
    // itself each cycle and only fires for files genuinely absent on the last scan.
    usePolling:     true,
};

/** Override watcher parameters for tests only. Never call in production. */
function _setTestConfig(overrides) {
    _cfg = { ..._cfg, ...overrides };
}

// ── Drive detection ───────────────────────────────────────────────────────────

function getRemovableDrives() {
    return new Promise((resolve) => {
        execFile(
            'powershell',
            [
                '-NoProfile', '-NonInteractive', '-Command',
                'Get-CimInstance Win32_LogicalDisk | Where-Object {$_.DriveType -eq 2} | Select-Object -ExpandProperty DeviceID',
            ],
            { timeout: 5000, encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 },
            (err, stdout) => {
                const drives = [];
                if (!err && stdout) {
                    for (const line of stdout.split('\n').map(l => l.trim()).filter(Boolean)) {
                        if (/^[A-Z]:$/.test(line)) drives.push(line + '\\');
                    }
                }
                resolve(drives);
            }
        );
    });
}

// ── Event reporter ────────────────────────────────────────────────────────────

async function reportEvent(eventType, actionType, driveLetter, extra = {}, retries = 3) {
    const features = await collectFeatures();
    const payload = {
        user_id:           USERNAME,
        event_type:        eventType,
        action_type:       actionType,
        timestamp:         new Date().toISOString(),
        asset_tier:        'TIER1',
        context_indicators: getContextIndicators({ exfil: true }),
        features:          { ...features, device_events: Math.max(features.device_events, 1) },
        detail: {
            drive_letter: driveLetter,
            host_pc:      HOSTNAME,
            agent:        'electron',
            ...extra,
        },
    };
    for (let attempt = 1; attempt <= retries; attempt++) {
        try {
            const res = await axios.post(`${BTI_API_BASE}/ingestion/events`, payload, {
                headers: agentHeaders({ 'Content-Type': 'application/json' }),
                timeout: 15000,
            });
            console.log(`[USB] ${actionType} -> ${extra.file_name || driveLetter} (event_id: ${res.data?.event_id})`);
            return;
        } catch (err) {
            if (attempt < retries) {
                console.warn(`[USB] ${actionType} attempt ${attempt} failed (${err.message}), retrying in 3s...`);
                await new Promise(r => setTimeout(r, 3000));
            } else {
                console.error(`[USB] Failed to report ${actionType} after ${retries} attempts: ${err.message}`);
            }
        }
    }
}

// ── File watcher on USB drive ─────────────────────────────────────────────────
// Uses a direct setInterval + readdirSync scan loop instead of chokidar.
// Chokidar's internal polling proved unreliable on USB drives on Windows:
//   • usePolling+awaitWriteFinish stalls on already-complete files (add never fires)
//   • Native ReadDirectoryChangesW sends bulk notifications ~30-60s after mount
//     (Defender/indexer scan) that bypass ignoreInitial:true (false positives)
// A plain readdirSync loop avoids both problems and gives deterministic latency.

function startFileWatcher(driveLetter) {
    if (driveWatchers.has(driveLetter)) return;

    const watchPath = driveLetter.replace(/\\?$/, '\\');
    console.log(`[USB] 👁️  Starting file watcher for ${driveLetter} (building baseline)...`);

    const baseline  = new Set();   // normalized lowercase paths present at mount time
    const known     = new Set();   // all currently-known paths (baseline + added)
    const knownMeta = new Map();   // path → { size, mtime } for change detection
    driveBaselines.set(driveLetter, baseline);

    // Synchronous baseline - captures everything present at mount time.
    _buildBaselineSync(watchPath, baseline, 4);
    for (const p of baseline) {
        known.add(p);
        try {
            const st = fs.statSync(p);
            knownMeta.set(p, { size: st.size, mtime: st.mtimeMs });
        } catch { /* inaccessible - skip */ }
    }
    driveReady.set(driveLetter, true);
    console.log(`[USB] ✅  Baseline established for ${driveLetter}: ${baseline.size} existing file(s) will not be reported`);

    // EventEmitter so tests (and any external code) can subscribe to events
    // using the same .on('add'/'change'/'unlink', cb) API chokidar used.
    const emitter = new EventEmitter();

    function scanOnce() {
        // If drive root is gone the USB was ejected - skip until drive-removal
        // poll stops this watcher.
        try { fs.accessSync(watchPath); } catch { return; }

        const current = new Set();
        try {
            _buildBaselineSync(watchPath, current, 4);
        } catch { return; }

        // ── New files ────────────────────────────────────────────────────────
        for (const filePath of current) {
            if (!known.has(filePath)) {
                known.add(filePath);
                let fileSize = 0, mtime = 0;
                try { const st = fs.statSync(filePath); fileSize = st.size; mtime = st.mtimeMs; } catch {}
                knownMeta.set(filePath, { size: fileSize, mtime });
                const fileName = path.basename(filePath);
                console.log(`[USB] ➡️  NEW FILE ON USB: ${fileName} (${(fileSize / 1024).toFixed(1)} KB)`);
                emitter.emit('add', filePath);
                reportEvent('usb_file_copy', 'copy_to_usb', driveLetter, {
                    file_name:            fileName,
                    file_path:            filePath,
                    file_size_bytes:      fileSize,
                    direction:            'OUT',
                    direction_confidence: 'observed',
                    detection_source:     'filesystem_scan',
                });
            }
        }

        // ── Modified files (size or mtime changed) ───────────────────────────
        for (const filePath of current) {
            if (!known.has(filePath)) continue; // already handled above
            const prev = knownMeta.get(filePath);
            if (!prev) continue;
            try {
                const st = fs.statSync(filePath);
                if (st.size !== prev.size || st.mtimeMs !== prev.mtime) {
                    knownMeta.set(filePath, { size: st.size, mtime: st.mtimeMs });
                    // Only report if it was a baseline file (pre-existing content changed)
                    if (baseline.has(filePath)) {
                        const fileName = path.basename(filePath);
                        console.log(`[USB] 🔄  FILE MODIFIED ON USB: ${fileName}`);
                        emitter.emit('change', filePath);
                        reportEvent('usb_file_copy', 'usb_file_modified', driveLetter, {
                            file_name:        fileName,
                            file_path:        filePath,
                            file_size_bytes:  st.size,
                            direction:        'ON_USB',
                            detection_source: 'filesystem_scan',
                        });
                    }
                }
            } catch { /* file gone - handled in removed section below */ }
        }

        // ── Removed files ────────────────────────────────────────────────────
        for (const filePath of [...known]) {
            if (!current.has(filePath)) {
                known.delete(filePath);
                knownMeta.delete(filePath);
                const wasBaseline = baseline.has(filePath);
                const fileName    = path.basename(filePath);
                const action      = wasBaseline ? 'remove_from_usb' : 'usb_file_deleted';
                const direction   = wasBaseline ? 'IN_OR_DELETED'   : 'DELETED';
                const note        = wasBaseline
                    ? 'Baseline file removed - possible USB→PC move or deliberate deletion'
                    : 'Newly-added file removed from USB';
                console.log(`[USB] 🗑️  FILE REMOVED FROM USB: ${fileName} (${note})`);
                emitter.emit('unlink', filePath);
                reportEvent('usb_file_copy', action, driveLetter, {
                    file_name:         fileName,
                    file_path:         filePath,
                    direction,
                    was_baseline_file: wasBaseline,
                    note,
                    detection_source:  'filesystem_scan',
                });
            }
        }
    }

    const timer = setInterval(scanOnce, _cfg.pollIntervalMs);

    // Store emitter+timer in driveWatchers so stopFileWatcher can clear it.
    // The emitter exposes .on()/.off() - same API tests used with chokidar.
    emitter.close = () => clearInterval(timer);
    driveWatchers.set(driveLetter, emitter);
}

function stopFileWatcher(driveLetter) {
    const w = driveWatchers.get(driveLetter);
    if (w) {
        w.close();
        driveWatchers.delete(driveLetter);
        driveBaselines.delete(driveLetter);
        driveReady.delete(driveLetter);
        console.log(`[USB] 👁️  Stopped file watcher for ${driveLetter}`);
    }
}

// ── USB→PC heuristic helpers ──────────────────────────────────────────────────

/** Returns the set of currently-inserted drive letters. */
function getConnectedUsbDrives() {
    return new Set(knownDrives);
}

/**
 * Checks whether a filename matches any file in any currently-mounted USB
 * drive's baseline.  Used by watcher.js to flag a possible USB→PC transfer
 * when a file appears in watched PC directories while a USB drive is connected.
 *
 * @param {string} filename  Basename only (e.g. "report.pdf")
 * @returns {{ found: boolean, drive?: string }}
 */
function isFilenameInUsbBaseline(filename) {
    const lowerName = filename.toLowerCase();
    for (const [drive, baseline] of driveBaselines) {
        if (!driveReady.get(drive)) continue;
        for (const filePath of baseline) {
            if (path.basename(filePath) === lowerName) {
                return { found: true, drive };
            }
        }
    }
    return { found: false };
}

// ── Stale session cleanup ─────────────────────────────────────────────────────

async function closeStaleSessionsOnStartup(currentDrives) {
    const activityUser = process.env.BTI_USER_EMAIL || USERNAME;
    try {
        const resp = await axios.get(
            `${BTI_API_BASE}/usb/activity/${encodeURIComponent(activityUser)}`,
            { timeout: 5000 }
        );
        const sessions = resp.data || [];
        for (const session of sessions) {
            if (!session.ejected_at && session.drive && !session.drive.startsWith('?')) {
                const drive = session.drive;
                if (!currentDrives.has(drive)) {
                    console.log(`[USB MONITOR] 🔧 Closing stale session for ${drive} - was offline when ejected`);
                    await reportEvent('usb_device', 'device_remove', drive, {
                        device_name: session.device_name || `USB Removable Drive (${drive})`,
                        removed_at:  new Date().toISOString(),
                        note:        'agent_offline_cleanup',
                    });
                }
            }
        }
    } catch (err) {
        console.log(`[USB MONITOR] ⚠️  Could not clean stale sessions: ${err.message}`);
    }
}

// ── Main USB monitor ──────────────────────────────────────────────────────────

async function startUsbMonitor() {
    console.log(`[USB MONITOR] 🔌 Starting USB monitor (polling every ${POLL_INTERVAL_MS / 1000}s)...`);

    const initial = await getRemovableDrives();

    for (const drive of initial) {
        knownDrives.add(drive);
        console.log(`[USB MONITOR] 📋 Drive present at startup, recording session: ${drive}`);
        reportEvent('usb_device', 'device_insert', drive, {
            device_name: `USB Removable Drive (${drive})`,
            inserted_at: new Date().toISOString(),
            note:        'agent_startup',
        });
        startFileWatcher(drive);
    }

    closeStaleSessionsOnStartup(new Set(initial));

    let _pollInProgress = false;

    setInterval(async () => {
        if (_pollInProgress) return;
        _pollInProgress = true;
        try {
            const current = new Set(await getRemovableDrives());

            for (const drive of current) {
                if (!knownDrives.has(drive)) {
                    const ts = new Date().toLocaleTimeString();
                    console.log(`\n[USB MONITOR] 🚨 USB INSERTED: ${drive} at ${ts}`);
                    reportEvent('usb_device', 'device_insert', drive, {
                        device_name: `USB Removable Drive (${drive})`,
                        inserted_at: new Date().toISOString(),
                    });
                    startFileWatcher(drive);
                    knownDrives.add(drive);
                }
            }

            for (const drive of knownDrives) {
                if (!current.has(drive)) {
                    const ts = new Date().toLocaleTimeString();
                    console.log(`\n[USB MONITOR] 🔌 USB REMOVED: ${drive} at ${ts}`);
                    stopFileWatcher(drive);
                    reportEvent('usb_device', 'device_remove', drive, {
                        device_name: `USB Removable Drive (${drive})`,
                        removed_at:  new Date().toISOString(),
                    });
                    knownDrives.delete(drive);
                }
            }
        } finally {
            _pollInProgress = false;
        }
    }, POLL_INTERVAL_MS);
}

module.exports = {
    startUsbMonitor,
    getConnectedUsbDrives,
    isFilenameInUsbBaseline,
    // Test helpers - never call in production
    _setTestConfig,
    _buildBaselineSync,
    _driveBaselines: driveBaselines,
    _driveReady:     driveReady,
    _driveWatchers:  driveWatchers,
    _startFileWatcher: startFileWatcher,
    _stopFileWatcher:  stopFileWatcher,
};
