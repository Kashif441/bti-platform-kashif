/**
 * usb-monitor.js
 * Detects USB insertion/removal and watches files copied to/from the drive.
 * Reports all activity to BTI backend in real time.
 */

const os = require('os');
const path = require('path');
const axios = require('axios');
const chokidar = require('chokidar');
const { agentHeaders } = require('./auth-headers');
const { collectFeatures, getContextIndicators, USERNAME: REAL_USER } = require('./feature-collector');

const BTI_API_BASE = process.env.BTI_API_URL || 'http://127.0.0.1:8000/api/v1';
const USERNAME = REAL_USER || os.userInfo().username || 'AGENT_USER';
const HOSTNAME = os.hostname();
const POLL_INTERVAL_MS = 3000;

let knownDrives = new Set();
// Map: drive letter → chokidar watcher instance
const driveWatchers = new Map();

// ── Drive detection ───────────────────────────────────────────────────────────

function getRemovableDrives() {
    const drives = [];
    try {
        const { execSync } = require('child_process');
        const output = execSync(
            'powershell -NoProfile -Command "Get-CimInstance Win32_LogicalDisk | Where-Object {$_.DriveType -eq 2} | Select-Object -ExpandProperty DeviceID"',
            { timeout: 5000 }
        ).toString();
        for (const line of output.split('\n').map(l => l.trim()).filter(Boolean)) {
            if (/^[A-Z]:$/.test(line)) drives.push(line + '\\');
        }
    } catch {}
    return drives;
}

// ── Event reporter ────────────────────────────────────────────────────────────

async function reportEvent(eventType, actionType, driveLetter, extra = {}, retries = 3) {
    const features = await collectFeatures();
    const payload = {
        user_id: USERNAME,
        event_type: eventType,
        action: actionType,
        timestamp: new Date().toISOString(),
        asset_tier: 'TIER1',
        context_indicators: getContextIndicators({ exfil: true }),
        features: { ...features, device_events: Math.max(features.device_events, 1) },
        detail: {
            drive_letter: driveLetter,
            host_pc: HOSTNAME,
            agent: 'electron',
            ...extra
        }
    };
    for (let attempt = 1; attempt <= retries; attempt++) {
        try {
            const res = await axios.post(`${BTI_API_BASE}/ingestion/events`, payload, {
                headers: agentHeaders({ 'Content-Type': 'application/json' }),
                timeout: 15000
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

function startFileWatcher(driveLetter) {
    if (driveWatchers.has(driveLetter)) return;

    // Normalize: chokidar on Windows prefers "E:" over "E:\" for removable drives
    const watchPath = driveLetter.replace(/\\$/, '');

    console.log(`[USB] 👁️  Watching files on ${driveLetter}...`);

    const watcher = chokidar.watch(watchPath, {
        ignoreInitial: true,   // ignore files already on USB at insert time
        persistent: true,
        depth: 3,              // watch up to 3 folders deep
        usePolling: true,      // required on Windows for FAT32/exFAT removable drives
        interval: 300,         // polling interval in ms
        binaryInterval: 500,
        awaitWriteFinish: { stabilityThreshold: 300, pollInterval: 100 },
        ignored: [/(^|[\/\\])\../, /System Volume Information/, /\$RECYCLE\.BIN/]
    });

    watcher.on('add', (filePath) => {
        const fileName = path.basename(filePath);
        const fileSize = (() => { try { return require('fs').statSync(filePath).size; } catch { return 0; } })();
        console.log(`[USB] ➡️  FILE COPIED TO USB: ${fileName} (${(fileSize/1024).toFixed(1)} KB)`);
        reportEvent('usb_file_copy', 'copy_to_usb', driveLetter, {
            file_name: fileName,
            file_path: filePath,
            file_size_bytes: fileSize,
            direction: 'OUT'   // file going OUT from PC to USB
        });
    });

    watcher.on('unlink', (filePath) => {
        const fileName = path.basename(filePath);
        console.log(`[USB] ⬅️  FILE REMOVED FROM USB: ${fileName}`);
        reportEvent('usb_file_copy', 'remove_from_usb', driveLetter, {
            file_name: fileName,
            file_path: filePath,
            direction: 'IN'    // file taken IN from USB (or deleted)
        });
    });

    watcher.on('error', err => console.error(`[USB] Watcher error: ${err.message}`));

    driveWatchers.set(driveLetter, watcher);
}

function stopFileWatcher(driveLetter) {
    const w = driveWatchers.get(driveLetter);
    if (w) {
        w.close();
        driveWatchers.delete(driveLetter);
        console.log(`[USB] 👁️  Stopped file watcher for ${driveLetter}`);
    }
}

// ── Stale session cleanup ─────────────────────────────────────────────────────

async function closeStaleSessionsOnStartup(currentDrives) {
    // Use the email resolved from agent-config (set by main.js as BTI_USER_EMAIL), which
    // is how events are stored in the DB. Fall back to Windows username for older installs.
    const activityUser = process.env.BTI_USER_EMAIL || USERNAME;
    try {
        const resp = await axios.get(`${BTI_API_BASE}/usb/activity/${encodeURIComponent(activityUser)}`, { timeout: 5000 });
        const sessions = resp.data || [];
        for (const session of sessions) {
            if (!session.ejected_at && session.drive && !session.drive.startsWith('?')) {
                const drive = session.drive;
                if (!currentDrives.has(drive)) {
                    console.log(`[USB MONITOR] 🔧 Closing stale session for ${drive} — was offline when ejected`);
                    await reportEvent('usb_device', 'device_remove', drive, {
                        device_name: session.device_name || `USB Removable Drive (${drive})`,
                        removed_at: new Date().toISOString(),
                        note: 'agent_offline_cleanup'
                    });
                }
            }
        }
    } catch (err) {
        console.log(`[USB MONITOR] ⚠️  Could not clean stale sessions: ${err.message}`);
    }
}

// ── Main USB monitor ──────────────────────────────────────────────────────────

function startUsbMonitor() {
    console.log(`[USB MONITOR] 🔌 Starting USB monitor (polling every ${POLL_INTERVAL_MS / 1000}s)...`);

    const initial = getRemovableDrives();

    // Report insert for drives already connected when agent starts so eject is always paired
    for (const drive of initial) {
        knownDrives.add(drive);
        console.log(`[USB MONITOR] 📋 Drive present at startup, recording session: ${drive}`);
        reportEvent('usb_device', 'device_insert', drive, {
            device_name: `USB Removable Drive (${drive})`,
            inserted_at: new Date().toISOString(),
            note: 'agent_startup'
        });
        startFileWatcher(drive);
    }

    // Close any sessions left open from a previous agent run that are no longer connected
    closeStaleSessionsOnStartup(new Set(initial));

    setInterval(() => {
        const current = new Set(getRemovableDrives());

        // New insertions
        for (const drive of current) {
            if (!knownDrives.has(drive)) {
                const ts = new Date().toLocaleTimeString();
                console.log(`\n[USB MONITOR] 🚨 USB INSERTED: ${drive} at ${ts}`);
                reportEvent('usb_device', 'device_insert', drive, {
                    device_name: `USB Removable Drive (${drive})`,
                    inserted_at: new Date().toISOString()
                });
                startFileWatcher(drive);
                knownDrives.add(drive);
            }
        }

        // Removals
        for (const drive of knownDrives) {
            if (!current.has(drive)) {
                const ts = new Date().toLocaleTimeString();
                console.log(`\n[USB MONITOR] 🔌 USB REMOVED: ${drive} at ${ts}`);
                stopFileWatcher(drive);
                reportEvent('usb_device', 'device_remove', drive, {
                    device_name: `USB Removable Drive (${drive})`,
                    removed_at: new Date().toISOString()
                });
                knownDrives.delete(drive);
            }
        }
    }, POLL_INTERVAL_MS);
}

module.exports = { startUsbMonitor };
