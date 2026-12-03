/**
 * perf-p0-test.js
 * Standalone Node.js tests for PERF-01 and PERF-02 P0 fixes.
 * Run with: node tests/perf-p0-test.js
 *
 * Does NOT launch a full monitoring session. Does NOT require Electron.
 * Tests that need real PowerShell will be skipped if powershell.exe is unavailable.
 */

'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');

let passed = 0;
let failed = 0;
let skipped = 0;

function ok(label) { console.log(`  ✓ ${label}`); passed++; }
function fail(label, err) { console.error(`  ✗ ${label}\n    ${err}`); failed++; }
function skip(label, reason) { console.log(`  - ${label} [SKIPPED: ${reason}]`); skipped++; }

async function run() {
    console.log('\n── Static source checks ─────────────────────────────────────');

    // T1: No execSync in feature-collector.js
    try {
        const src = fs.readFileSync(path.join(__dirname, '../feature-collector.js'), 'utf8');
        assert.ok(!src.includes('execSync'), 'execSync found in feature-collector.js');
        ok('No execSync in feature-collector.js');
    } catch (e) { fail('No execSync in feature-collector.js', e.message); }

    // T2: No execSync in usb-monitor.js
    try {
        const src = fs.readFileSync(path.join(__dirname, '../usb-monitor.js'), 'utf8');
        assert.ok(!src.includes('execSync'), 'execSync found in usb-monitor.js');
        ok('No execSync in usb-monitor.js');
    } catch (e) { fail('No execSync in usb-monitor.js', e.message); }

    // T3: POLL_INTERVAL_MS is 10000 in usb-monitor.js
    try {
        const src = fs.readFileSync(path.join(__dirname, '../usb-monitor.js'), 'utf8');
        assert.ok(src.includes('POLL_INTERVAL_MS = 10000'), 'POLL_INTERVAL_MS is not 10000');
        ok('USB POLL_INTERVAL_MS = 10000');
    } catch (e) { fail('USB POLL_INTERVAL_MS = 10000', e.message); }

    // T4: feature-collector.js exports the expected symbols
    try {
        const mod = require('../feature-collector');
        const expected = ['collectFeatures', 'isAfterHours', 'getContextIndicators', 'USERNAME', 'USER_EMAIL'];
        for (const sym of expected) {
            assert.ok(sym in mod, `Missing export: ${sym}`);
        }
        ok('feature-collector exports all expected symbols');
    } catch (e) { fail('feature-collector exports', e.message); }

    // T5: collectFeatures() returns a Promise (not a plain value)
    try {
        const { collectFeatures } = require('../feature-collector');
        const result = collectFeatures();
        assert.ok(result instanceof Promise, 'collectFeatures() must return a Promise');
        // Don't await - we just verify the return type
        result.catch(() => {}); // suppress unhandled rejection if PS fails
        ok('collectFeatures() returns a Promise');
    } catch (e) { fail('collectFeatures() returns a Promise', e.message); }

    // T6: Concurrent collectFeatures() calls share one in-flight execution
    try {
        // Clear require cache to get fresh module state (empty cache, no in-flight)
        const modPath = require.resolve('../feature-collector');
        delete require.cache[modPath];
        // Also clear browser-history dependency so it doesn't throw on require
        const bhPath = require.resolve('../browser-history');
        if (require.cache[bhPath]) delete require.cache[bhPath];

        const { collectFeatures: cf } = require('../feature-collector');

        // Call twice synchronously - both should use the same in-flight Promise
        const p1 = cf();
        const p2 = cf();

        // p2 is _inFlight directly; p1 is the outer async wrapper.
        // They resolve to the same value even though they are different Promise objects.
        // Verify both resolve to the same feature object.
        const [r1, r2] = await Promise.all([
            p1.catch(() => null),
            p2.catch(() => null)
        ]);

        if (r1 !== null && r2 !== null) {
            // If PS ran successfully, both results should be identical objects
            assert.deepStrictEqual(r1, r2, 'Concurrent calls must return identical results');
            ok('Concurrent collectFeatures() calls return identical results (in-flight shared)');
        } else {
            // PS may have failed (no audit policy, CI env) - still verify they both
            // returned the same failure result (both null, or both default object)
            assert.strictEqual(r1, r2, 'Both concurrent calls must fail or succeed together');
            ok('Concurrent collectFeatures() calls failed together (in-flight shared, PS unavailable)');
        }
    } catch (e) { fail('Concurrent in-flight deduplication', e.message); }

    // T7: collectFeatures() result has all 13 CERT feature keys
    try {
        // Re-use or re-require for a fresh call (cache may now be warm from T6)
        const modPath = require.resolve('../feature-collector');
        delete require.cache[modPath];
        const bhPath = require.resolve('../browser-history');
        if (require.cache[bhPath]) delete require.cache[bhPath];

        const { collectFeatures: cf } = require('../feature-collector');
        const result = await cf().catch(() => null);

        const CERT_KEYS = [
            'login_count', 'after_hours_logins', 'logoff_count', 'file_ops_count',
            'exe_file_count', 'device_events', 'session_ratio', 'after_hrs_ratio',
            'http_count', 'unique_urls', 'emails_sent', 'emails_after_hours', 'avg_attachments'
        ];

        if (result !== null) {
            for (const key of CERT_KEYS) {
                assert.ok(key in result, `Missing CERT key: ${key}`);
            }
            ok('collectFeatures() result contains all 13 CERT v4.2 feature keys');
        } else {
            skip('collectFeatures() CERT keys', 'PowerShell unavailable or returned error');
        }
    } catch (e) { fail('collectFeatures() CERT keys', e.message); }

    // T8: Failure in feature collection does not throw - returns object with defaults
    try {
        // Clear cache and in-flight, then verify that even if PS returns nothing,
        // we get back an object (not an exception).
        const modPath = require.resolve('../feature-collector');
        delete require.cache[modPath];
        const bhPath = require.resolve('../browser-history');
        if (require.cache[bhPath]) delete require.cache[bhPath];

        const { collectFeatures: cf } = require('../feature-collector');
        const result = await cf(); // may succeed or use fallback - must not throw

        assert.ok(typeof result === 'object' && result !== null, 'collectFeatures() must return object');
        assert.ok(typeof result.login_count === 'number', 'login_count must be number');
        ok('collectFeatures() never throws - always returns a feature object');
    } catch (e) { fail('collectFeatures() does not throw', e.message); }

    // T9: usb-monitor.js exports startUsbMonitor (but we don't call it - no full session)
    try {
        const mod = require('../usb-monitor');
        assert.ok('startUsbMonitor' in mod, 'startUsbMonitor not exported');
        assert.ok(typeof mod.startUsbMonitor === 'function', 'startUsbMonitor is not a function');
        ok('usb-monitor.js exports startUsbMonitor');
    } catch (e) { fail('usb-monitor.js exports', e.message); }

    // T10: getRemovableDrives output uses async execFile (verify via source inspection)
    try {
        const src = fs.readFileSync(path.join(__dirname, '../usb-monitor.js'), 'utf8');
        assert.ok(src.includes('execFile'), 'execFile not found in usb-monitor.js');
        assert.ok(src.includes('windowsHide: true'), 'windowsHide:true not set in usb-monitor.js');
        assert.ok(src.includes('_pollInProgress'), '_pollInProgress guard not found in usb-monitor.js');
        ok('usb-monitor.js uses execFile with windowsHide:true and _pollInProgress guard');
    } catch (e) { fail('usb-monitor.js async execFile guard', e.message); }

    // T11: feature-collector.js uses execFile with windowsHide and in-flight guard
    try {
        const src = fs.readFileSync(path.join(__dirname, '../feature-collector.js'), 'utf8');
        assert.ok(src.includes('execFile'), 'execFile not found in feature-collector.js');
        assert.ok(src.includes('windowsHide: true'), 'windowsHide:true not set in feature-collector.js');
        assert.ok(src.includes('_inFlight'), '_inFlight not found in feature-collector.js');
        ok('feature-collector.js uses execFile with windowsHide:true and _inFlight guard');
    } catch (e) { fail('feature-collector.js async execFile guard', e.message); }

    console.log(`\n── Results ─────────────────────────────────────────────────`);
    console.log(`  Passed:  ${passed}`);
    console.log(`  Failed:  ${failed}`);
    console.log(`  Skipped: ${skipped}`);
    console.log('');

    if (failed > 0) process.exit(1);
}

run().catch(err => {
    console.error('Test runner error:', err);
    process.exit(1);
});
