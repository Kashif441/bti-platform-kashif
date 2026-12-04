const chokidar = require('chokidar');
const path     = require('path');
const os       = require('os');
const fs       = require('fs');
const axios    = require('axios');
const { uploadBackupFile }  = require('./uploader');
const { agentHeaders }      = require('./auth-headers');
const { scanFile, getExtRisk } = require('./file-scanner');
const { collectFeatures, getContextIndicators, USERNAME: REAL_USER, USER_EMAIL: REAL_EMAIL } = require('./feature-collector');
const { initQueue, enqueueFile } = require('./scan-queue');

const BTI_API_BASE = process.env.BTI_API_URL || 'http://127.0.0.1:8000/api/v1';

const USERNAME   = REAL_USER  || os.userInfo().username || 'AGENT_USER';
const USER_EMAIL = REAL_EMAIL || USERNAME;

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
 * scanDirs   - watched for new files; each file is enqueued for scanning,
 *              backend reporting, and MinIO backup via the persistent scan queue.
 * backupDirs - folders backed up silently to MinIO without a scan.
 *              Folders already in scanDirs are automatically deduped.
 *
 * Returns { scanWatcher, backupWatcher } for shutdown use.
 */
function startWatcher(scanDirs, backupDirs) {
    const AGENT_START_TIME = Date.now();

    const normScan   = scanDirs.map(d => path.normalize(d)).filter(d => { try { return fs.existsSync(d); } catch { return false; } });
    const scanSet    = new Set(normScan);
    const normBackup = backupDirs.map(d => path.normalize(d)).filter(d => !scanSet.has(path.normalize(d)) && fs.existsSync(d));

    console.log(`[WATCHER] Scan dirs:        ${normScan.join(', ') || '(none)'}`);
    console.log(`[WATCHER] Backup-only dirs: ${normBackup.join(', ') || '(none)'}`);
    console.log(`[WATCHER] User: ${USERNAME}`);

    // ── Processor - runs inside the queue worker for each admitted file ────────
    async function scanProcessor(job /*, signal unused */) {
        // 1. Async stat - do not throw on ENOENT; file may have been deleted
        let stat;
        try {
            stat = await fs.promises.stat(job.filePath);
        } catch (e) {
            if (e.code === 'ENOENT') return 'skipped_deleted';
            throw e;   // unexpected error → outcome=error
        }

        // 2. Age filter - matches existing watcher behavior: use max of all three
        //    timestamps so recently-copied files (new birthtimeMs, old mtimeMs)
        //    are not silently skipped.  On Windows, ctimeMs === birthtimeMs.
        const fileTime = Math.max(stat.birthtimeMs || 0, stat.ctimeMs || 0, stat.mtimeMs || 0);
        if (fileTime < (AGENT_START_TIME - 1000)) return 'skipped_old';

        // 3. Scan - fallback to extension-only if scanner fails; scan_error:true
        //    is mandatory in the fallback so the backend can distinguish a failed
        //    scan from a confirmed clean scan.
        let scanResult = null;
        try {
            scanResult = await scanFile(job.filePath);
            if (!scanResult) {
                console.error(`[PROCESSOR] Scanner returned null: ${job.filePath}`);
            }
        } catch (scanErr) {
            console.error(`[PROCESSOR] Scanner threw (${scanErr.message}): ${job.filePath}`);
        }

        if (!scanResult) {
            const ext     = path.extname(job.filePath).toLowerCase();
            const extRisk = getExtRisk(ext);
            scanResult = {
                filename:         path.basename(job.filePath),
                extension:        ext,
                ext_risk_tier:    extRisk.tier,
                final_risk_tier:  extRisk.tier,
                final_risk_score: extRisk.score,
                is_malicious:     false,   // conservative default; scan_error:true is the qualifier
                is_disguised:     false,
                vt_checked:       false,
                scan_error:       true,    // distinguishes failed scan from clean scan
                scanned_at:       new Date().toISOString(),
            };
        }

        // 4. Feature collection - failure degrades gracefully to empty baseline
        const isCritical  = scanResult.final_risk_tier === 'CRITICAL';
        const isMalicious = scanResult.is_malicious || false;
        const isDisguised = scanResult.is_disguised || false;

        let features = {};
        try {
            const raw     = await collectFeatures();
            const fileOps = Math.max(raw.file_ops_count || 0, sessionFileOpsCount);
            const exeCnt  = isCritical ? Math.max(raw.exe_file_count || 0, 1) : (raw.exe_file_count || 0);
            features = { ...raw, file_ops_count: fileOps, exe_file_count: exeCnt };
        } catch (featErr) {
            console.error(`[PROCESSOR] Feature collection failed (${featErr.message}): ${job.filePath}`);
            // features stays {} - pipeline uses zero-value baseline features
        }

        // 5. Backend POST - two-category error handling
        try {
            await axios.post(`${BTI_API_BASE}/ingestion/events`, {
                user_id:            USER_EMAIL,
                event_type:         isMalicious ? 'malware_detected' : isDisguised ? 'disguised_file_detected' : 'file_access',
                action:             'FILE_DOWNLOAD',
                resource:           path.basename(job.filePath),
                timestamp:          new Date().toISOString(),
                asset_tier:         isCritical ? 'TIER1' : 'TIER2',
                context_indicators: getContextIndicators({ exfil: isCritical }),
                features,
                scan_result:        scanResult,
                metadata: {
                    source_path:    job.filePath,
                    host:           os.hostname(),
                    agent:          'electron-watcher',
                    job_id:         job.jobId,
                    risk_tier:      scanResult.final_risk_tier || 'UNKNOWN',
                    vt_malicious:   scanResult.vt_malicious   || 0,
                    vt_threat_name: scanResult.vt_threat_name || null,
                    is_disguised:   isDisguised,
                    real_extension: scanResult.real_extension || null,
                    os_user:        USERNAME,
                    file_size:      stat.size,
                },
            }, { headers: agentHeaders({ 'Content-Type': 'application/json' }), timeout: 8000 });
        } catch (err) {
            const code   = err.code;
            const status = err.response?.status;

            // Definitive non-delivery: TCP connection never established
            const noConnection = (
                code === 'ECONNREFUSED' || code === 'EHOSTUNREACH' ||
                code === 'ENETUNREACH'  || code === 'EAI_AGAIN'    ||
                code === 'ENOTFOUND'
            );
            // Pre-commit HTTP rejection: verified pre-ORM for POST /ingestion/events
            const preCommitRejection = (
                status === 400 || status === 404 ||
                status === 408 || status === 413 ||
                status === 422 || status === 429
            );

            if (noConnection || preCommitRejection) {
                console.error(`[PROCESSOR] Definitive non-delivery (${code || status}): ${job.filePath}`);
                throw err;   // outcome = 'error' - job terminal, no row written
            }

            // All other failures: delivery state unknown (ECONNRESET, ETIMEDOUT,
            // ECONNABORTED, 401, 403, 409, 500, 502, 503, etc.)
            console.error(`[PROCESSOR] delivery_unknown (${code || status}): ${job.filePath}`);
            return 'delivery_unknown';
        }

        // 6. Backup upload - best-effort; backend delivery already confirmed by 202.
        //    Never return delivery_unknown here: the backend event exists regardless.
        try {
            const reason = isMalicious
                ? `MALICIOUS FILE - ${scanResult.vt_threat_name || 'unknown threat'}`
                : isDisguised
                ? `DISGUISED FILE - claims ${scanResult.extension} is actually ${scanResult.real_extension}`
                : 'Real-time endpoint file scan';
            await uploadBackupFile(job.filePath, USER_EMAIL, reason);
        } catch (uploadErr) {
            if (uploadErr.code === 'ENOENT') {
                console.warn(`[PROCESSOR] Backup skipped - file gone after scan: ${job.filePath}`);
            } else {
                console.error(`[PROCESSOR] Backup upload failed (${uploadErr.code || uploadErr.message}): ${job.filePath}`);
            }
            return 'completed_no_backup';   // backend confirmed; backup is best-effort
        }

        return 'completed';
    }

    // Initialize the persistent scan queue with the processor above.
    // Must happen before the scan watcher starts accepting files.
    initQueue({ processor: scanProcessor });

    let scanWatcher   = null;
    let backupWatcher = null;

    // ── Scan watcher ──────────────────────────────────────────────────────────
    if (normScan.length > 0) {
        scanWatcher = chokidar.watch(normScan, {
            ignored:          IGNORE_PATTERNS,
            ignoreInitial:    true,
            persistent:       true,
            awaitWriteFinish: { stabilityThreshold: 1500, pollInterval: 200 },
        });

        scanWatcher.on('ready', () => console.log('[WATCHER] Scan watcher ARMED.'));
        scanWatcher.on('error', err => console.error(`[WATCHER] Scan error: ${err.message}`));

        // Chokidar does not await async handlers - enqueueFile is synchronous,
        // so the handler is synchronous and there is no unbounded concurrency here.
        scanWatcher.on('add', (filePath) => {
            sessionFileOpsCount++;
            // A USB→PC copy leaves the drive untouched, so it is invisible to the
            // USB watcher - correlate here, where the file actually lands.
            try {
                const { reportPossibleUsbToPcCopy } = require('./usb-monitor');
                let size = null;
                try { size = fs.statSync(filePath).size; } catch { /* raced a delete */ }
                reportPossibleUsbToPcCopy(filePath, size);
            } catch (err) {
                console.error(`[WATCHER] USB correlation failed: ${err.message}`);
            }
            const result = enqueueFile(filePath, { origin: 'watcher' });
            if (result.admitted) {
                console.log(`[WATCHER] Enqueued (${result.state}): ${path.basename(filePath)}`);
            } else {
                console.log(`[WATCHER] Enqueue rejected (${result.reason}): ${path.basename(filePath)}`);
            }
        });
    }

    // ── Backup-only watcher (no scan, fire-and-forget) ────────────────────────
    if (normBackup.length > 0) {
        backupWatcher = chokidar.watch(normBackup, {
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
                const result = await uploadBackupFile(filePath, USER_EMAIL, 'Scheduled backup - no scan');
                console.log(`[WATCHER] Backed up: s3://${result.bucket}/${result.s3_key}`);
            } catch (err) { console.error(`[WATCHER] Backup failed: ${err.message}`); }
        });
    }

    return { scanWatcher, backupWatcher };
}

module.exports = { startWatcher, getSessionFileOps: () => sessionFileOpsCount };
