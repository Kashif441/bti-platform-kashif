'use strict';
/**
 * TI-03: Chokidar ignored patterns
 *
 * Verifies that files matching the production IGNORE_PATTERNS from watcher.js
 * are never passed to enqueueFile(), while a normal file IS enqueued.
 *
 * Strategy: inject a mock scan-queue module via require cache before loading
 * watcher.js.  The mock tracks every enqueueFile() call.  We then start the
 * real Chokidar watcher against a temporary directory, write one normal file
 * and four ignored-pattern files, wait for Chokidar's awaitWriteFinish
 * stabilisation, and assert the expected call set.
 *
 * No backend, no DB, no MinIO, no VirusTotal, no network calls.
 *
 * Run from electron-agent/ directory:
 *   node tests/ti03-chokidar-ignore-test.js
 */

const assert = require('assert');
const path   = require('path');
const os     = require('os');
const fs     = require('fs');

// ── Temp directory ────────────────────────────────────────────────────────────
const TMP_DIR = path.join(os.tmpdir(), `bti-ti03-${process.pid}`);
fs.mkdirSync(TMP_DIR, { recursive: true });

let passed = 0, failed = 0;
function ok(label)        { console.log(`  ✓ ${label}`); passed++; }
function fail(label, msg) { console.error(`  ✗ ${label}\n    ${msg}`); failed++; }

// ── Resolve absolute module paths (must match what watcher.js resolves) ───────
// All resolutions are from the electron-agent/ directory (parent of tests/).
const queueModPath   = require.resolve('../scan-queue');
const watcherModPath = require.resolve('../watcher');

// ── Mock scan-queue ───────────────────────────────────────────────────────────
// Replace the real scan-queue in the require cache before watcher.js loads it.
// The mock records every file path passed to enqueueFile() and returns a
// successful admission result so watcher.js does not log a rejection warning.
const enqueuedBasenames = [];

require.cache[queueModPath] = {
    id: queueModPath, filename: queueModPath, loaded: true,
    parent: null, children: [],
    exports: {
        initQueue:   () => {},
        enqueueFile: (filePath) => {
            enqueuedBasenames.push(path.basename(filePath));
            return { admitted: true, state: 'MEMORY_PENDING' };
        },
        closeQueue:  async () => ({ outcome: 'DRAINED' }),
        queueStats:  () => ({
            totalTracked: 0, activeScanCount: 0, memoryPending: 0,
            diskJobCount: 0, persistErrors: 0, persistFailPaths: 0, closed: false,
        }),
    },
};

// ── Load watcher.js fresh (picks up the mock scan-queue) ─────────────────────
delete require.cache[watcherModPath];
const { startWatcher } = require('../watcher');

// ── Banner ────────────────────────────────────────────────────────────────────
console.log('');
console.log('=== TI-03: Chokidar Ignored Patterns ===');
console.log(`Start time: ${new Date().toISOString()}`);
console.log(`TMP_DIR:    ${TMP_DIR}`);
console.log('');

// ── P0: Static source check - confirm production patterns include our targets ─
console.log('--- [P0] Static source: confirm IGNORE_PATTERNS in watcher.js ---');
try {
    const watcherSrc = fs.readFileSync(path.join(__dirname, '../watcher.js'), 'utf8');
    const match      = watcherSrc.match(/const IGNORE_PATTERNS\s*=\s*\[([\s\S]*?)\];/);
    assert.ok(match, 'IGNORE_PATTERNS array not found in watcher.js');
    const src = match[1];
    // Each assertion checks for a recognisable fragment of the regex literal.
    assert.ok(/\\\.tmp/i.test(src),       '.tmp pattern must exist in IGNORE_PATTERNS');
    assert.ok(/\\\.part/i.test(src),      '.part pattern must exist in IGNORE_PATTERNS');
    // Dotfile pattern: /(^|[\/\\])\../ - matches a leading dot after a path sep
    assert.ok(/\\\.\\./.test(src) || /\[\^\\\/\]|\\\/\\\\/.test(src) || /\\\.\./i.test(src),
        'dotfile pattern must exist in IGNORE_PATTERNS');
    assert.ok(/desktop\\.ini/i.test(src), 'desktop.ini pattern must exist in IGNORE_PATTERNS');
    ok('P0: .tmp, .part, dotfile, desktop.ini patterns confirmed in production IGNORE_PATTERNS');
} catch (e) { fail('P0: IGNORE_PATTERNS source check', e.message); }

// ── Main test ─────────────────────────────────────────────────────────────────
async function run() {

    // ── T1: Start real Chokidar watcher ──────────────────────────────────────
    console.log('');
    console.log('--- [T1] Starting Chokidar watcher ---');
    const { scanWatcher } = startWatcher([TMP_DIR], []);

    if (!scanWatcher) {
        fail('T1', `scanWatcher is null - TMP_DIR may not exist: ${TMP_DIR}`);
        return;
    }
    await new Promise(resolve => scanWatcher.once('ready', resolve));
    ok('T1: Chokidar watcher started and armed against real directory');

    // ── T2–T6: Write test files and wait for stabilisation ───────────────────
    console.log('');
    console.log('--- [T2-T6] Writing test files ---');

    // Positive control - must be enqueued
    fs.writeFileSync(path.join(TMP_DIR, 'normal_file.txt'),  'positive control content');
    // Ignored patterns - must NOT be enqueued
    fs.writeFileSync(path.join(TMP_DIR, 'report.tmp'),       'tmp content');
    fs.writeFileSync(path.join(TMP_DIR, 'download.part'),    'part content');
    fs.writeFileSync(path.join(TMP_DIR, '.hidden_bti_file'), 'dotfile content');
    fs.writeFileSync(path.join(TMP_DIR, 'desktop.ini'),      '[.ShellClassInfo]');

    console.log(`  Written: normal_file.txt, report.tmp, download.part, .hidden_bti_file, desktop.ini`);

    // awaitWriteFinish stabilityThreshold=1500ms, pollInterval=200ms.
    // Normal file fires ~1700ms after writing.  Ignored files never fire.
    // Wait 4500ms to allow full stabilisation plus timing variance on slow CI.
    console.log('  Waiting 4500 ms for Chokidar stabilisation...');
    await new Promise(r => setTimeout(r, 4500));

    console.log(`  enqueueFile called for: [${enqueuedBasenames.join(', ') || '(none)'}]`);
    console.log('');
    console.log('--- Assertions ---');

    try {
        assert.ok(enqueuedBasenames.includes('normal_file.txt'),
            `normal_file.txt should be enqueued (positive control); got: [${enqueuedBasenames.join(', ')}]`);
        ok('T2: normal_file.txt enqueued (positive control)');
    } catch (e) { fail('T2: positive control', e.message); }

    try {
        assert.ok(!enqueuedBasenames.includes('report.tmp'),
            `.tmp file should NOT be enqueued; got: [${enqueuedBasenames.join(', ')}]`);
        ok('T3: .tmp file not enqueued');
    } catch (e) { fail('T3: .tmp file', e.message); }

    try {
        assert.ok(!enqueuedBasenames.includes('download.part'),
            `.part file should NOT be enqueued; got: [${enqueuedBasenames.join(', ')}]`);
        ok('T4: .part file not enqueued');
    } catch (e) { fail('T4: .part file', e.message); }

    try {
        assert.ok(!enqueuedBasenames.includes('.hidden_bti_file'),
            `dotfile should NOT be enqueued; got: [${enqueuedBasenames.join(', ')}]`);
        ok('T5: dotfile not enqueued');
    } catch (e) { fail('T5: dotfile', e.message); }

    try {
        assert.ok(!enqueuedBasenames.includes('desktop.ini'),
            `desktop.ini should NOT be enqueued; got: [${enqueuedBasenames.join(', ')}]`);
        ok('T6: desktop.ini not enqueued');
    } catch (e) { fail('T6: desktop.ini', e.message); }

    // ── T7: Confirm no extra files were enqueued ──────────────────────────────
    try {
        const unexpected = enqueuedBasenames.filter(n => n !== 'normal_file.txt');
        assert.strictEqual(unexpected.length, 0,
            `Unexpected files enqueued: [${unexpected.join(', ')}]`);
        ok('T7: no unexpected files were enqueued');
    } catch (e) { fail('T7: unexpected enqueues', e.message); }

    // ── Shutdown ──────────────────────────────────────────────────────────────
    await scanWatcher.close();
    console.log('');
    console.log('  Watcher closed.');
}

run()
    .then(() => {
        try { fs.rmSync(TMP_DIR, { recursive: true, force: true }); } catch (_) {}
        console.log('');
        console.log('=== Results ===');
        console.log(`  Passed:  ${passed}`);
        console.log(`  Failed:  ${failed}`);
        console.log('');
        if (failed > 0) process.exit(1);
    })
    .catch(err => {
        console.error('[FATAL]', err.message);
        console.error(err.stack);
        try { fs.rmSync(TMP_DIR, { recursive: true, force: true }); } catch (_) {}
        process.exit(1);
    });
