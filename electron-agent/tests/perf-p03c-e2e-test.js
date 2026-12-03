'use strict';
/**
 * perf-p03c-e2e-test.js - PERF-03C Phase 4C: First Controlled E2E Test
 *
 * Exercises the full watcher → queue → scan → feature-collection →
 * POST /events → backup upload path using real production modules.
 *
 * Does NOT require Electron.
 * Does NOT modify any production files.
 * VirusTotal: DISABLED by clearing BTI_VT_API_KEY before any module load
 *   (file-scanner.js evaluates VT_ENABLED = !!process.env.BTI_VT_API_KEY at load time).
 *
 * Run from electron-agent/ directory:
 *   node tests/perf-p03c-e2e-test.js
 */

// ── Environment - set BEFORE any require() that reads env at load time ─────────
process.env.BTI_API_URL    = process.env.BTI_API_URL    || 'http://127.0.0.1:8000/api/v1';
process.env.BTI_USER_EMAIL = process.env.BTI_USER_EMAIL || 'admin@bti.local';
// BTI_AGENT_TOKEN intentionally NOT set - sending an unregistered token causes HTTP 401
// (access.py:48 raises 401 for invalid tokens; no token → legacy mode → user_id from payload)
delete process.env.BTI_AGENT_TOKEN;
delete process.env.BTI_VT_API_KEY;  // VT explicitly disabled - established config option

const fs     = require('fs');
const path   = require('path');
const crypto = require('crypto');

const SCAN_DIR     = 'C:\\bti_e2e_test\\scan';
const BACKUP_DIR   = 'C:\\bti_e2e_test\\backup';
const FILENAME     = 'BTI_E2E_PERF03C_20261118_001.txt';
const TEST_FILE    = path.join(SCAN_DIR, FILENAME);
const TEST_CONTENT = 'BTI controlled endpoint ingestion test. No personal or sensitive data.';
const TIMEOUT_MS   = 45000;

// JSONL queue file (mirrors scan-queue.js _queueFilePath() logic)
const APPDATA      = process.env.APPDATA || '';
const QUEUE_FILE   = path.join(APPDATA, 'BTIAgent', 'scan-queue.jsonl');

// ── Banner ────────────────────────────────────────────────────────────────────
console.log('');
console.log('=== PERF-03C Phase 4C - Controlled E2E Test ===');
console.log(`Start time:  ${new Date().toISOString()}`);
console.log(`API:         ${process.env.BTI_API_URL}`);
console.log(`User:        ${process.env.BTI_USER_EMAIL}`);
console.log(`Token:       [REDACTED - X-Agent-Token header will be set]`);
console.log(`VT:          DISABLED (BTI_VT_API_KEY not set)`);
console.log(`Scan dir:    ${SCAN_DIR}`);
console.log(`Backup dir:  ${BACKUP_DIR}`);
console.log(`Test file:   ${TEST_FILE}`);
console.log(`Queue file:  ${QUEUE_FILE}`);
console.log('');

// ── Pre-flight guard ─────────────────────────────────────────────────────────
if (fs.existsSync(TEST_FILE)) {
    console.error(`[ABORT] Test file already exists: ${TEST_FILE}`);
    console.error('[ABORT] This test must start with a fresh file. Stopping.');
    process.exit(1);
}
if (!fs.existsSync(SCAN_DIR)) {
    console.error(`[ABORT] Scan directory does not exist: ${SCAN_DIR}`);
    process.exit(1);
}
if (!fs.existsSync(BACKUP_DIR)) {
    console.error(`[ABORT] Backup directory does not exist: ${BACKUP_DIR}`);
    process.exit(1);
}

// ── Require real pipeline modules (after env vars set, VT key deleted) ───────
const { startWatcher }           = require('../watcher');
const { queueStats, closeQueue } = require('../scan-queue');

// ── Main ─────────────────────────────────────────────────────────────────────
async function run() {

    // ── S1: Start watcher ────────────────────────────────────────────────────
    console.log('--- [S1] Starting scan watcher ---');
    const { scanWatcher } = startWatcher([SCAN_DIR], [BACKUP_DIR]);

    if (!scanWatcher) {
        console.error('[S1] ABORT: scanWatcher is null - scan directory not accepted.');
        process.exit(1);
    }

    await new Promise(resolve => scanWatcher.once('ready', resolve));
    console.log('[S1] Scan watcher ARMED');

    // ── S2: Independent SHA256 (computed from content, before queue touches it) ──
    const indepBuf  = Buffer.from(TEST_CONTENT, 'utf8');
    const indepHash = crypto.createHash('sha256').update(indepBuf).digest('hex');
    console.log('');
    console.log('--- [S2] Independent SHA256 (pre-write, from content buffer) ---');
    console.log(`[S2] SHA256: ${indepHash}`);

    // ── S3: Create exactly one test file ─────────────────────────────────────
    console.log('');
    console.log('--- [S3] Creating synthetic test file ---');
    const createTime = new Date().toISOString();
    fs.writeFileSync(TEST_FILE, TEST_CONTENT, 'utf8');
    const stat     = fs.statSync(TEST_FILE);
    const fileSize = stat.size;
    console.log(`[S3] File written:   ${TEST_FILE}`);
    console.log(`[S3] File size:      ${fileSize} bytes`);
    console.log(`[S3] Created at:     ${createTime}`);
    console.log(`[S3] Content:        "${TEST_CONTENT}"`);

    // ── S4: Wait for Chokidar detection + full pipeline ───────────────────────
    console.log('');
    console.log('--- [S4] Waiting for Chokidar detection + queue processing ---');
    console.log('[S4] (awaitWriteFinish stabilityThreshold=1500ms - expect ~2-10s)');

    const deadline    = Date.now() + TIMEOUT_MS;
    let everAdmitted  = false;
    let jobDone       = false;
    let finalStats    = null;

    while (Date.now() < deadline) {
        await new Promise(r => setTimeout(r, 500));
        const stats = queueStats();
        if (stats.totalTracked > 0 || stats.activeScanCount > 0) {
            if (!everAdmitted) {
                console.log(`[S4] Job admitted (totalTracked=${stats.totalTracked} active=${stats.activeScanCount})`);
            }
            everAdmitted = true;
        }
        if (everAdmitted && stats.totalTracked === 0 && stats.activeScanCount === 0) {
            jobDone    = true;
            finalStats = stats;
            break;
        }
    }

    if (!jobDone) {
        const stats = queueStats();
        console.error(`[S4] TIMEOUT - ${JSON.stringify(stats)}`);
        console.error('[S4] Preserving queue and log state. NOT retrying.');
        await scanWatcher.close().catch(() => {});
        process.exit(1);
    }
    console.log(`[S4] Processing complete - ${JSON.stringify(finalStats)}`);

    // ── S5: Extract job_id from queue JSONL file ──────────────────────────────
    console.log('');
    console.log('--- [S5] Reading queue file for job_id ---');
    let jobId = null;
    try {
        const rawLines = fs.readFileSync(QUEUE_FILE, 'utf8').split('\n').filter(l => l.trim());
        const recs     = rawLines.map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);

        const enqRec  = recs.find(r => r.type === 'enqueue' && r.filePath === TEST_FILE);
        const doneRec = enqRec ? recs.find(r => r.type === 'done' && r.jobId === enqRec.jobId) : null;

        if (enqRec) {
            jobId = enqRec.jobId;
            console.log(`[S5] job_id:         ${jobId}`);
            console.log(`[S5] enqueuedAt:     ${new Date(enqRec.enqueuedAt).toISOString()}`);
            console.log(`[S5] origin:         ${enqRec.origin}`);
        } else {
            console.log('[S5] Enqueue record not found in queue file - likely compacted after completion.');
            console.log('[S5] job_id must be correlated via backend detail.job_id column.');
        }

        if (doneRec) {
            console.log(`[S5] outcome:        ${doneRec.outcome}`);
            console.log(`[S5] completedAt:    ${new Date(doneRec.completedAt).toISOString()}`);
            if (doneRec.error) console.log(`[S5] error:          ${doneRec.error}`);
        }
    } catch (e) {
        console.log(`[S5] Could not read queue file: ${e.message}`);
    }

    // ── S6: Close watcher and queue ───────────────────────────────────────────
    console.log('');
    console.log('--- [S6] Graceful shutdown ---');
    await scanWatcher.close();
    const closeResult = await closeQueue();
    console.log(`[S6] closeQueue result: ${closeResult.outcome}`);

    // ── S7: Summary ───────────────────────────────────────────────────────────
    console.log('');
    console.log('=== PIPELINE SUMMARY ===');
    console.log(`Test filename:      ${FILENAME}`);
    console.log(`job_id:             ${jobId || '(check detail.job_id in DB)'}`);
    console.log(`Independent SHA256: ${indepHash}`);
    console.log(`File size:          ${fileSize} bytes`);
    console.log(`Created at:         ${createTime}`);
    console.log(`VT status:          DISABLED - no upload to VirusTotal`);
    console.log('');
    console.log('Post-test: query PostgreSQL and MinIO using filename + job_id above.');
    console.log('End time:           ' + new Date().toISOString());
}

run().catch(err => {
    console.error('[FATAL]', err.message);
    console.error(err.stack);
    process.exit(1);
});
