'use strict';
/**
 * TI-13 & TI-15: Network failure outcomes
 *
 * TI-13 — ECONNREFUSED: points processor at an unused localhost port so the
 *   real HTTP client gets ECONNREFUSED.  Asserts done.outcome === 'error'.
 *
 * TI-15 — HTTP 422: starts an in-process mock server that always returns 422.
 *   Asserts the mock server received the request and done.outcome === 'error'.
 *
 * Both confirm no backup upload occurred and no delivery_unknown record exists.
 *
 * Strategy:
 *   1. Inject mocks via require cache so watcher.js uses them on load.
 *      scan-queue mock: initQueue() captures the real scanProcessor closure.
 *      file-scanner mock: scanFile() returns a valid result so the pipeline
 *        reaches the HTTP POST step (not the scanner fallback path).
 *      feature-collector / uploader mocks: lightweight stubs.
 *   2. Set BTI_API_URL before loading watcher.js (captured at module scope).
 *   3. Call startWatcher([], []) to capture the processor without real watchers.
 *   4. Remove mock scan-queue from cache; use real scan-queue exports directly
 *      with a custom queueFile path in the test's own temp directory.
 *   5. Enqueue a real temp file; await closeQueue(); read JSONL and assert.
 *   6. _resetForTests() between scenarios, then repeat with new API URL.
 *
 * No live backend, no DB, no MinIO, no VirusTotal.
 *
 * Run from electron-agent/ directory:
 *   node tests/ti13-ti15-network-failure-test.js
 */

const assert = require('assert');
const path   = require('path');
const os     = require('os');
const fs     = require('fs');
const http   = require('http');
const net    = require('net');

// ── Temp directory ────────────────────────────────────────────────────────────
const TMP_DIR = path.join(os.tmpdir(), `bti-ti13ti15-${process.pid}`);
fs.mkdirSync(TMP_DIR, { recursive: true });

let passed = 0, failed = 0;
function ok(label)        { console.log(`  ✓ ${label}`); passed++; }
function fail(label, msg) { console.error(`  ✗ ${label}\n    ${msg}`); failed++; }

// ── Module paths ──────────────────────────────────────────────────────────────
const queueModPath    = require.resolve('../scan-queue');
const scannerModPath  = require.resolve('../file-scanner');
const fcModPath       = require.resolve('../feature-collector');
const uploaderModPath = require.resolve('../uploader');
const watcherModPath  = require.resolve('../watcher');

// ── Shared mock state ─────────────────────────────────────────────────────────
let capturedProcessor = null;
let uploadCalls       = [];

// ── Inject all mocks into require cache ───────────────────────────────────────
// Sets capturedProcessor = null; caller must call loadFreshWatcher() after.
function injectMocks() {
    capturedProcessor = null;

    // scan-queue mock — captures the real processor from startWatcher's initQueue call
    require.cache[queueModPath] = {
        id: queueModPath, filename: queueModPath, loaded: true,
        parent: null, children: [],
        exports: {
            initQueue:   (opts) => { capturedProcessor = opts.processor; },
            enqueueFile: ()     => ({ admitted: true, state: 'MEMORY_PENDING' }),
            closeQueue:  async () => ({ outcome: 'DRAINED' }),
            queueStats:  ()     => ({ totalTracked: 0, activeScanCount: 0 }),
        },
    };

    // file-scanner mock — returns a valid scan result so the pipeline reaches
    // the HTTP POST step (what we're testing), not the scanner fallback path.
    require.cache[scannerModPath] = {
        id: scannerModPath, filename: scannerModPath, loaded: true,
        parent: null, children: [],
        exports: {
            scanFile: async (filePath) => ({
                filename:         path.basename(filePath),
                extension:        path.extname(filePath).toLowerCase(),
                ext_risk_tier:    'LOW',
                final_risk_tier:  'LOW',
                final_risk_score: 0.1,
                is_malicious:     false,
                is_disguised:     false,
                vt_checked:       false,
                scan_error:       false,
                scanned_at:       new Date().toISOString(),
            }),
            getExtRisk: () => ({ tier: 'LOW', score: 0.1 }),
        },
    };

    // feature-collector mock — zero CERT features; avoids PowerShell invocations
    require.cache[fcModPath] = {
        id: fcModPath, filename: fcModPath, loaded: true,
        parent: null, children: [],
        exports: {
            collectFeatures: async () => ({
                login_count: 0, after_hours_logins: 0, logoff_count: 0,
                file_ops_count: 0, exe_file_count: 0, device_events: 0,
                session_ratio: 0, after_hrs_ratio: 0, http_count: 0,
                unique_urls: 0, emails_sent: 0, emails_after_hours: 0,
                avg_attachments: 0,
            }),
            getContextIndicators: () => ({}),
            USERNAME:   os.userInfo().username || 'TEST_USER',
            USER_EMAIL: 'test@ti13ti15.local',
        },
    };

    // uploader mock — tracks calls; must NOT be called on HTTP failure since
    // the backup step runs only after a 202 from the ingestion endpoint.
    require.cache[uploaderModPath] = {
        id: uploaderModPath, filename: uploaderModPath, loaded: true,
        parent: null, children: [],
        exports: {
            uploadBackupFile: async (filePath, userId, reason) => {
                uploadCalls.push({ filePath, userId, reason });
                return { bucket: 'bti-test', s3_key: `${userId}/${path.basename(filePath)}` };
            },
        },
    };
}

// ── Load watcher.js fresh with BTI_API_URL set ────────────────────────────────
// BTI_API_BASE is captured at module scope on first require(), so the env var
// must be set BEFORE loading.  Returns capturedProcessor (set by mock initQueue).
function loadFreshWatcher(apiUrl) {
    process.env.BTI_API_URL = apiUrl;
    delete require.cache[watcherModPath];
    const { startWatcher } = require('../watcher');
    startWatcher([], []); // empty dirs: no Chokidar watcher; initQueue IS called
    return capturedProcessor;
}

// ── Get the real scan-queue module by temporarily removing mock from cache ────
// Returns the exports object directly (held as a reference, not cached).
function getRealQueue() {
    delete require.cache[queueModPath];
    return require('../scan-queue');
}

// ── Start a local mock HTTP server on an ephemeral port ───────────────────────
function startMockServer(handler) {
    return new Promise((resolve, reject) => {
        const server = http.createServer(handler);
        server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }));
        server.on('error', reject);
    });
}

// ── Find a free ephemeral port, close the listener, return the port ───────────
// Nothing will listen on it afterwards, so the first connection attempt there
// will receive ECONNREFUSED (the kernel keeps no pending state after close).
function getFreePort() {
    return new Promise((resolve, reject) => {
        const s = net.createServer();
        s.listen(0, '127.0.0.1', () => {
            const p = s.address().port;
            s.close(() => resolve(p));
        });
        s.on('error', reject);
    });
}

// ── Banner ────────────────────────────────────────────────────────────────────
console.log('');
console.log('=== TI-13 & TI-15: Network Failure Tests ===');
console.log(`Start time: ${new Date().toISOString()}`);
console.log(`TMP_DIR:    ${TMP_DIR}`);
console.log('');

// ── Main ──────────────────────────────────────────────────────────────────────
async function run() {
    let realQueue  = null;
    let mockServer = null;

    try {

        // ══════════════════════════════════════════════════════════════════════
        // TI-13 — ECONNREFUSED
        // ══════════════════════════════════════════════════════════════════════
        console.log('--- TI-13: ECONNREFUSED ---');

        const PORT_A     = await getFreePort();
        const queueFileA = path.join(TMP_DIR, 'queue-ti13.jsonl');
        console.log(`  Unused port: ${PORT_A}`);

        // Phase 1: capture real scanProcessor with BTI_API_URL → unused port
        injectMocks();
        const processorA = loadFreshWatcher(`http://127.0.0.1:${PORT_A}/api/v1`);

        try {
            assert.ok(typeof processorA === 'function',
                `processorA must be a function; got ${typeof processorA}`);
            ok('P0-13: scanProcessor captured from startWatcher');
        } catch (e) { fail('P0-13: processor capture', e.message); return; }

        // Phase 2: initialize real scan-queue with custom queue file
        realQueue = getRealQueue();
        realQueue.initQueue({ processor: processorA, queueFile: queueFileA });

        // Create test file AFTER startWatcher (age filter: birthtimeMs > AGENT_START_TIME-1000)
        const testFileA = path.join(TMP_DIR, 'ti13_target.txt');
        fs.writeFileSync(testFileA, 'TI-13 ECONNREFUSED test file — no personal data.', 'utf8');

        uploadCalls = [];
        const admitA = realQueue.enqueueFile(testFileA, { origin: 'test' });

        try {
            assert.ok(admitA.admitted,
                `enqueueFile must admit file; got: ${JSON.stringify(admitA)}`);
            ok('T13-enqueue: file admitted to queue');
        } catch (e) { fail('T13-enqueue', e.message); }

        console.log('  Waiting for processor (ECONNREFUSED on unused port)...');
        await realQueue.closeQueue();
        console.log('  Queue drained.');

        // Phase 3: read JSONL and assert
        const recordsA = realQueue._parseAllRecords(queueFileA);
        const enqA = recordsA.find(r => r.type === 'enqueue' && r.filePath === testFileA);
        const doneA = enqA
            ? recordsA.find(r => r.type === 'done' && r.jobId === enqA.jobId)
            : null;

        try {
            assert.ok(doneA !== null && doneA !== undefined,
                `done record not found for TI-13 job in ${path.basename(queueFileA)}`);
            ok('T13-1: terminal done record exists in queue JSONL');
        } catch (e) { fail('T13-1: done record', e.message); }

        try {
            assert.strictEqual(doneA?.outcome, 'error',
                `outcome must be 'error'; got '${doneA?.outcome}'`);
            ok('T13-2: done.outcome === "error" (ECONNREFUSED → noConnection → throw)');
        } catch (e) { fail('T13-2: outcome "error"', e.message); }

        try {
            const duRec = recordsA.find(r =>
                r.type === 'done' &&
                r.jobId === enqA?.jobId &&
                r.outcome === 'delivery_unknown');
            assert.ok(!duRec,
                'delivery_unknown record must not exist for ECONNREFUSED');
            ok('T13-3: no delivery_unknown record (ECONNREFUSED is definitive)');
        } catch (e) { fail('T13-3: no delivery_unknown', e.message); }

        try {
            assert.strictEqual(uploadCalls.length, 0,
                `backup upload must not be called; called ${uploadCalls.length} time(s)`);
            ok('T13-4: no backup upload attempted (HTTP failed before 202)');
        } catch (e) { fail('T13-4: no backup upload', e.message); }

        // ══════════════════════════════════════════════════════════════════════
        // TI-15 — HTTP 422
        // ══════════════════════════════════════════════════════════════════════
        console.log('');
        console.log('--- TI-15: HTTP 422 ---');

        // Reset real queue between scenarios (must be done after all workers finished)
        realQueue._resetForTests();

        // Start mock server: always returns 422
        const serverRequests = [];
        const { server: srv, port: PORT_B } = await startMockServer((req, res) => {
            let body = '';
            req.on('data', chunk => { body += chunk; });
            req.on('end', () => {
                serverRequests.push({ method: req.method, url: req.url });
                res.writeHead(422, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ detail: 'mock 422 unprocessable entity' }));
            });
        });
        mockServer = srv;
        console.log(`  Mock server listening on port ${PORT_B} (always returns 422).`);

        const queueFileB = path.join(TMP_DIR, 'queue-ti15.jsonl');

        // Phase 1: capture real scanProcessor with BTI_API_URL → mock server port
        injectMocks();
        const processorB = loadFreshWatcher(`http://127.0.0.1:${PORT_B}/api/v1`);

        try {
            assert.ok(typeof processorB === 'function',
                `processorB must be a function; got ${typeof processorB}`);
            ok('P0-15: scanProcessor captured from startWatcher');
        } catch (e) { fail('P0-15: processor capture', e.message); return; }

        // Phase 2: re-initialize real scan-queue (injectMocks replaced cache with mock;
        //   realQueue is still the direct exports reference — use it directly)
        realQueue.initQueue({ processor: processorB, queueFile: queueFileB });

        const testFileB = path.join(TMP_DIR, 'ti15_target.txt');
        fs.writeFileSync(testFileB, 'TI-15 HTTP 422 test file — no personal data.', 'utf8');

        uploadCalls = [];
        const admitB = realQueue.enqueueFile(testFileB, { origin: 'test' });

        try {
            assert.ok(admitB.admitted,
                `enqueueFile must admit file; got: ${JSON.stringify(admitB)}`);
            ok('T15-enqueue: file admitted to queue');
        } catch (e) { fail('T15-enqueue', e.message); }

        console.log('  Waiting for processor (mock 422 server)...');
        await realQueue.closeQueue();
        console.log('  Queue drained.');

        // Phase 3: read JSONL and assert
        const recordsB = realQueue._parseAllRecords(queueFileB);
        const enqB = recordsB.find(r => r.type === 'enqueue' && r.filePath === testFileB);
        const doneB = enqB
            ? recordsB.find(r => r.type === 'done' && r.jobId === enqB.jobId)
            : null;

        try {
            const ingestionHit = serverRequests.some(r =>
                r.url.includes('/ingestion/events'));
            assert.ok(serverRequests.length >= 1 && ingestionHit,
                `mock server must receive POST /ingestion/events; ` +
                `received: ${JSON.stringify(serverRequests)}`);
            ok('T15-1: mock server received POST /ingestion/events');
        } catch (e) { fail('T15-1: server received request', e.message); }

        try {
            assert.ok(doneB !== null && doneB !== undefined,
                `done record not found for TI-15 job in ${path.basename(queueFileB)}`);
            ok('T15-2: terminal done record exists in queue JSONL');
        } catch (e) { fail('T15-2: done record', e.message); }

        try {
            assert.strictEqual(doneB?.outcome, 'error',
                `outcome must be 'error'; got '${doneB?.outcome}'`);
            ok('T15-3: done.outcome === "error" (HTTP 422 → preCommitRejection → throw)');
        } catch (e) { fail('T15-3: outcome "error"', e.message); }

        try {
            const duRec = recordsB.find(r =>
                r.type === 'done' &&
                r.jobId === enqB?.jobId &&
                r.outcome === 'delivery_unknown');
            assert.ok(!duRec,
                'delivery_unknown record must not exist for HTTP 422');
            ok('T15-4: no delivery_unknown record (HTTP 422 is preCommitRejection)');
        } catch (e) { fail('T15-4: no delivery_unknown', e.message); }

        try {
            assert.strictEqual(uploadCalls.length, 0,
                `backup upload must not be called; called ${uploadCalls.length} time(s)`);
            ok('T15-5: no backup upload attempted (processor threw before backup step)');
        } catch (e) { fail('T15-5: no backup upload', e.message); }

    } finally {
        // ── Cleanup ───────────────────────────────────────────────────────────
        if (mockServer) {
            await new Promise(resolve => mockServer.close(resolve));
        }
        delete process.env.BTI_API_URL;
        try { fs.rmSync(TMP_DIR, { recursive: true, force: true }); } catch (_) {}
    }
}

run()
    .then(() => {
        console.log('');
        console.log('=== Results ===');
        console.log(`  Passed: ${passed}`);
        console.log(`  Failed: ${failed}`);
        console.log('');
        if (failed > 0) process.exit(1);
    })
    .catch(err => {
        console.error('[FATAL]', err.message);
        console.error(err.stack);
        delete process.env.BTI_API_URL;
        try { fs.rmSync(TMP_DIR, { recursive: true, force: true }); } catch (_) {}
        process.exit(1);
    });
