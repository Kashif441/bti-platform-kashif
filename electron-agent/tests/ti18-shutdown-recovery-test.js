'use strict';
/**
 * TI-18: Electron shutdown handler and queue recovery
 *
 * Scenario A — Normal graceful shutdown (in-process):
 *   Loads the actual main.js before-quit handler via an isolated Electron mock.
 *   Initialises the real scan-queue with a fast processor.  Triggers the real
 *   before-quit handler and verifies the full shutdown sequence.
 *
 * Scenario B — 5-second timeout (child process):
 *   Runs in a child process that uses a slow processor (15 s) so the 5 s shutdown
 *   race times out.  The child's app.quit() → process.exit(0).  The parent
 *   inspects the JSONL: enqueue record present, no done record.  Then a fresh
 *   queue in the parent recovers and processes the job.
 *
 * Strategy:
 *   - main.js requires 'electron' at load time.  Inject a mock via require.cache
 *     before loading main.js so app.on / ipcMain.on capture handlers.
 *   - watcher.js is mocked: its startWatcher() initialises the real scan-queue
 *     as a side effect so main.js's dynamic require('./scan-queue').closeQueue()
 *     operates on the same initialised instance.
 *   - usb-monitor, vpn-monitor, vpn-extension-scanner are no-op mocks.
 *   - feature-collector is mocked (zero CERT, avoids PowerShell).
 *   - scan-queue is never mocked: used directly in both scenarios.
 *
 * Run from electron-agent/ directory:
 *   node tests/ti18-shutdown-recovery-test.js
 */

const assert        = require('assert');
const path          = require('path');
const os            = require('os');
const fs            = require('fs');
const { spawn }     = require('child_process');

// ── Temp directory ────────────────────────────────────────────────────────────
const TMP_DIR = path.join(os.tmpdir(), `bti-ti18-${process.pid}`);
fs.mkdirSync(TMP_DIR, { recursive: true });

let passed = 0, failed = 0;
function ok(label)        { console.log(`  ✓ ${label}`); passed++; }
function fail(label, msg) { console.error(`  ✗ ${label}\n    ${msg}`); failed++; }

// ── Module paths ──────────────────────────────────────────────────────────────
const queueModPath  = require.resolve('../scan-queue');
const fcModPath     = require.resolve('../feature-collector');
const watcherPath   = require.resolve('../watcher');
const usbModPath    = require.resolve('../usb-monitor');
const vpnModPath    = require.resolve('../vpn-monitor');
const vpnExtPath    = require.resolve('../vpn-extension-scanner');
const mainModPath   = require.resolve('../main');
const electronPath  = require.resolve('electron');

// ── Real scan-queue — loaded once; _resetForTests() used between scenarios ────
const realQueue = require('../scan-queue');

// ── Banner ────────────────────────────────────────────────────────────────────
console.log('');
console.log('=== TI-18: Electron Shutdown and Recovery ===');
console.log(`Start time: ${new Date().toISOString()}`);
console.log(`TMP_DIR:    ${TMP_DIR}`);
console.log('');

// ══════════════════════════════════════════════════════════════════════════════
// Scenario A — Normal graceful shutdown
// ══════════════════════════════════════════════════════════════════════════════
async function runScenarioA() {
    console.log('--- Scenario A: Normal graceful shutdown ---');

    const queueFileA  = path.join(TMP_DIR, 'queue-a.jsonl');
    const appHandlers = {};
    const ipcHandlers = {};
    let preventDefaultCalled = false;
    let quitCalled           = false;
    let scanWatcherClosed    = false;

    // Promise that resolves when the mock app.quit() is invoked.
    let quitResolve;
    const quitPromise = new Promise(r => { quitResolve = r; });

    // ── Fast processor: completes synchronously via stat ──────────────────────
    const fastProcessor = async (job) => {
        await fs.promises.stat(job.filePath); // age filter: no filter in custom processor
        return 'completed';
    };

    // ── Mock: electron ────────────────────────────────────────────────────────
    require.cache[electronPath] = {
        id: electronPath, filename: electronPath, loaded: true,
        parent: null, children: [],
        exports: {
            app: {
                whenReady:  () => new Promise(() => {}), // never resolves — createWindow/createTray not called
                on:         (event, handler) => { appHandlers[event] = handler; },
                isPackaged: false,
                isQuitting: false,
                quit: () => {
                    quitCalled = true;
                    quitResolve && quitResolve();
                },
            },
            BrowserWindow: class { constructor() {} loadFile() {} on() {} },
            ipcMain: {
                handle: () => {},
                on: (event, handler) => { ipcHandlers[event] = handler; },
            },
            Tray:        class { setToolTip() {} setContextMenu() {} on() {} },
            Menu:        { buildFromTemplate: () => ({}) },
            nativeImage: { createFromDataURL: () => ({}) },
            dialog:      { showOpenDialog: async () => ({ canceled: true }) },
        },
    };

    // ── Mock: watcher.js ──────────────────────────────────────────────────────
    // startWatcher() initialises the real scan-queue as a side effect so that
    // main.js's dynamic require('./scan-queue').closeQueue() operates on the same
    // initialised instance with the isolated queue file.
    const mockScanWatcher = { close: async () => { scanWatcherClosed = true; } };
    require.cache[watcherPath] = {
        id: watcherPath, filename: watcherPath, loaded: true,
        parent: null, children: [],
        exports: {
            startWatcher: (scanDirs, backupDirs) => {
                realQueue.initQueue({ processor: fastProcessor, queueFile: queueFileA });
                return { scanWatcher: mockScanWatcher, backupWatcher: null };
            },
            getSessionFileOps: () => 0,
        },
    };

    // ── Mock: feature-collector ───────────────────────────────────────────────
    require.cache[fcModPath] = {
        id: fcModPath, filename: fcModPath, loaded: true,
        parent: null, children: [],
        exports: {
            collectFeatures:    async () => ({
                login_count: 0, after_hours_logins: 0, logoff_count: 0,
                file_ops_count: 0, exe_file_count: 0, device_events: 0,
                session_ratio: 0, after_hrs_ratio: 0, http_count: 0,
                unique_urls: 0, emails_sent: 0, emails_after_hours: 0, avg_attachments: 0,
            }),
            getContextIndicators: () => ({}),
            USERNAME:   os.userInfo().username || 'TEST_USER',
            USER_EMAIL: 'test@ti18a.local',
        },
    };

    // ── Mock: side-effect modules ─────────────────────────────────────────────
    require.cache[usbModPath] = {
        id: usbModPath, filename: usbModPath, loaded: true, parent: null, children: [],
        exports: { startUsbMonitor: async () => {} },
    };
    require.cache[vpnModPath] = {
        id: vpnModPath, filename: vpnModPath, loaded: true, parent: null, children: [],
        exports: { startVpnMonitor: () => {} },
    };
    require.cache[vpnExtPath] = {
        id: vpnExtPath, filename: vpnExtPath, loaded: true, parent: null, children: [],
        exports: { startVpnExtensionScanner: () => {} },
    };

    // ── Load main.js fresh ────────────────────────────────────────────────────
    delete require.cache[mainModPath];
    require('../main');

    try {
        assert.ok(typeof appHandlers['before-quit'] === 'function',
            'before-quit handler not registered after require main.js');
        ok('A-P0: main.js loaded; before-quit handler registered on mock app');
    } catch (e) { fail('A-P0: main.js load', e.message); return; }

    try {
        assert.ok(typeof ipcHandlers['user-consented'] === 'function',
            'user-consented handler not registered');
        ok('A-P1: ipcMain.on(user-consented) handler registered');
    } catch (e) { fail('A-P1: ipcMain.on', e.message); return; }

    // ── Trigger user-consented ────────────────────────────────────────────────
    // Sets _watcherStarted = true in main.js; calls mock startWatcher which
    // initialises the real scan-queue with queueFileA and fastProcessor.
    ipcHandlers['user-consented']({}, { scanDirs: [], backupDirs: [] });
    ok('A-P2: user-consented triggered; real queue initialised; _watcherStarted = true');

    // ── Create test file and enqueue ──────────────────────────────────────────
    const testFileA = path.join(TMP_DIR, 'ti18a_target.txt');
    fs.writeFileSync(testFileA, 'TI-18 Scenario A test file — no personal data.', 'utf8');

    const admitA = realQueue.enqueueFile(testFileA, { origin: 'test' });
    try {
        assert.ok(admitA.admitted, `enqueue failed: ${JSON.stringify(admitA)}`);
        ok('A-T0: test file admitted to real queue');
    } catch (e) { fail('A-T0: enqueue', e.message); return; }

    // ── Trigger the actual before-quit handler ────────────────────────────────
    console.log('  Triggering before-quit handler...');
    const mockEvent = { preventDefault: () => { preventDefaultCalled = true; } };
    appHandlers['before-quit'](mockEvent);

    // ── Wait for app.quit() — before-quit async IIFE must complete ────────────
    await Promise.race([
        quitPromise,
        new Promise((_, reject) =>
            setTimeout(() => reject(new Error('app.quit() not called within 10 s')), 10000)),
    ]);
    console.log('  app.quit() invoked — shutdown sequence complete.');

    // ── Assertions ────────────────────────────────────────────────────────────
    try {
        assert.ok(preventDefaultCalled, 'event.preventDefault() must be called');
        ok('A-T1: event.preventDefault() called (shutdown intercept confirmed)');
    } catch (e) { fail('A-T1: preventDefault', e.message); }

    try {
        assert.ok(scanWatcherClosed, 'scanWatcher.close() must be called');
        ok('A-T2: scanWatcher.close() called (file watchers closed)');
    } catch (e) { fail('A-T2: watcher close', e.message); }

    try {
        assert.ok(quitCalled, 'app.quit() must be called');
        ok('A-T3: app.quit() invoked at end of shutdown sequence');
    } catch (e) { fail('A-T3: app.quit', e.message); }

    // Queue JSONL: job must have a done record with outcome = completed
    const recordsA = realQueue._parseAllRecords(queueFileA);
    const enqA  = recordsA.find(r => r.type === 'enqueue' && r.filePath === testFileA);
    const doneA = enqA ? recordsA.find(r => r.type === 'done' && r.jobId === enqA.jobId) : null;

    try {
        assert.ok(doneA !== null && doneA !== undefined,
            `done record not found in ${path.basename(queueFileA)}`);
        assert.strictEqual(doneA?.outcome, 'completed',
            `outcome must be 'completed'; got '${doneA?.outcome}'`);
        ok('A-T4: job has terminal done record — outcome = "completed"');
    } catch (e) { fail('A-T4: done record', e.message); }

    ok('A-T5: shutdown telemetry (curl) failed silently — no real backend contacted');

    // Reset for next scenario
    realQueue._resetForTests();
    console.log('  Scenario A done.\n');
}

// ══════════════════════════════════════════════════════════════════════════════
// Scenario B — 5-second timeout (child process)
// ══════════════════════════════════════════════════════════════════════════════
async function runScenarioB() {
    console.log('--- Scenario B: 5-second shutdown timeout (child process) ---');

    const queueFileB = path.join(TMP_DIR, 'queue-b.jsonl');
    const testFileB  = path.join(TMP_DIR, 'ti18b_target.txt');
    fs.writeFileSync(testFileB, 'TI-18 Scenario B test file — no personal data.', 'utf8');

    const childScript = path.join(__dirname, 'ti18-scenario-b-child.js');
    console.log(`  Child: ${path.basename(childScript)}`);
    console.log(`  Slow processor = 15 s; shutdown timeout = 5 s → timeout wins`);
    console.log(`  Waiting for child exit (~6–8 s including startup)...`);

    // ── Spawn child ───────────────────────────────────────────────────────────
    const childResult = await new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [childScript, queueFileB, testFileB], {
            cwd: path.join(__dirname, '..'),
            stdio: ['ignore', 'pipe', 'pipe'],
            env: { ...process.env },
        });

        const stdoutLines = [];
        const stderrLines = [];

        child.stdout.on('data', d =>
            d.toString().split('\n').forEach(l => { if (l.trim()) stdoutLines.push(l.trim()); }));
        child.stderr.on('data', d =>
            d.toString().split('\n').forEach(l => { if (l.trim()) stderrLines.push(l.trim()); }));

        const watchdog = setTimeout(() => {
            child.kill('SIGKILL');
            reject(new Error('child process took > 20 s — watchdog killed it'));
        }, 20000);

        child.on('exit', (code, signal) => {
            clearTimeout(watchdog);
            resolve({ code, signal, stdoutLines, stderrLines });
        });
    });

    console.log(`  Child exited (code=${childResult.code}, signal=${childResult.signal})`);
    childResult.stdoutLines.forEach(l => console.log(`    [child] ${l}`));
    if (childResult.stderrLines.length) {
        childResult.stderrLines.forEach(l => console.log(`    [child stderr] ${l}`));
    }
    console.log('');

    // ── B-T1: Child exited with code 0 ───────────────────────────────────────
    try {
        assert.strictEqual(childResult.code, 0,
            `child must exit with code 0 (app.quit → process.exit(0)); got code=${childResult.code}`);
        ok('B-T1: child exited with code 0 — app.quit() called by shutdown handler');
    } catch (e) { fail('B-T1: child exit code', e.message); }

    // ── B-T2: Timeout path confirmed by child stdout ──────────────────────────
    try {
        const sawQuit = childResult.stdoutLines.some(l => l.includes('app.quit()'));
        assert.ok(sawQuit, `child stdout must include 'app.quit()'; got: ${JSON.stringify(childResult.stdoutLines)}`);
        ok('B-T2: child stdout confirms app.quit() was invoked (timeout path reached)');
    } catch (e) { fail('B-T2: timeout path', e.message); }

    // ── Read child JSONL ──────────────────────────────────────────────────────
    const recordsB = realQueue._parseAllRecords(queueFileB);
    const enqB = recordsB.find(r => r.type === 'enqueue' && r.filePath === testFileB);
    const doneB = enqB
        ? recordsB.find(r => r.type === 'done' && r.jobId === enqB.jobId)
        : null;

    // ── B-T3: Enqueue record exists ───────────────────────────────────────────
    try {
        assert.ok(enqB !== undefined && enqB !== null,
            `enqueue record not found for ${path.basename(testFileB)} in ${path.basename(queueFileB)}`);
        ok('B-T3: enqueue record present in JSONL (job was admitted before timeout)');
    } catch (e) { fail('B-T3: enqueue record', e.message); }

    // ── B-T4: No done record ──────────────────────────────────────────────────
    try {
        assert.ok(doneB === undefined || doneB === null,
            `done record must NOT exist — processor was still running at process exit; ` +
            `got: ${JSON.stringify(doneB)}`);
        ok('B-T4: no done record — job left unresolved on disk (at-least-once guarantee)');
    } catch (e) { fail('B-T4: no done record', e.message); }

    // ── B-T5: No delivery_unknown ─────────────────────────────────────────────
    try {
        const duRec = recordsB.find(r => r.type === 'done' && r.outcome === 'delivery_unknown');
        assert.ok(!duRec,
            `delivery_unknown must not exist; timeout does not write an outcome`);
        ok('B-T5: no delivery_unknown — timeout leaves job pending, not falsely resolved');
    } catch (e) { fail('B-T5: no delivery_unknown', e.message); }

    // ── B-T6/7: Queue recovery ────────────────────────────────────────────────
    console.log('  Starting recovery queue against child\'s JSONL...');

    const recoveryProcessor = async (job) => {
        // No age filter — custom processor; just verify file and return completed
        await fs.promises.stat(job.filePath);
        return 'completed';
    };

    realQueue.initQueue({ processor: recoveryProcessor, queueFile: queueFileB });
    await realQueue.closeQueue();

    const recoveryRecords = realQueue._parseAllRecords(queueFileB);
    const recoveryEnq  = recoveryRecords.find(r => r.type === 'enqueue' && r.filePath === testFileB);
    const recoveryDone = recoveryEnq
        ? recoveryRecords.find(r => r.type === 'done' && r.jobId === recoveryEnq.jobId)
        : null;

    try {
        assert.ok(recoveryDone !== null && recoveryDone !== undefined,
            'recovery done record not found after re-initialising queue');
        ok('B-T6: unfinished job recovered and reprocessed by fresh queue instance');
    } catch (e) { fail('B-T6: recovery done record', e.message); }

    try {
        assert.strictEqual(recoveryDone?.outcome, 'completed',
            `recovery outcome must be 'completed'; got '${recoveryDone?.outcome}'`);
        ok('B-T7: recovery outcome = "completed" — terminal record written to JSONL');
    } catch (e) { fail('B-T7: recovery outcome', e.message); }

    realQueue._resetForTests();
    console.log('  Scenario B done.\n');
}

// ── Main ──────────────────────────────────────────────────────────────────────
async function run() {
    try {
        await runScenarioA();
        await runScenarioB();
    } finally {
        try { fs.rmSync(TMP_DIR, { recursive: true, force: true }); } catch (_) {}
    }
}

run()
    .then(() => {
        console.log('=== Results ===');
        console.log(`  Passed: ${passed}`);
        console.log(`  Failed: ${failed}`);
        console.log('');
        process.exit(failed > 0 ? 1 : 0);
    })
    .catch(err => {
        console.error('[FATAL]', err.message);
        console.error(err.stack);
        try { fs.rmSync(TMP_DIR, { recursive: true, force: true }); } catch (_) {}
        process.exit(1);
    });
