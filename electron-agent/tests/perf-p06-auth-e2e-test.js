'use strict';
/**
 * perf-p06-auth-e2e-test.js - PERF-03C Phase 6: Authenticated E2E Verification
 *
 * Receives a pre-provisioned agent token via environment variable BTI_AGENT_TOKEN.
 * Runs one controlled synthetic file through the full pipeline with
 * proper X-Agent-Token authentication.
 *
 * Token provisioning is done separately (see Phase 6 provisioning procedure
 * in the final report). This script only consumes the token.
 *
 * Security:
 *   - Token value is never printed or logged - only its presence is confirmed.
 *   - User_id from the provisioning endpoint (safe metadata) is passed via env.
 *
 * Required env vars:
 *   BTI_AGENT_TOKEN    - provisioned token value (do not print)
 *   BTI_TOKEN_USER     - user_id the token was provisioned for (safe to log)
 *
 * Run from electron-agent/ directory:
 *   set BTI_AGENT_TOKEN=<token>
 *   set BTI_TOKEN_USER=ithead@bti.local
 *   node tests/perf-p06-auth-e2e-test.js
 */

// ── Env validation BEFORE any require() ──────────────────────────────────────
if (!process.env.BTI_AGENT_TOKEN) {
    console.error('[ABORT] BTI_AGENT_TOKEN is not set.');
    console.error('[ABORT] Provision a token via POST /api/v1/agent/provision and set this env var.');
    process.exit(1);
}
delete process.env.BTI_VT_API_KEY;
process.env.BTI_API_URL    = process.env.BTI_API_URL    || 'http://127.0.0.1:8000/api/v1';
// Use the provisioned token's user_id as BTI_USER_EMAIL for identity consistency
const TOKEN_USER = process.env.BTI_TOKEN_USER || 'ithead@bti.local';
process.env.BTI_USER_EMAIL = TOKEN_USER;

const fs     = require('fs');
const path   = require('path');
const crypto = require('crypto');

const SCAN_DIR     = 'C:\\bti_e2e_test\\scan';
const BACKUP_DIR   = 'C:\\bti_e2e_test\\backup';
const FILENAME     = 'BTI_E2E_PERF03C_P6_20261118_001.txt';
const TEST_FILE    = path.join(SCAN_DIR, FILENAME);
const TEST_CONTENT = 'BTI Phase 6 authenticated E2E verification. No personal or sensitive data.';
const TIMEOUT_MS   = 45000;
const APPDATA      = process.env.APPDATA || '';
const QUEUE_FILE   = path.join(APPDATA, 'BTIAgent', 'scan-queue.jsonl');

// ── Banner ────────────────────────────────────────────────────────────────────
console.log('');
console.log('=== PERF-03C Phase 6 - Authenticated E2E Verification ===');
console.log(`Start time:    ${new Date().toISOString()}`);
console.log(`API:           ${process.env.BTI_API_URL}`);
console.log(`User:          ${TOKEN_USER}`);
console.log(`Token:         SET (value not shown)`);
console.log(`VT:            DISABLED`);
console.log(`Test file:     ${TEST_FILE}`);
console.log(`Queue file:    ${QUEUE_FILE}`);
console.log('');

// ── Pre-flight guard ──────────────────────────────────────────────────────────
if (fs.existsSync(TEST_FILE)) {
    console.error(`[ABORT] Test file already exists: ${TEST_FILE}`);
    process.exit(1);
}
if (!fs.existsSync(SCAN_DIR) || !fs.existsSync(BACKUP_DIR)) {
    console.error('[ABORT] Test directories missing.');
    process.exit(1);
}

// ── Verify token header is set (without printing value) ──────────────────────
const { agentHeaders } = require('../auth-headers');
const headers0 = agentHeaders();
const tokenHeaderPresent = 'X-Agent-Token' in headers0;
console.log(`--- [P] Pre-flight token check ---`);
console.log(`[P] X-Agent-Token header present: ${tokenHeaderPresent}`);
if (!tokenHeaderPresent) {
    console.error('[ABORT] Token not present in headers - BTI_AGENT_TOKEN not loaded.');
    process.exit(1);
}

// ── Load production pipeline modules ─────────────────────────────────────────
const { startWatcher }           = require('../watcher');
const { queueStats, closeQueue } = require('../scan-queue');

// ── Main ─────────────────────────────────────────────────────────────────────
async function run() {

    // ── S1: Start watcher ────────────────────────────────────────────────────
    console.log('');
    console.log('--- [S1] Starting scan watcher ---');
    const { scanWatcher } = startWatcher([SCAN_DIR], [BACKUP_DIR]);
    if (!scanWatcher) {
        console.error('[S1] ABORT: scanWatcher null.');
        process.exit(1);
    }
    await new Promise(resolve => scanWatcher.once('ready', resolve));
    console.log('[S1] Scan watcher ARMED');

    // ── S2: Independent SHA256 ────────────────────────────────────────────────
    const indepBuf  = Buffer.from(TEST_CONTENT, 'utf8');
    const indepHash = crypto.createHash('sha256').update(indepBuf).digest('hex');
    console.log('');
    console.log('--- [S2] Independent SHA256 (pre-write) ---');
    console.log(`[S2] SHA256:    ${indepHash}`);
    console.log(`[S2] File size: ${indepBuf.length} bytes (expected bytes_transferred=0, file_size=${indepBuf.length} in metadata)`);

    // ── S3: Create test file ──────────────────────────────────────────────────
    console.log('');
    console.log('--- [S3] Creating synthetic test file ---');
    const createTime = new Date().toISOString();
    fs.writeFileSync(TEST_FILE, TEST_CONTENT, 'utf8');
    const stat     = fs.statSync(TEST_FILE);
    const fileSize = stat.size;
    console.log(`[S3] Written:    ${TEST_FILE}`);
    console.log(`[S3] Size:       ${fileSize} bytes`);
    console.log(`[S3] Created at: ${createTime}`);

    // ── S4: Wait for pipeline ─────────────────────────────────────────────────
    console.log('');
    console.log('--- [S4] Waiting for pipeline completion ---');
    const deadline   = Date.now() + TIMEOUT_MS;
    let everAdmitted = false;
    let jobDone      = false;
    let finalStats   = null;

    while (Date.now() < deadline) {
        await new Promise(r => setTimeout(r, 500));
        const stats = queueStats();
        if ((stats.totalTracked > 0 || stats.activeScanCount > 0) && !everAdmitted) {
            console.log(`[S4] Job admitted (totalTracked=${stats.totalTracked} active=${stats.activeScanCount})`);
            everAdmitted = true;
        }
        if (everAdmitted && stats.totalTracked === 0 && stats.activeScanCount === 0) {
            jobDone    = true;
            finalStats = stats;
            break;
        }
    }

    if (!jobDone) {
        console.error(`[S4] TIMEOUT - ${JSON.stringify(queueStats())}`);
        await scanWatcher.close().catch(() => {});
        process.exit(1);
    }
    console.log(`[S4] Processing complete - ${JSON.stringify(finalStats)}`);

    // ── S5: Extract job_id from queue file ────────────────────────────────────
    console.log('');
    console.log('--- [S5] Reading queue file ---');
    let jobId = null;
    let queueOutcome = null;
    try {
        const lines = fs.readFileSync(QUEUE_FILE, 'utf8').split('\n').filter(l => l.trim());
        const recs  = lines.map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
        const allEnq = recs.filter(r => r.type === 'enqueue' && r.filePath === TEST_FILE);
        const enqRec = allEnq[allEnq.length - 1]; // most recent
        const doneRec = enqRec ? recs.find(r => r.type === 'done' && r.jobId === enqRec.jobId) : null;

        if (enqRec) {
            jobId = enqRec.jobId;
            console.log(`[S5] job_id:      ${jobId}`);
            console.log(`[S5] enqueuedAt:  ${new Date(enqRec.enqueuedAt).toISOString()}`);
        } else {
            console.log('[S5] Enqueue record not in queue file (may have compacted).');
        }
        if (doneRec) {
            queueOutcome = doneRec.outcome;
            console.log(`[S5] outcome:     ${queueOutcome}`);
            console.log(`[S5] completedAt: ${new Date(doneRec.completedAt).toISOString()}`);
            if (doneRec.error) console.log(`[S5] error:       ${doneRec.error}`);
        }
    } catch (e) {
        console.log(`[S5] Could not read queue file: ${e.message}`);
    }

    // ── S6: Graceful shutdown ─────────────────────────────────────────────────
    console.log('');
    console.log('--- [S6] Graceful shutdown ---');
    await scanWatcher.close();
    const closeResult = await closeQueue();
    console.log(`[S6] closeQueue: ${closeResult.outcome}`);

    // ── Summary ───────────────────────────────────────────────────────────────
    console.log('');
    console.log('=== PIPELINE SUMMARY ===');
    console.log(`Test filename:      ${FILENAME}`);
    console.log(`job_id:             ${jobId || '(check detail.job_id in DB)'}`);
    console.log(`Queue outcome:      ${queueOutcome || '(unknown)'}`);
    console.log(`Independent SHA256: ${indepHash}`);
    console.log(`File size:          ${fileSize} bytes`);
    console.log(`BTI_USER_EMAIL:     ${TOKEN_USER}`);
    console.log(`X-Agent-Token:      SET (value not shown)`);
    console.log(`Created at:         ${createTime}`);
    console.log(`End time:           ${new Date().toISOString()}`);
}

run().catch(err => {
    console.error('[FATAL]', err.message);
    console.error(err.stack);
    process.exit(1);
});
