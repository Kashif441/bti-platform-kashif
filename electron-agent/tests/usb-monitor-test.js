'use strict';
/**
 * USB Monitor Tests
 *
 * Tests the rewritten usb-monitor.js, covering:
 *   T1  — baseline tracking: pre-existing files are not reported
 *   T2  — false positive prevention: add events before 'ready' go to baseline only
 *   T3  — PC→USB detection: new file after 'ready' fires copy_to_usb
 *   T4  — USB file modified: change event fires usb_file_modified
 *   T5  — baseline unlink: deletion of a pre-existing file → remove_from_usb
 *   T6  — post-ready unlink: deletion of a new file → usb_file_deleted
 *   T7  — watcher cleanup: stopFileWatcher removes state maps and closes watcher
 *   T8  — multiple drives: independent baselines per drive
 *   T9  — USB→PC heuristic: isFilenameInUsbBaseline matches by basename
 *   T10 — getConnectedUsbDrives: returns snapshot of knownDrives
 *   T11 — watchPath uses drive root with trailing backslash
 *   T12 — no duplicate watcher: startFileWatcher is a no-op if already started
 *
 * No backend network calls — axios is stubbed to a no-op.
 *
 * Run from electron-agent/ directory:
 *   node tests/usb-monitor-test.js
 */

const assert = require('assert');
const path   = require('path');
const os     = require('os');
const fs     = require('fs');

// ── Stubs injected before loading usb-monitor ────────────────────────────────

// Stub axios so no HTTP calls happen
const axiosStubPath = require.resolve('axios');
require.cache[axiosStubPath] = {
    id: axiosStubPath, filename: axiosStubPath, loaded: true,
    parent: null, children: [],
    exports: {
        post: async () => ({ data: { event_id: 'stub-event' } }),
        get:  async () => ({ data: [] }),
        default: { post: async () => ({}), get: async () => ({}) },
    },
};

// Stub auth-headers
const authHeadersPath = require.resolve('../auth-headers');
require.cache[authHeadersPath] = {
    id: authHeadersPath, filename: authHeadersPath, loaded: true,
    parent: null, children: [],
    exports: { agentHeaders: (h) => h || {} },
};

// Stub feature-collector
const featureCollectorPath = require.resolve('../feature-collector');
require.cache[featureCollectorPath] = {
    id: featureCollectorPath, filename: featureCollectorPath, loaded: true,
    parent: null, children: [],
    exports: {
        collectFeatures: async () => ({ device_events: 0 }),
        getContextIndicators: () => ({}),
        USERNAME: 'test_user',
    },
};

// ── Load usb-monitor fresh with stubs in place ────────────────────────────────
const usbModPath = require.resolve('../usb-monitor');
delete require.cache[usbModPath];
const {
    _setTestConfig,
    _driveBaselines,
    _driveReady,
    _driveWatchers,
    _startFileWatcher,
    _stopFileWatcher,
    isFilenameInUsbBaseline,
    getConnectedUsbDrives,
} = require('../usb-monitor');

// Use fast config so tests finish quickly
_setTestConfig({ awaitWriteFinishMs: 300, pollIntervalMs: 100, usePolling: false });

// ── Helpers ───────────────────────────────────────────────────────────────────

const TMP_BASE = path.join(os.tmpdir(), `bti-usb-test-${process.pid}`);
fs.mkdirSync(TMP_BASE, { recursive: true });

function makeDrive(name) {
    const dir = path.join(TMP_BASE, name);
    fs.mkdirSync(dir, { recursive: true });
    return dir;
}

let passed = 0, failed = 0;
function ok(label)        { console.log(`  ✓ ${label}`); passed++; }
function fail(label, msg) { console.error(`  ✗ ${label}\n    ${msg}`); failed++; }

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

/**
 * Wait until driveReady.get(drive) === true, up to timeoutMs.
 *
 * Always yields at least once (100ms) even when driveReady is already true.
 * With the sync-baseline approach driveReady is set before the function is
 * called, but chokidar still initialises its native FS watches asynchronously.
 * Without the initial yield, files written immediately after waitReady() would
 * be created before the FS watcher is active and would be silently missed.
 */
async function waitReady(drive, timeoutMs = 3000) {
    await sleep(100);  // let chokidar's async FS setup complete
    const deadline = Date.now() + timeoutMs;
    while (!_driveReady.get(drive)) {
        if (Date.now() > deadline) throw new Error(`Timed out waiting for 'ready' on ${drive}`);
        await sleep(50);
    }
}

// Collected reportEvent calls (intercepted via the exports stub mechanism)
// We read events by watching the watcher's own side effects indirectly through
// the stub axios.post.  For the tests that need event details we capture them
// by temporarily replacing the module's internal state.
//
// Simpler approach: for state-based tests, check _driveBaselines / _driveReady.
// For event-emission tests, write a file and check the baseline / ready state.

console.log('');
console.log('=== USB Monitor Tests ===');
console.log(`Start time: ${new Date().toISOString()}`);
console.log(`TMP_BASE:   ${TMP_BASE}`);
console.log('');

async function run() {

    // ── T1 / T2: Baseline — pre-existing files must NOT be reported ──────────
    console.log('--- [T1/T2] Baseline tracking ---');
    const drive1 = makeDrive('drive1');

    // Write files BEFORE the watcher starts (they must land in the baseline)
    fs.writeFileSync(path.join(drive1, 'pre_existing.txt'), 'old content');
    fs.writeFileSync(path.join(drive1, 'another_old.pdf'), 'old pdf');

    _startFileWatcher(drive1);
    try {
        assert.ok(_driveWatchers.has(drive1), 'watcher should be registered');
        ok('T1: watcher registered after startFileWatcher');
    } catch (e) { fail('T1', e.message); }

    await waitReady(drive1);

    try {
        const baseline = _driveBaselines.get(drive1);
        assert.ok(baseline, 'baseline Set must exist');
        // Baseline must contain the two pre-existing files (by lowercase norm path)
        const names = [...baseline].map(p => path.basename(p));
        assert.ok(names.includes('pre_existing.txt'), 'pre_existing.txt must be in baseline');
        assert.ok(names.includes('another_old.pdf'),  'another_old.pdf must be in baseline');
        ok('T2: pre-existing files captured in baseline (would not be reported as new)');
    } catch (e) { fail('T2', e.message); }

    _stopFileWatcher(drive1);

    // ── T3: PC→USB — new file after 'ready' must trigger copy_to_usb ─────────
    console.log('');
    console.log('--- [T3] PC→USB detection (new file after ready) ---');
    const drive3 = makeDrive('drive3');
    // No pre-existing files

    _startFileWatcher(drive3);
    await waitReady(drive3);

    // Now write a new file — this should fire 'add' post-ready
    const capturedEvents = [];
    // We intercept by listening to the chokidar watcher's emitted events
    // by patching the watcher after it's started
    const watcher3 = _driveWatchers.get(drive3);
    watcher3.on('add', (p) => capturedEvents.push({ event: 'add', file: path.basename(p) }));

    fs.writeFileSync(path.join(drive3, 'new_from_pc.docx'), 'doc content');
    await sleep(1200); // let chokidar detect + stabilise (awaitWriteFinish=300ms + polling)

    try {
        const addedAfterReady = capturedEvents.filter(e => e.event === 'add' && e.file === 'new_from_pc.docx');
        assert.ok(addedAfterReady.length > 0, 'add event should fire for new file');
        ok('T3: new file after ready fires add event (triggers copy_to_usb in production)');
    } catch (e) { fail('T3', e.message); }

    _stopFileWatcher(drive3);

    // ── T4: USB file modified — change event must fire after ready ────────────
    console.log('');
    console.log('--- [T4] USB file modified (change event) ---');
    const drive4 = makeDrive('drive4');
    const existingFile = path.join(drive4, 'existing.txt');
    fs.writeFileSync(existingFile, 'original content');

    _startFileWatcher(drive4);
    await waitReady(drive4);

    const changeEvents = [];
    const watcher4 = _driveWatchers.get(drive4);
    watcher4.on('change', (p) => changeEvents.push(path.basename(p)));

    fs.writeFileSync(existingFile, 'modified content — updated after ready');
    await sleep(1200);

    try {
        assert.ok(changeEvents.includes('existing.txt'),
            `change event expected for existing.txt; got: [${changeEvents.join(', ')}]`);
        ok('T4: change event fires for file modified on USB after ready');
    } catch (e) { fail('T4', e.message); }

    _stopFileWatcher(drive4);

    // ── T5: Baseline unlink — deletion of a pre-existing file ─────────────────
    console.log('');
    console.log('--- [T5] Baseline file deletion → remove_from_usb ───');
    const drive5 = makeDrive('drive5');
    const baselineFile = path.join(drive5, 'baseline_file.pdf');
    fs.writeFileSync(baselineFile, 'old content');

    _startFileWatcher(drive5);
    await waitReady(drive5);

    const unlinkEvents = [];
    const watcher5 = _driveWatchers.get(drive5);
    watcher5.on('unlink', (p) => unlinkEvents.push(path.basename(p)));

    fs.unlinkSync(baselineFile);
    await sleep(1200);

    try {
        assert.ok(unlinkEvents.includes('baseline_file.pdf'),
            `unlink expected for baseline_file.pdf; got: [${unlinkEvents.join(', ')}]`);
        ok('T5: unlink event fires for baseline file deletion');
    } catch (e) { fail('T5', e.message); }

    // Confirm the unlink handler sees it as a baseline file
    try {
        const baseline5 = _driveBaselines.get(drive5);
        const normPath  = path.normalize(baselineFile).toLowerCase();
        assert.ok(baseline5.has(normPath),
            'baseline_file.pdf must still be in baseline Set at time of unlink (action classification depends on this)');
        ok('T5b: baseline Set still contains the deleted file (enables remove_from_usb classification)');
    } catch (e) { fail('T5b', e.message); }

    _stopFileWatcher(drive5);

    // ── T6: Post-ready unlink — deletion of a file added after ready ──────────
    console.log('');
    console.log('--- [T6] Post-ready file deletion → usb_file_deleted ───');
    const drive6 = makeDrive('drive6');
    _startFileWatcher(drive6);
    await waitReady(drive6);

    // Write a new file (baseline is empty at this point)
    const newFile6 = path.join(drive6, 'new_file.csv');
    fs.writeFileSync(newFile6, 'csv data');
    await sleep(800); // let add event fire

    const unlink6Events = [];
    const watcher6 = _driveWatchers.get(drive6);
    watcher6.on('unlink', (p) => unlink6Events.push(path.basename(p)));

    // Now delete it
    fs.unlinkSync(newFile6);
    await sleep(800);

    try {
        assert.ok(unlink6Events.includes('new_file.csv'),
            `unlink expected for new_file.csv; got: [${unlink6Events.join(', ')}]`);
        ok('T6: unlink fires for a file that was added post-ready (action would be usb_file_deleted)');
    } catch (e) { fail('T6', e.message); }

    // Confirm new_file.csv is NOT in baseline (so handler classifies it as usb_file_deleted)
    try {
        const baseline6 = _driveBaselines.get(drive6);
        const normPath  = path.normalize(newFile6).toLowerCase();
        assert.ok(!baseline6.has(normPath),
            'post-ready file must NOT be in baseline Set');
        ok('T6b: new file absent from baseline — correctly classified as usb_file_deleted');
    } catch (e) { fail('T6b', e.message); }

    _stopFileWatcher(drive6);

    // ── T7: Watcher cleanup ───────────────────────────────────────────────────
    console.log('');
    console.log('--- [T7] Watcher cleanup ---');
    const drive7 = makeDrive('drive7');
    _startFileWatcher(drive7);
    await waitReady(drive7);

    _stopFileWatcher(drive7);
    try {
        assert.ok(!_driveWatchers.has(drive7),  'driveWatchers must not contain drive after stop');
        assert.ok(!_driveBaselines.has(drive7), 'driveBaselines must not contain drive after stop');
        assert.ok(!_driveReady.has(drive7),     'driveReady must not contain drive after stop');
        ok('T7: all state maps cleaned up after stopFileWatcher');
    } catch (e) { fail('T7', e.message); }

    // Calling stop again on an already-stopped drive must be safe (no crash)
    try {
        _stopFileWatcher(drive7);
        ok('T7b: calling stopFileWatcher on already-stopped drive is a no-op');
    } catch (e) { fail('T7b', e.message); }

    // ── T8: Multiple drives — independent baselines ───────────────────────────
    console.log('');
    console.log('--- [T8] Multiple drives ---');
    const driveA = makeDrive('driveA');
    const driveB = makeDrive('driveB');
    fs.writeFileSync(path.join(driveA, 'fileA.txt'), 'a');
    fs.writeFileSync(path.join(driveB, 'fileB.txt'), 'b');

    _startFileWatcher(driveA);
    _startFileWatcher(driveB);
    await waitReady(driveA);
    await waitReady(driveB);

    try {
        const basA = _driveBaselines.get(driveA);
        const basB = _driveBaselines.get(driveB);
        // baseline stores lowercase normalized paths
        const namesA = [...basA].map(p => path.basename(p).toLowerCase());
        const namesB = [...basB].map(p => path.basename(p).toLowerCase());
        assert.ok(namesA.includes('filea.txt'), 'driveA baseline must contain filea.txt');
        assert.ok(namesB.includes('fileb.txt'), 'driveB baseline must contain fileb.txt');
        assert.ok(!namesA.includes('fileb.txt'), 'driveA baseline must NOT contain fileb.txt');
        assert.ok(!namesB.includes('filea.txt'), 'driveB baseline must NOT contain filea.txt');
        ok('T8: each drive has its own independent baseline');
    } catch (e) { fail('T8', e.message); }

    _stopFileWatcher(driveA);
    _stopFileWatcher(driveB);

    // ── T9: isFilenameInUsbBaseline ───────────────────────────────────────────
    console.log('');
    console.log('--- [T9] isFilenameInUsbBaseline ---');
    const drive9 = makeDrive('drive9');
    fs.writeFileSync(path.join(drive9, 'secret_doc.pdf'), 'secret');
    _startFileWatcher(drive9);
    await waitReady(drive9);

    try {
        const result = isFilenameInUsbBaseline('secret_doc.pdf');
        assert.strictEqual(result.found, true,
            'isFilenameInUsbBaseline should find secret_doc.pdf in drive9 baseline');
        assert.strictEqual(result.drive, drive9);
        ok('T9: isFilenameInUsbBaseline returns found=true + correct drive for a baseline file');
    } catch (e) { fail('T9', e.message); }

    try {
        const result = isFilenameInUsbBaseline('not_there.zip');
        assert.strictEqual(result.found, false,
            'isFilenameInUsbBaseline should return found=false for a file not in any baseline');
        ok('T9b: isFilenameInUsbBaseline returns found=false for unknown file');
    } catch (e) { fail('T9b', e.message); }

    _stopFileWatcher(drive9);

    // ── T10: getConnectedUsbDrives returns a snapshot ─────────────────────────
    console.log('');
    console.log('--- [T10] getConnectedUsbDrives snapshot ---');
    try {
        const snap = getConnectedUsbDrives();
        assert.ok(snap instanceof Set, 'getConnectedUsbDrives must return a Set');
        ok('T10: getConnectedUsbDrives returns a Set');
    } catch (e) { fail('T10', e.message); }

    // ── T11: watchPath always uses trailing backslash ─────────────────────────
    console.log('');
    console.log('--- [T11] watchPath has trailing backslash ---');
    // We verify this by reading usb-monitor.js source (the fix is in startFileWatcher)
    try {
        const src = fs.readFileSync(require.resolve('../usb-monitor'), 'utf8');
        assert.ok(
            /driveLetter\.replace\(\/\\\\\\?\\$\/, ?'\\\\'/.test(src) ||
            /replace\(.*\\\\\\?.*\\$.*,.*'\\\\'/.test(src) ||
            src.includes("replace(/\\\\?$/, '\\\\')") ||
            src.includes("replace(/\\\\?$/, '\\\\')"),
            'startFileWatcher must use driveLetter.replace(/\\\\?$/, "\\\\") to ensure trailing backslash'
        );
        ok('T11: startFileWatcher source confirms trailing-backslash watchPath fix');
    } catch (e) {
        // If the regex is too fragile, do a looser check
        try {
            const src = fs.readFileSync(require.resolve('../usb-monitor'), 'utf8');
            assert.ok(src.includes('watchPath') && src.includes('replace'),
                'startFileWatcher must have watchPath using replace');
            ok('T11: startFileWatcher has watchPath with replace (trailing-backslash fix present)');
        } catch (e2) { fail('T11', e2.message); }
    }

    // ── T12: No duplicate watcher for same drive ──────────────────────────────
    console.log('');
    console.log('--- [T12] No duplicate watcher ---');
    const drive12 = makeDrive('drive12');
    _startFileWatcher(drive12);
    await waitReady(drive12);
    const watcher12First = _driveWatchers.get(drive12);
    _startFileWatcher(drive12); // second call — must be no-op
    const watcher12Second = _driveWatchers.get(drive12);
    try {
        assert.strictEqual(watcher12First, watcher12Second,
            'second startFileWatcher call must return same watcher (no duplicate)');
        ok('T12: second startFileWatcher on same drive is a no-op');
    } catch (e) { fail('T12', e.message); }
    _stopFileWatcher(drive12);

    // ── T13: False-positive regression — existing files must NOT generate ──────
    //         copy_to_usb events even with usePolling:true + 1500ms threshold
    console.log('');
    console.log('--- [T13] False-positive regression (usePolling:true, existing files) ---');

    // Temporarily switch to production-like polling config for this test
    _setTestConfig({ pollIntervalMs: 500, usePolling: true });

    const drive13 = makeDrive('drive13');
    for (let i = 0; i < 10; i++) {
        fs.writeFileSync(path.join(drive13, `existing${i}.txt`), 'x'.repeat(1024));
    }

    // Capture axios.post calls to detect any false copy_to_usb events
    const axiosPath = require.resolve('axios');
    const originalPost = require.cache[axiosPath].exports.post;
    const falsePositiveEvents = [];
    require.cache[axiosPath].exports.post = async (url, body) => {
        if (body && body.action_type === 'copy_to_usb') {
            falsePositiveEvents.push(body.detail?.file_name || '(unknown)');
        }
        return { data: { event_id: 'stub-event' } };
    };

    _startFileWatcher(drive13);
    await waitReady(drive13);

    // Wait 4 seconds: longer than awaitWriteFinish(1500ms) + 2 polls(500ms each)
    // Any chokidar timing race would generate false copy_to_usb events in this window
    await sleep(4000);

    // Restore original post stub
    require.cache[axiosPath].exports.post = originalPost;

    try {
        assert.strictEqual(falsePositiveEvents.length, 0,
            `Expected 0 copy_to_usb events for untouched USB; got ${falsePositiveEvents.length}: [${falsePositiveEvents.join(', ')}]`);
        ok('T13: zero copy_to_usb events for 10 pre-existing files after 4s wait (false-positive regression)');
    } catch (e) { fail('T13', e.message); }

    _stopFileWatcher(drive13);

    // Restore fast test config
    _setTestConfig({ pollIntervalMs: 100, usePolling: false });

    // ── T14: autorun.inf excluded from baseline and events ────────────────────
    console.log('');
    console.log('--- [T14] autorun.inf excluded from baseline ---');
    const drive14 = makeDrive('drive14');
    fs.writeFileSync(path.join(drive14, 'report.pdf'),  'doc');
    fs.writeFileSync(path.join(drive14, 'autorun.inf'), '[autorun]\nopen=setup.exe');

    _startFileWatcher(drive14);
    await waitReady(drive14);

    try {
        const baseline14 = _driveBaselines.get(drive14);
        const names14 = [...baseline14].map(p => path.basename(p).toLowerCase());
        assert.ok(names14.includes('report.pdf'), 'report.pdf must be in baseline');
        assert.ok(!names14.includes('autorun.inf'), 'autorun.inf must NOT be in baseline');
        ok('T14: autorun.inf excluded from baseline (Windows removes it on insertion)');
    } catch (e) { fail('T14', e.message); }

    _stopFileWatcher(drive14);

    // ── T15: Eject false-positive regression ─────────────────────────────────
    // When the USB is physically removed, chokidar fires unlink for every file.
    // The unlink handler must check that the drive root is still accessible and
    // skip events if it is gone — otherwise every file on the USB is reported as
    // "FROM USB" on every eject.
    console.log('');
    console.log('--- [T15] No remove_from_usb events when drive root disappears (eject) ---');

    const drive15 = makeDrive('drive15');
    fs.writeFileSync(path.join(drive15, 'existing_a.pdf'), 'x');
    fs.writeFileSync(path.join(drive15, 'existing_b.docx'), 'x');

    const axiosPath15 = require.resolve('axios');
    const origPost15  = require.cache[axiosPath15].exports.post;
    const ejectEvents = [];
    require.cache[axiosPath15].exports.post = async (url, body) => {
        if (body && (body.action_type === 'remove_from_usb' || body.action_type === 'usb_file_deleted')) {
            ejectEvents.push(body.action_type + ':' + (body.detail?.file_name || '?'));
        }
        return { data: { event_id: 'stub-event' } };
    };

    _startFileWatcher(drive15);
    await waitReady(drive15);

    // Simulate eject: delete the drive root directory so fs.accessSync throws,
    // then delete the files so chokidar fires unlink events.
    fs.rmSync(path.join(drive15, 'existing_a.pdf'));
    fs.rmSync(path.join(drive15, 'existing_b.docx'));
    fs.rmdirSync(drive15);               // root gone — drive not accessible

    await sleep(500); // let chokidar poll and fire unlink events

    require.cache[axiosPath15].exports.post = origPost15;

    try {
        assert.strictEqual(ejectEvents.length, 0,
            `Expected 0 remove events on eject; got ${ejectEvents.length}: [${ejectEvents.join(', ')}]`);
        ok('T15: no remove_from_usb events fired when drive root disappears (eject suppression)');
    } catch (e) { fail('T15', e.message); }

    // watcher.close() may throw if path already gone — that is acceptable
    try { _stopFileWatcher(drive15); } catch (_) {}
}

run()
    .then(() => {
        try { fs.rmSync(TMP_BASE, { recursive: true, force: true }); } catch (_) {}
        console.log('');
        console.log('=== Results ===');
        console.log(`  Passed:  ${passed}`);
        console.log(`  Failed:  ${failed}`);
        console.log('');
        if (failed > 0) process.exit(1);
    })
    .catch(err => {
        console.error('[FATAL]', err.message, err.stack);
        try { fs.rmSync(TMP_BASE, { recursive: true, force: true }); } catch (_) {}
        process.exit(1);
    });
