const chokidar = require('chokidar');
const path     = require('path');
const os       = require('os');
const fs       = require('fs');
const axios    = require('axios');
const { uploadBackupFile }  = require('./uploader');
const { agentHeaders }      = require('./auth-headers');
const { scanFile }          = require('./file-scanner');
const { collectFeatures, getContextIndicators, USERNAME: REAL_USER, USER_EMAIL: REAL_EMAIL } = require('./feature-collector');

const BTI_API_BASE = process.env.BTI_API_URL || 'http://127.0.0.1:8000/api/v1';

const USERNAME         = REAL_USER  || os.userInfo().username || 'AGENT_USER';
const USER_EMAIL       = REAL_EMAIL || USERNAME;

const IGNORE_PATTERNS = [
    /(^|[\/\\])\../,
    /\.crdownload$/i,
    /\.tmp$/i,
    /\.part$/i,
    /^~\$/,
    /My (Music|Videos|Pictures)/i,
    /desktop\.ini$/i,
];

let sessionFileOpsCount = 0;

/**
 * Start file monitoring with user-chosen folders.
 *
 * scanDirs   — watched for new files; each file is scanned for threats and
 *              reported to the BTI backend (also backed up to MinIO).
 * backupDirs — folders that are backed up silently to MinIO without a virus
 *              scan. Folders already in scanDirs are automatically deduped.
 */
function startWatcher(scanDirs, backupDirs) {
    const AGENT_START_TIME = Date.now();

    const normScan   = scanDirs.map(d => path.normalize(d)).filter(d => { try { return fs.existsSync(d); } catch { return false; } });
    const scanSet    = new Set(normScan);
    const normBackup = backupDirs.map(d => path.normalize(d)).filter(d => !scanSet.has(path.normalize(d)) && fs.existsSync(d));

    console.log(`[WATCHER] Scan dirs:        ${normScan.join(', ') || '(none)'}`);
    console.log(`[WATCHER] Backup-only dirs: ${normBackup.join(', ') || '(none)'}`);
    console.log(`[WATCHER] User: ${USERNAME}`);

    // ── Scan watcher ──────────────────────────────────────────────────────────
    if (normScan.length > 0) {
        const scanWatcher = chokidar.watch(normScan, {
            ignored:          IGNORE_PATTERNS,
            ignoreInitial:    true,
            persistent:       true,
            awaitWriteFinish: { stabilityThreshold: 1500, pollInterval: 200 },
        });

        scanWatcher.on('ready', () => console.log('[WATCHER] Scan watcher ARMED.'));
        scanWatcher.on('error', err => console.error(`[WATCHER] Scan error: ${err.message}`));

        scanWatcher.on('add', async (filePath) => {
            try {
                const stats    = fs.statSync(filePath);
                const fileTime = Math.max(stats.birthtimeMs || 0, stats.ctimeMs || 0, stats.mtimeMs || 0);
                if (fileTime < (AGENT_START_TIME - 1000)) return;
            } catch { /* proceed */ }

            sessionFileOpsCount++;
            const filename = path.basename(filePath);
            console.log(`\n[WATCHER] NEW FILE (scan): ${filename}`);

            let scanResult = null;
            try { scanResult = await scanFile(filePath); } catch (err) { console.error(`[WATCHER] Scanner error: ${err.message}`); }

            // Fallback scan result so the event is never filtered out on the frontend
            if (!scanResult) {
                const { getExtRisk } = require('./file-scanner');
                const ext = path.extname(filename).toLowerCase();
                const extRisk = getExtRisk(ext);
                scanResult = {
                    filename,
                    extension:        ext,
                    ext_risk_tier:    extRisk.tier,
                    final_risk_tier:  extRisk.tier,
                    final_risk_score: extRisk.score,
                    is_malicious:     false,
                    is_disguised:     false,
                    vt_checked:       false,
                    scan_error:       true,
                    scanned_at:       new Date().toISOString(),
                };
            }

            const isCritical  = scanResult?.final_risk_tier === 'CRITICAL';
            const isMalicious = scanResult?.is_malicious    || false;
            const isDisguised = scanResult?.is_disguised    || false;

            let features = {};
            try {
                const raw     = await collectFeatures();
                const fileOps = Math.max(raw.file_ops_count, sessionFileOpsCount);
                const exeCnt  = isCritical ? Math.max(raw.exe_file_count, 1) : raw.exe_file_count;
                features = { ...raw, file_ops_count: fileOps, exe_file_count: exeCnt };
            } catch (err) { console.error(`[WATCHER] Feature error: ${err.message}`); }

            try {
                await axios.post(`${BTI_API_BASE}/ingestion/events`, {
                    user_id:            USERNAME,
                    event_type:         isMalicious ? 'malware_detected' : isDisguised ? 'disguised_file_detected' : 'file_access',
                    action:             'FILE_DOWNLOAD',
                    resource:           filename,
                    timestamp:          new Date().toISOString(),
                    asset_tier:         isCritical ? 'TIER1' : 'TIER2',
                    context_indicators: getContextIndicators({ exfil: isCritical }),
                    features,
                    scan_result:        scanResult,
                    metadata: {
                        source_path: filePath, host: os.hostname(), agent: 'electron-watcher',
                        risk_tier: scanResult?.final_risk_tier || 'UNKNOWN',
                        vt_malicious: scanResult?.vt_malicious || 0,
                        vt_threat_name: scanResult?.vt_threat_name || null,
                        is_disguised: isDisguised,
                        real_extension: scanResult?.real_extension || null,
                    },
                }, { headers: agentHeaders({ 'Content-Type': 'application/json' }), timeout: 8000 });
                console.log(`[WATCHER] Event sent — tier=${scanResult?.final_risk_tier} malicious=${isMalicious}`);
            } catch (err) { console.error(`[WATCHER] BTI dispatch failed: ${err.message}`); }

            try {
                const reason = isMalicious
                    ? `MALICIOUS FILE — ${scanResult?.vt_threat_name || 'unknown threat'}`
                    : isDisguised
                    ? `DISGUISED FILE — claims ${scanResult?.extension} is actually ${scanResult?.real_extension}`
                    : 'Real-time endpoint file scan';
                const result = await uploadBackupFile(filePath, USER_EMAIL, reason);
                console.log(`[WATCHER] Backed up: s3://${result.bucket}/${result.s3_key}`);
            } catch (err) { console.error(`[WATCHER] MinIO backup failed: ${err.message}`); }
        });
    }

    // ── Backup-only watcher (no scan) ─────────────────────────────────────────
    if (normBackup.length > 0) {
        const backupWatcher = chokidar.watch(normBackup, {
            ignored:          IGNORE_PATTERNS,
            ignoreInitial:    true,
            persistent:       true,
            awaitWriteFinish: { stabilityThreshold: 1500, pollInterval: 200 },
        });

        backupWatcher.on('ready', () => console.log('[WATCHER] Backup watcher ARMED.'));
        backupWatcher.on('error', err => console.error(`[WATCHER] Backup error: ${err.message}`));

        backupWatcher.on('add', async (filePath) => {
            const filename = path.basename(filePath);
            console.log(`\n[WATCHER] NEW FILE (backup only): ${filename}`);
            try {
                const result = await uploadBackupFile(filePath, USER_EMAIL, 'Scheduled backup — no scan');
                console.log(`[WATCHER] Backed up: s3://${result.bucket}/${result.s3_key}`);
            } catch (err) { console.error(`[WATCHER] Backup failed: ${err.message}`); }
        });
    }
}

module.exports = { startWatcher, getSessionFileOps: () => sessionFileOpsCount };
