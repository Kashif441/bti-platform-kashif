'use strict';
/**
 * TI-10: Watcher processor scanner failure fallback
 *
 * Verifies that when scanFile() throws or returns null, the actual
 * scanProcessor function (defined as a closure inside startWatcher in
 * watcher.js) falls back to an extension-based scan_result with
 * scan_error:true, and the pipeline continues through to completion
 * without throwing.
 *
 * Strategy: inject mocks via require cache before loading watcher.js.
 *   - scan-queue mock: initQueue() captures the real processor reference
 *     instead of launching workers.  enqueueFile() is a no-op tracker.
 *   - file-scanner mock: scanFile() is controlled per test case
 *     (throw / return null).  getExtRisk() returns a stable LOW tier.
 *   - feature-collector mock: returns zero-value CERT features instantly,
 *     keeping tests fast and deterministic.
 *   - axios: axios.post is replaced for the duration of the test to
 *     capture the POST payload and return a synthetic 202 response.
 *   - uploader mock: uploadBackupFile() is a no-op returning success.
 *
 * No live backend, no DB writes, no MinIO, no VirusTotal.
 *
 * Run from electron-agent/ directory:
 *   node tests/ti10-scanner-fallback-test.js
 */

const assert = require('assert');
const path   = require('path');
const os     = require('os');
const fs     = require('fs');

// ── Temp directory ────────────────────────────────────────────────────────────
const TMP_DIR = path.join(os.tmpdir(), `bti-ti10-${process.pid}`);
fs.mkdirSync(TMP_DIR, { recursive: true });

let passed = 0, failed = 0;
function ok(label)        { console.log(`  ✓ ${label}`); passed++; }
function fail(label, msg) { console.error(`  ✗ ${label}\n    ${msg}`); failed++; }

// ── Captured test-state ───────────────────────────────────────────────────────
let capturedProcessor = null;
const capturedPosts   = [];

// ── scanFile behaviour toggle (controlled per test case) ──────────────────────
// 'return_null' | 'throw'
let scanFileBehaviour = 'return_null';

// ── Resolve absolute module paths ─────────────────────────────────────────────
const queueModPath    = require.resolve('../scan-queue');
const scannerModPath  = require.resolve('../file-scanner');
const fcModPath       = require.resolve('../feature-collector');
const uploaderModPath = require.resolve('../uploader');
const watcherModPath  = require.resolve('../watcher');

// ── Mock: scan-queue ──────────────────────────────────────────────────────────
// initQueue captures the real scanProcessor; no workers are started.
require.cache[queueModPath] = {
    id: queueModPath, filename: queueModPath, loaded: true,
    parent: null, children: [],
    exports: {
        initQueue:   (opts) => { capturedProcessor = opts.processor; },
        enqueueFile: (fp)   => ({ admitted: true, state: 'MEMORY_PENDING' }),
        closeQueue:  async () => ({ outcome: 'DRAINED' }),
        queueStats:  () => ({ totalTracked: 0, activeScanCount: 0 }),
    },
};

// ── Mock: file-scanner ────────────────────────────────────────────────────────
// scanFile behaviour is switched between test cases via scanFileBehaviour.
require.cache[scannerModPath] = {
    id: scannerModPath, filename: scannerModPath, loaded: true,
    parent: null, children: [],
    exports: {
        scanFile: async (filePath) => {
            if (scanFileBehaviour === 'throw') {
                throw new Error('mock scanner error — simulated failure');
            }
            return null; // 'return_null'
        },
        getExtRisk: (ext) => ({ tier: 'LOW', score: 0.1 }),
    },
};

// ── Mock: feature-collector ───────────────────────────────────────────────────
// Returns zero-value CERT features synchronously; avoids PowerShell invocations.
const ZERO_CERT = {
    login_count: 0, after_hours_logins: 0, logoff_count: 0, file_ops_count: 0,
    exe_file_count: 0, device_events: 0, session_ratio: 0, after_hrs_ratio: 0,
    http_count: 0, unique_urls: 0, emails_sent: 0, emails_after_hours: 0,
    avg_attachments: 0,
};
require.cache[fcModPath] = {
    id: fcModPath, filename: fcModPath, loaded: true,
    parent: null, children: [],
    exports: {
        collectFeatures:    async () => ({ ...ZERO_CERT }),
        getContextIndicators: ()   => ({}),
        USERNAME:  os.userInfo().username || 'TEST_USER',
        USER_EMAIL: 'test@ti10.local',
    },
};

// ── Mock: uploader ────────────────────────────────────────────────────────────
require.cache[uploaderModPath] = {
    id: uploaderModPath, filename: uploaderModPath, loaded: true,
    parent: null, children: [],
    exports: {
        uploadBackupFile: async (filePath, userId, reason) => ({
            bucket: 'bti-test', s3_key: `${userId}/${path.basename(filePath)}`,
        }),
    },
};

// ── Mock: axios.post ──────────────────────────────────────────────────────────
// Intercept at the shared module object level (not in require cache) so the
// reference captured by watcher.js's `const axios = require('axios')` sees it.
const axios          = require('axios');
const originalPost   = axios.post;
axios.post = async (url, data, opts) => {
    capturedPosts.push({ url, data });
    return { status: 202, data: { event_id: 'mock-ti10-event' } };
};

// ── Load watcher.js fresh with all mocks in place ────────────────────────────
delete require.cache[watcherModPath];
const { startWatcher } = require('../watcher');

// ── Banner ────────────────────────────────────────────────────────────────────
console.log('');
console.log('=== TI-10: Scanner Failure Fallback ===');
console.log(`Start time: ${new Date().toISOString()}`);
console.log(`TMP_DIR:    ${TMP_DIR}`);
console.log('');

// ── Main ──────────────────────────────────────────────────────────────────────
async function run() {

    // ── P0: Capture scanProcessor via startWatcher([], []) ───────────────────
    // Passing empty dirs means: no Chokidar watcher is created, but
    // initQueue({ processor: scanProcessor }) IS called, letting the mock
    // capture the real processor closure.
    console.log('--- [P0] Capturing real scanProcessor from startWatcher ---');
    startWatcher([], []);

    try {
        assert.ok(capturedProcessor !== null,
            'scanProcessor should be captured by initQueue mock');
        assert.strictEqual(typeof capturedProcessor, 'function',
            'capturedProcessor must be a function');
        ok('P0: scanProcessor captured from startWatcher via initQueue mock');
    } catch (e) { fail('P0: processor capture', e.message); return; }

    // ── Create a real temp file for stat() calls ──────────────────────────────
    // Must be created AFTER startWatcher so its timestamp > AGENT_START_TIME - 1000.
    const TEST_FILE    = path.join(TMP_DIR, 'ti10_scan_target.txt');
    const TEST_CONTENT = 'TI-10 scanner fallback verification file. No personal data.';
    fs.writeFileSync(TEST_FILE, TEST_CONTENT, 'utf8');
    const TEST_BASENAME = path.basename(TEST_FILE);

    const fakeJob = { jobId: 'ti10-job-001', filePath: TEST_FILE };

    // ══════════════════════════════════════════════════════════════════════════
    // Case A: scanFile() throws
    // ══════════════════════════════════════════════════════════════════════════
    console.log('');
    console.log('--- [Case A] scanFile() throws an error ---');
    scanFileBehaviour = 'throw';
    capturedPosts.length = 0;

    let resultA;
    try {
        resultA = await capturedProcessor(fakeJob);
    } catch (err) {
        fail('A0: processor must not throw when scanFile throws', err.message);
        // Cannot continue Case A assertions if processor itself threw
        resultA = null;
    }

    if (resultA !== null) {
        try {
            assert.strictEqual(resultA, 'completed',
                `processor result must be 'completed', got: '${resultA}'`);
            ok('A1: scanFile() throws → processor returns \'completed\' (pipeline continues)');
        } catch (e) { fail('A1: result \'completed\'', e.message); }

        try {
            assert.strictEqual(capturedPosts.length, 1,
                `exactly 1 POST expected, got: ${capturedPosts.length}`);
            const payload = capturedPosts[0].data;
            assert.ok(payload.scan_result, 'POST payload must include scan_result');
            assert.strictEqual(payload.scan_result.scan_error, true,
                `scan_result.scan_error must be true; got: ${payload.scan_result.scan_error}`);
            ok('A2: POST payload contains scan_result.scan_error === true (fallback triggered)');
        } catch (e) { fail('A2: scan_error in payload', e.message); }

        try {
            const payload = capturedPosts[0]?.data;
            assert.ok(payload?.scan_result?.filename === TEST_BASENAME,
                `scan_result.filename must be '${TEST_BASENAME}'; got: '${payload?.scan_result?.filename}'`);
            ok(`A3: scan_result.filename = '${TEST_BASENAME}' (correct fallback filename)`);
        } catch (e) { fail('A3: scan_result.filename', e.message); }

        try {
            const payload = capturedPosts[0]?.data;
            assert.ok(payload?.scan_result?.vt_checked === false,
                'scan_result.vt_checked must be false in fallback result');
            ok('A4: scan_result.vt_checked === false (VT not attempted in fallback)');
        } catch (e) { fail('A4: vt_checked false', e.message); }

        try {
            // Verify the POST was sent to the ingestion endpoint
            const url = capturedPosts[0]?.url || '';
            assert.ok(url.includes('/ingestion/events'),
                `POST must target /ingestion/events; got: '${url}'`);
            ok('A5: POST targeted /ingestion/events endpoint (no live backend request)');
        } catch (e) { fail('A5: POST target URL', e.message); }
    }

    // ══════════════════════════════════════════════════════════════════════════
    // Case B: scanFile() returns null
    // ══════════════════════════════════════════════════════════════════════════
    console.log('');
    console.log('--- [Case B] scanFile() returns null ---');
    scanFileBehaviour = 'return_null';
    capturedPosts.length = 0;

    let resultB;
    try {
        resultB = await capturedProcessor(fakeJob);
    } catch (err) {
        fail('B0: processor must not throw when scanFile returns null', err.message);
        resultB = null;
    }

    if (resultB !== null) {
        try {
            assert.strictEqual(resultB, 'completed',
                `processor result must be 'completed', got: '${resultB}'`);
            ok('B1: scanFile() returns null → processor returns \'completed\' (pipeline continues)');
        } catch (e) { fail('B1: result \'completed\'', e.message); }

        try {
            assert.strictEqual(capturedPosts.length, 1,
                `exactly 1 POST expected, got: ${capturedPosts.length}`);
            const payload = capturedPosts[0].data;
            assert.ok(payload.scan_result, 'POST payload must include scan_result');
            assert.strictEqual(payload.scan_result.scan_error, true,
                `scan_result.scan_error must be true; got: ${payload.scan_result.scan_error}`);
            ok('B2: POST payload contains scan_result.scan_error === true (fallback triggered)');
        } catch (e) { fail('B2: scan_error in payload', e.message); }

        try {
            const payload = capturedPosts[0]?.data;
            assert.strictEqual(payload?.scan_result?.filename, TEST_BASENAME,
                `scan_result.filename must be '${TEST_BASENAME}'; got: '${payload?.scan_result?.filename}'`);
            ok(`B3: scan_result.filename = '${TEST_BASENAME}' (correct fallback filename)`);
        } catch (e) { fail('B3: scan_result.filename', e.message); }

        try {
            const payload = capturedPosts[0]?.data;
            assert.strictEqual(payload?.scan_result?.vt_checked, false,
                'scan_result.vt_checked must be false in fallback result');
            ok('B4: scan_result.vt_checked === false (VT not attempted in fallback)');
        } catch (e) { fail('B4: vt_checked false', e.message); }

        try {
            const payload = capturedPosts[0]?.data;
            // Pipeline uses USER_EMAIL from the mock feature-collector
            assert.strictEqual(payload?.user_id, 'test@ti10.local',
                `user_id should be 'test@ti10.local' from mock; got: '${payload?.user_id}'`);
            ok('B5: user_id = \'test@ti10.local\' (from mock feature-collector USER_EMAIL)');
        } catch (e) { fail('B5: user_id', e.message); }
    }

    // ── Safety confirmation ───────────────────────────────────────────────────
    console.log('');
    console.log('--- [Safety] Confirm no live calls reached real endpoints ---');
    try {
        // All POSTs were captured by our mock — none reached a live server.
        // The mock intercepted at the axios module-object level.
        const realCallCount = capturedPosts.filter(c =>
            !c.url.includes('127.0.0.1') &&
            !c.url.includes('localhost')
        ).length;
        // Any URL is fine here since we intercepted axios.post entirely.
        // Confirm axios.post was replaced (not the original).
        assert.notStrictEqual(axios.post, originalPost,
            'axios.post must still be the mock (not restored yet)');
        ok('Safety: axios.post is the mock — no live HTTP requests escaped');
    } catch (e) { fail('Safety: mock integrity', e.message); }
}

run()
    .then(() => {
        // ── Restore axios.post ────────────────────────────────────────────────
        axios.post = originalPost;

        // ── Cleanup ───────────────────────────────────────────────────────────
        try { fs.rmSync(TMP_DIR, { recursive: true, force: true }); } catch (_) {}

        console.log('');
        console.log('=== Results ===');
        console.log(`  Passed:  ${passed}`);
        console.log(`  Failed:  ${failed}`);
        console.log('');
        if (failed > 0) process.exit(1);
    })
    .catch(err => {
        axios.post = originalPost;
        console.error('[FATAL]', err.message);
        console.error(err.stack);
        try { fs.rmSync(TMP_DIR, { recursive: true, force: true }); } catch (_) {}
        process.exit(1);
    });
