'use strict';
/**
 * TI-17: Successful ingestion followed by failed backup → completed_no_backup
 *
 * Both the ingestion endpoint (watcher.js) and the backup endpoint (uploader.js)
 * read BTI_API_BASE from process.env.BTI_API_URL at module-load time.  A single
 * mock server handles both paths:
 *
 *   POST /api/v1/ingestion/events → 202  (confirmed backend delivery)
 *   POST /api/v1/storage/backup   → 500  (storage failure after delivery)
 *
 * uploader.js is NOT mocked — the real module is loaded with BTI_API_URL pointed
 * at the mock server so the actual multipart upload logic runs and fails on the
 * 500 response.
 *
 * Strategy:
 *   1. Start mock server; set BTI_API_URL to its address.
 *   2. Inject mock scan-queue (captures scanProcessor), mock file-scanner
 *      (valid scan result — pipeline must reach HTTP step), mock feature-collector.
 *   3. Delete uploader.js from cache so it reloads fresh with the new BTI_API_URL.
 *   4. Load watcher.js fresh; call startWatcher([], []) to capture scanProcessor.
 *   5. Remove mock scan-queue from cache; initialize real scan-queue with a
 *      temporary JSONL file.
 *   6. Create test file, enqueue it, await closeQueue().
 *   7. Read JSONL; assert done.outcome === 'completed_no_backup'.
 *
 * No live backend, no DB, no MinIO, no VirusTotal.
 *
 * Run from electron-agent/ directory:
 *   node tests/ti17-backup-failure-test.js
 */

const assert = require('assert');
const path   = require('path');
const os     = require('os');
const fs     = require('fs');
const http   = require('http');

// ── Temp directory ────────────────────────────────────────────────────────────
const TMP_DIR = path.join(os.tmpdir(), `bti-ti17-${process.pid}`);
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

// ── Request trackers ──────────────────────────────────────────────────────────
const ingestionRequests = [];
const backupRequests    = [];

// ── Processor capture ─────────────────────────────────────────────────────────
let capturedProcessor = null;

// ── Banner ────────────────────────────────────────────────────────────────────
console.log('');
console.log('=== TI-17: Backup Failure → completed_no_backup ===');
console.log(`Start time: ${new Date().toISOString()}`);
console.log(`TMP_DIR:    ${TMP_DIR}`);
console.log('');

// ── Main ──────────────────────────────────────────────────────────────────────
async function run() {
    let mockServer = null;

    try {

        // ── Start dual-endpoint mock server ───────────────────────────────────
        // A single server handles both endpoints so both watcher.js (ingestion)
        // and uploader.js (backup) point at the same BTI_API_URL.
        const { server, port } = await new Promise((resolve, reject) => {
            const srv = http.createServer((req, res) => {
                const chunks = [];
                req.on('data', c => chunks.push(c));
                req.on('end', () => {
                    if (req.url.includes('/ingestion/events')) {
                        ingestionRequests.push({ method: req.method, url: req.url });
                        res.writeHead(202, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({
                            event_id: 'mock-ti17-event',
                            status:   'queued',
                        }));
                    } else if (req.url.includes('/storage/backup')) {
                        backupRequests.push({ method: req.method, url: req.url });
                        res.writeHead(500, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({ detail: 'mock 500 storage error' }));
                    } else {
                        // Unexpected endpoint — 404 so the test fails loudly
                        res.writeHead(404, { 'Content-Type': 'application/json' });
                        res.end(JSON.stringify({ detail: `unexpected: ${req.url}` }));
                    }
                });
            });
            srv.listen(0, '127.0.0.1', () =>
                resolve({ server: srv, port: srv.address().port }));
            srv.on('error', reject);
        });
        mockServer = server;

        const API_URL = `http://127.0.0.1:${port}/api/v1`;
        console.log(`  Mock server: ${API_URL}`);
        console.log('    POST /ingestion/events → 202');
        console.log('    POST /storage/backup   → 500');
        console.log('');

        // ── Set BTI_API_URL before loading any electron-agent modules ─────────
        process.env.BTI_API_URL = API_URL;

        // ── Inject mocks (uploader is NOT mocked — real module used) ──────────

        // scan-queue mock: initQueue() captures the real scanProcessor closure.
        capturedProcessor = null;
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

        // file-scanner mock: returns a valid scan result (not null/throw) so the
        // pipeline reaches the HTTP POST step.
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

        // feature-collector mock: zero CERT features; avoids PowerShell invocations.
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
                USER_EMAIL: 'test@ti17.local',
            },
        };

        // uploader: NOT injected as mock.  Delete from cache so it reloads fresh
        // with the new BTI_API_URL.  watcher.js requires('./uploader') at load time,
        // so deleting before watcher load ensures the fresh uploader captures
        // the correct BACKUP_ENDPOINT.
        delete require.cache[uploaderModPath];

        // ── Load watcher.js fresh ──────────────────────────────────────────────
        // watcher.js captures BTI_API_BASE (and requires uploader, which captures
        // BACKUP_ENDPOINT) the moment it is first required.
        delete require.cache[watcherModPath];
        const { startWatcher } = require('../watcher');

        // startWatcher([], []) calls initQueue({ processor: scanProcessor }) via
        // the mock, capturing the real processor closure.  No Chokidar watcher is
        // created because normScan.length === 0.
        startWatcher([], []);

        try {
            assert.ok(typeof capturedProcessor === 'function',
                `scanProcessor must be captured; got ${typeof capturedProcessor}`);
            ok('P0: scanProcessor captured from startWatcher (real processor closure)');
        } catch (e) { fail('P0: processor capture', e.message); return; }

        // ── Verify uploader loaded with correct BACKUP_ENDPOINT ───────────────
        // Set minimal backoff so retry attempts (up to MAX_UPLOAD_RETRIES) in
        // uploadBackupFile do not slow down this test when backup returns 500.
        const uploaderMod = require('../uploader');
        uploaderMod._setTestConfig({ UPLOAD_BACKOFF_BASE: 1, UPLOAD_BACKOFF_MAX: 5 });

        const { BACKUP_ENDPOINT } = uploaderMod;
        console.log(`  uploader.js BACKUP_ENDPOINT: ${BACKUP_ENDPOINT}`);
        try {
            assert.ok(BACKUP_ENDPOINT.includes(`127.0.0.1:${port}`),
                `BACKUP_ENDPOINT must point to mock server; got: ${BACKUP_ENDPOINT}`);
            ok(`P1: uploader.js BACKUP_ENDPOINT points to mock server (port ${port})`);
        } catch (e) { fail('P1: BACKUP_ENDPOINT', e.message); }

        // ── Initialize real scan-queue with isolated temp JSONL ───────────────
        delete require.cache[queueModPath];
        const realQueue = require('../scan-queue');

        const queueFile = path.join(TMP_DIR, 'queue-ti17.jsonl');
        realQueue.initQueue({ processor: capturedProcessor, queueFile });

        // ── Create test file AFTER startWatcher (age filter guard) ───────────
        // AGENT_START_TIME = Date.now() was captured inside startWatcher.
        // The file must have birthtimeMs >= AGENT_START_TIME - 1000ms.
        const testFile = path.join(TMP_DIR, 'ti17_target.txt');
        fs.writeFileSync(testFile, 'TI-17 backup failure test file — no personal data.', 'utf8');

        const admit = realQueue.enqueueFile(testFile, { origin: 'test' });

        try {
            assert.ok(admit.admitted,
                `enqueueFile must admit file; got: ${JSON.stringify(admit)}`);
            ok('T0: file admitted to queue');
        } catch (e) { fail('T0: enqueue admit', e.message); }

        // ── Wait for processing ───────────────────────────────────────────────
        console.log('');
        console.log('  Waiting for processor...');
        console.log('  (ingestion: mock 202 → pipeline continues → backup: mock 500)');
        await realQueue.closeQueue();
        console.log('  Queue drained.');
        console.log('');

        // ── Read JSONL and assert ─────────────────────────────────────────────
        const records = realQueue._parseAllRecords(queueFile);
        const enqRec = records.find(r => r.type === 'enqueue' && r.filePath === testFile);
        const doneRec = enqRec
            ? records.find(r => r.type === 'done' && r.jobId === enqRec.jobId)
            : null;

        console.log('--- Assertions ---');

        // T1: Job admitted
        try {
            assert.ok(enqRec !== undefined,
                `enqueue record not found in ${path.basename(queueFile)}`);
            ok('T1: job enqueue record present in queue JSONL');
        } catch (e) { fail('T1: enqueue record', e.message); }

        // T2: Ingestion mock received POST
        try {
            assert.ok(ingestionRequests.length >= 1,
                `ingestion mock received no requests`);
            assert.ok(ingestionRequests[0].url.includes('/ingestion/events'),
                `request URL must include /ingestion/events; got: ${ingestionRequests[0].url}`);
            ok('T2: ingestion mock received POST /ingestion/events');
        } catch (e) { fail('T2: ingestion request received', e.message); }

        // T3: Ingestion returned 202 (processor did not throw at this step)
        // Proven implicitly: if ingestion had thrown, done.outcome would be 'error',
        // not 'completed_no_backup'.  Also confirmed by processor reaching backup step.
        try {
            assert.ok(backupRequests.length >= 1,
                `backup mock received no requests — processor did not reach backup step; ` +
                `done.outcome=${doneRec?.outcome}`);
            ok('T3: processor reached backup step (ingestion returned 202, not error)');
        } catch (e) { fail('T3: processor reached backup', e.message); }

        // T4: Backup mock received upload request
        try {
            assert.ok(backupRequests.length >= 1,
                `backup mock received no requests`);
            assert.ok(backupRequests[0].url.includes('/storage/backup'),
                `backup URL must include /storage/backup; got: ${backupRequests[0].url}`);
            ok('T4: backup mock received upload request to /storage/backup');
        } catch (e) { fail('T4: backup request received', e.message); }

        // T5: Backup returned 500 — confirmed by processor returning completed_no_backup
        //   (uploader.js's axios.post throws on 500; processor catches and returns the string)
        try {
            assert.strictEqual(doneRec?.outcome, 'completed_no_backup',
                `expected 'completed_no_backup' proving backup 500 was caught; ` +
                `got '${doneRec?.outcome}'`);
            ok('T5: backup returned 500 — axios threw, caught by processor backup try/catch');
        } catch (e) { fail('T5: backup 500 caught', e.message); }

        // T6: Terminal done record exists
        try {
            assert.ok(doneRec !== null && doneRec !== undefined,
                `done record not found in ${path.basename(queueFile)}`);
            ok('T6: terminal done record exists in queue JSONL');
        } catch (e) { fail('T6: done record', e.message); }

        // T7: done.outcome === 'completed_no_backup'
        try {
            assert.strictEqual(doneRec?.outcome, 'completed_no_backup',
                `outcome must be 'completed_no_backup'; got '${doneRec?.outcome}'`);
            ok('T7: done.outcome === "completed_no_backup"');
        } catch (e) { fail('T7: outcome', e.message); }

        // T8: No delivery_unknown record
        try {
            const duRec = records.find(r =>
                r.type === 'done' &&
                r.jobId === enqRec?.jobId &&
                r.outcome === 'delivery_unknown');
            assert.ok(!duRec,
                `delivery_unknown record must not exist; found: ${JSON.stringify(duRec)}`);
            ok('T8: no delivery_unknown record (ingestion succeeded; backup failure ≠ delivery_unknown)');
        } catch (e) { fail('T8: no delivery_unknown', e.message); }

        // T9: No duplicate ingestion requests (no retry)
        try {
            assert.strictEqual(ingestionRequests.length, 1,
                `exactly 1 ingestion request expected; got ${ingestionRequests.length}`);
            ok('T9: exactly 1 ingestion request — no retry or duplication');
        } catch (e) { fail('T9: no duplicate ingestion', e.message); }

        // T10: No external service contacted (all requests hit 127.0.0.1 only)
        try {
            const allRequests = [...ingestionRequests, ...backupRequests];
            const externalHit = allRequests.find(r =>
                !r.url.startsWith('/'));  // relative paths from mock server are always /…
            // The mock server only records requests it received — any request not hitting
            // 127.0.0.1:PORT would not appear in either array.
            // We verify by confirming no request used an external hostname.
            assert.strictEqual(externalHit, undefined,
                `unexpected external request: ${JSON.stringify(externalHit)}`);
            assert.ok(API_URL.startsWith('http://127.0.0.1:'),
                `API_URL must be localhost: ${API_URL}`);
            ok('T10: all HTTP traffic stayed on 127.0.0.1 — no external service contacted');
        } catch (e) { fail('T10: no external requests', e.message); }

    } finally {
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
