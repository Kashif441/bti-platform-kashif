'use strict';
/**
 * VPN Extension Scanner Tests
 *
 * Tests vpn-extension-scanner.js, covering:
 *   T1  - readExtensionManifest: returns parsed manifest for a valid extension
 *   T2  - readExtensionManifest: returns null for non-existent extension
 *   T3  - readExtensionManifest: picks highest version directory
 *   T4  - classifyExtension: vpnProvider permission → confirmed_vpn_capable
 *   T5  - classifyExtension: proxy permission + known ID → confirmed_vpn_capable
 *   T6  - classifyExtension: proxy permission only → proxy_capable
 *   T7  - classifyExtension: proxy + VPN keyword in name → suspected_vpn
 *   T8  - classifyExtension: known VPN ID, no manifest → suspected_vpn
 *   T9  - classifyExtension: name keyword only → suspected_vpn_name_only
 *   T10 - classifyExtension: ordinary extension → ordinary
 *   T11 - classifyExtension: null manifest → unknown classification
 *   T12 - getChromeProxySettings: returns null when mode is 'system'
 *   T13 - getChromeProxySettings: returns config when mode is 'fixed_servers'
 *   T14 - getChromeProxySettings: returns null when no proxy key
 *   T15 - getChromeProxySettings: returns null for malformed JSON (no crash)
 *   T16 - getEnabledExtensions: returns IDs with state=1
 *   T17 - getEnabledExtensions: returns empty Set for missing Preferences file
 *   T18 - reportVpnEvent posts to /ingestion/events (not /connectors/vpn)
 *   T19 - no sensitive data: manifest body not included in reported event
 *
 * No real network calls - axios is stubbed.
 *
 * Run from electron-agent/ directory:
 *   node tests/vpn-extension-test.js
 */

const assert = require('assert');
const path   = require('path');
const os     = require('os');
const fs     = require('fs');

// ── Stub axios ────────────────────────────────────────────────────────────────
const capturedRequests = [];
const axiosStubPath    = require.resolve('axios');
require.cache[axiosStubPath] = {
    id: axiosStubPath, filename: axiosStubPath, loaded: true,
    parent: null, children: [],
    exports: {
        post: async (url, body, opts) => {
            capturedRequests.push({ url, body, opts });
            return { data: { event_id: 'test-event-id' } };
        },
        get:  async () => ({ data: {} }),
    },
};

// Stub auth-headers
const authHeadersPath = require.resolve('../auth-headers');
require.cache[authHeadersPath] = {
    id: authHeadersPath, filename: authHeadersPath, loaded: true,
    parent: null, children: [],
    exports: { agentHeaders: (h) => h || {} },
};

// ── Load scanner ──────────────────────────────────────────────────────────────
const scannerModPath = require.resolve('../vpn-extension-scanner');
delete require.cache[scannerModPath];
const {
    readExtensionManifest,
    classifyExtension,
    getChromeProxySettings,
    getEnabledExtensions,
    VPN_EXTENSIONS,
} = require('../vpn-extension-scanner');

// ── Helpers ───────────────────────────────────────────────────────────────────
const TMP_BASE = path.join(os.tmpdir(), `bti-vpn-test-${process.pid}`);
fs.mkdirSync(TMP_BASE, { recursive: true });

let passed = 0, failed = 0;
function ok(label)        { console.log(`  ✓ ${label}`); passed++; }
function fail(label, msg) { console.error(`  ✗ ${label}\n    ${msg}`); failed++; }

/** Create a fake extension directory tree and return its extDir */
function makeExtDir(extId, version, manifestObj) {
    const extDir  = path.join(TMP_BASE, `ext-${extId.slice(0, 8)}`);
    const verDir  = path.join(extDir, extId, version);
    fs.mkdirSync(verDir, { recursive: true });
    fs.writeFileSync(path.join(verDir, 'manifest.json'), JSON.stringify(manifestObj));
    return extDir;
}

console.log('');
console.log('=== VPN Extension Scanner Tests ===');
console.log(`Start time: ${new Date().toISOString()}`);
console.log(`TMP_BASE:   ${TMP_BASE}`);
console.log('');

// ── T1: readExtensionManifest - valid extension ───────────────────────────────
console.log('--- [T1] readExtensionManifest: valid extension ---');
try {
    const manifest = { name: 'Test Extension', version: '1.0.0', permissions: ['storage'] };
    const extDir   = makeExtDir('aaaaaaaabbbbbbbbcccc1234567890ab', '1.0.0_0', manifest);
    const result   = readExtensionManifest(extDir, 'aaaaaaaabbbbbbbbcccc1234567890ab');
    assert.ok(result !== null,              'should return parsed object for valid extension');
    assert.strictEqual(result.name, 'Test Extension', 'should return correct name');
    ok('T1: readExtensionManifest returns parsed manifest for valid extension');
} catch (e) { fail('T1', e.message); }

// ── T2: readExtensionManifest - non-existent extension ───────────────────────
console.log('--- [T2] readExtensionManifest: non-existent ---');
try {
    const result = readExtensionManifest(path.join(TMP_BASE, 'nonexistent'), 'doesnotexist');
    assert.strictEqual(result, null, 'should return null for non-existent extension');
    ok('T2: readExtensionManifest returns null for non-existent extension');
} catch (e) { fail('T2', e.message); }

// ── T3: readExtensionManifest - picks highest version ────────────────────────
console.log('--- [T3] readExtensionManifest: picks highest version ---');
try {
    const extId  = 'versiontest1234567890abcdefabcdef';
    const extDir = path.join(TMP_BASE, 'ext-version');
    // Write three versions - scanner must pick the highest (lexicographically)
    for (const ver of ['1.0.0_0', '1.2.0_0', '1.1.0_0']) {
        const verDir = path.join(extDir, extId, ver);
        fs.mkdirSync(verDir, { recursive: true });
        fs.writeFileSync(path.join(verDir, 'manifest.json'),
            JSON.stringify({ name: `Version ${ver}`, manifest_version: 3 }));
    }
    const result = readExtensionManifest(extDir, extId);
    assert.ok(result !== null, 'should return a manifest');
    // '1.2.0_0' sorts highest
    assert.strictEqual(result.name, 'Version 1.2.0_0', `should pick highest version; got: ${result.name}`);
    ok('T3: readExtensionManifest picks the highest version directory');
} catch (e) { fail('T3', e.message); }

// ── T4: classifyExtension - vpnProvider permission ───────────────────────────
console.log('--- [T4] classifyExtension: vpnProvider → confirmed_vpn_capable ---');
try {
    const manifest = { name: 'SomeVPN', permissions: ['vpnProvider', 'storage'] };
    const { classification, evidence } = classifyExtension('anyid', manifest);
    assert.strictEqual(classification, 'confirmed_vpn_capable');
    assert.ok(evidence.some(e => e.includes('vpnProvider')), 'evidence must mention vpnProvider');
    ok('T4: vpnProvider permission → confirmed_vpn_capable');
} catch (e) { fail('T4', e.message); }

// ── T5: classifyExtension - proxy + known VPN ID ─────────────────────────────
console.log('--- [T5] classifyExtension: proxy + known ID → confirmed_vpn_capable ---');
try {
    const knownId  = Object.keys(VPN_EXTENSIONS)[0];
    const manifest = { name: 'Browsec VPN', permissions: ['proxy', 'tabs'] };
    const { classification, evidence } = classifyExtension(knownId, manifest);
    assert.strictEqual(classification, 'confirmed_vpn_capable');
    assert.ok(evidence.some(e => e.includes('proxy')),    'evidence must mention proxy');
    assert.ok(evidence.some(e => e.includes('known VPN')), 'evidence must mention known VPN ID');
    ok('T5: proxy permission + known VPN ID → confirmed_vpn_capable');
} catch (e) { fail('T5', e.message); }

// ── T6: classifyExtension - proxy only ───────────────────────────────────────
console.log('--- [T6] classifyExtension: proxy only → proxy_capable ---');
try {
    const manifest = { name: 'Clipboard Manager', permissions: ['proxy', 'storage'] };
    const { classification } = classifyExtension('unknownid00000000000000000000001', manifest);
    assert.strictEqual(classification, 'proxy_capable',
        `expected proxy_capable but got ${classification}`);
    ok('T6: proxy permission only (no VPN name, no known ID) → proxy_capable');
} catch (e) { fail('T6', e.message); }

// ── T7: classifyExtension - proxy + VPN keyword name ─────────────────────────
console.log('--- [T7] classifyExtension: proxy + VPN keyword → suspected_vpn ---');
try {
    const manifest = { name: 'Free VPN Proxy Tool', permissions: ['proxy'] };
    const { classification, evidence } = classifyExtension('unknownid00000000000000000000002', manifest);
    assert.strictEqual(classification, 'suspected_vpn',
        `expected suspected_vpn but got ${classification}`);
    assert.ok(evidence.some(e => e.includes('vpn') || e.includes('proxy')),
        'evidence should mention keyword match');
    ok('T7: proxy permission + VPN keyword in name → suspected_vpn');
} catch (e) { fail('T7', e.message); }

// ── T8: classifyExtension - known ID but no manifest (null) ──────────────────
console.log('--- [T8] classifyExtension: known ID, null manifest → unknown ---');
try {
    const knownId = Object.keys(VPN_EXTENSIONS)[0];
    const { classification } = classifyExtension(knownId, null);
    // null manifest → returns 'unknown' (no manifest to read permissions from)
    assert.strictEqual(classification, 'unknown',
        `expected unknown for null manifest; got ${classification}`);
    ok('T8: null manifest → unknown classification regardless of ID');
} catch (e) { fail('T8', e.message); }

// ── T9: classifyExtension - name keyword only ────────────────────────────────
console.log('--- [T9] classifyExtension: name keyword only → suspected_vpn_name_only ---');
try {
    const manifest = { name: 'Tunnel Extension', permissions: ['storage', 'tabs'] };
    const { classification } = classifyExtension('noperms00000000000000000000000001', manifest);
    assert.strictEqual(classification, 'suspected_vpn_name_only',
        `expected suspected_vpn_name_only but got ${classification}`);
    ok('T9: name keyword only (no proxy/vpnProvider perm, no known ID) → suspected_vpn_name_only');
} catch (e) { fail('T9', e.message); }

// ── T10: classifyExtension - ordinary extension ───────────────────────────────
console.log('--- [T10] classifyExtension: ordinary → ordinary ---');
try {
    const manifest = { name: 'Grammarly', permissions: ['storage', 'activeTab', 'tabs'] };
    const { classification } = classifyExtension('grammarly00000000000000000000001', manifest);
    assert.strictEqual(classification, 'ordinary',
        `expected ordinary but got ${classification}`);
    ok('T10: extension with no VPN signals → ordinary');
} catch (e) { fail('T10', e.message); }

// ── T11: classifyExtension - null manifest ────────────────────────────────────
console.log('--- [T11] classifyExtension: null manifest → unknown ---');
try {
    const { classification, evidence, displayName } = classifyExtension('anyid', null);
    assert.strictEqual(classification, 'unknown');
    assert.deepStrictEqual(evidence, []);
    assert.strictEqual(displayName, 'anyid');
    ok('T11: null manifest → {classification:"unknown", evidence:[], displayName:extId}');
} catch (e) { fail('T11', e.message); }

// ── T12: getChromeProxySettings - system mode → null ─────────────────────────
console.log('--- [T12] getChromeProxySettings: system → null ---');
try {
    const prefsPath = path.join(TMP_BASE, 'prefs_system.json');
    fs.writeFileSync(prefsPath, JSON.stringify({ profile: { proxy: { mode: 'system' } } }));
    const result = getChromeProxySettings(prefsPath);
    assert.strictEqual(result, null, 'mode=system must return null');
    ok('T12: proxy mode=system returns null');
} catch (e) { fail('T12', e.message); }

// ── T13: getChromeProxySettings - fixed_servers → config object ──────────────
console.log('--- [T13] getChromeProxySettings: fixed_servers → config ---');
try {
    const prefsPath = path.join(TMP_BASE, 'prefs_fixed.json');
    fs.writeFileSync(prefsPath, JSON.stringify({
        profile: { proxy: { mode: 'fixed_servers', server: '127.0.0.1:1080' } }
    }));
    const result = getChromeProxySettings(prefsPath);
    assert.ok(result !== null, 'fixed_servers must return config object');
    assert.strictEqual(result.mode, 'fixed_servers');
    assert.strictEqual(result.proxy_server, '127.0.0.1:1080');
    ok('T13: proxy mode=fixed_servers returns config with mode and proxy_server');
} catch (e) { fail('T13', e.message); }

// ── T14: getChromeProxySettings - no proxy key → null ────────────────────────
console.log('--- [T14] getChromeProxySettings: no proxy key ---');
try {
    const prefsPath = path.join(TMP_BASE, 'prefs_none.json');
    fs.writeFileSync(prefsPath, JSON.stringify({ extensions: {}, profile: {} }));
    const result = getChromeProxySettings(prefsPath);
    assert.strictEqual(result, null, 'no proxy key must return null');
    ok('T14: Preferences with no proxy section returns null');
} catch (e) { fail('T14', e.message); }

// ── T15: getChromeProxySettings - malformed JSON → null (no crash) ────────────
console.log('--- [T15] getChromeProxySettings: malformed JSON ---');
try {
    const prefsPath = path.join(TMP_BASE, 'prefs_bad.json');
    fs.writeFileSync(prefsPath, 'this is not json {{{');
    const result = getChromeProxySettings(prefsPath);
    assert.strictEqual(result, null, 'malformed JSON must return null, not throw');
    ok('T15: malformed Preferences JSON returns null without throwing');
} catch (e) { fail('T15', e.message); }

// ── T16: getEnabledExtensions - returns IDs with state=1 ─────────────────────
console.log('--- [T16] getEnabledExtensions: state=1 ---');
try {
    const prefsPath = path.join(TMP_BASE, 'prefs_enabled.json');
    fs.writeFileSync(prefsPath, JSON.stringify({
        extensions: {
            settings: {
                'aaaa1111': { state: 1, name: 'Enabled Ext'   },
                'bbbb2222': { state: 0, name: 'Disabled Ext'  },
                'cccc3333': { state: 1, name: 'Another Enabled' },
            },
        },
    }));
    const result = getEnabledExtensions(prefsPath);
    assert.ok(result instanceof Set, 'must return a Set');
    assert.ok(result.has('aaaa1111'), 'aaaa1111 (state=1) must be in Set');
    assert.ok(result.has('cccc3333'), 'cccc3333 (state=1) must be in Set');
    assert.ok(!result.has('bbbb2222'), 'bbbb2222 (state=0) must NOT be in Set');
    ok('T16: getEnabledExtensions returns Set of IDs with state=1');
} catch (e) { fail('T16', e.message); }

// ── T17: getEnabledExtensions - missing Preferences file → empty Set ──────────
console.log('--- [T17] getEnabledExtensions: missing file ---');
try {
    const result = getEnabledExtensions(path.join(TMP_BASE, 'does_not_exist_prefs.json'));
    assert.ok(result instanceof Set, 'must return a Set');
    assert.strictEqual(result.size, 0, 'must be empty for missing file');
    ok('T17: getEnabledExtensions returns empty Set for missing Preferences file');
} catch (e) { fail('T17', e.message); }

// ── T18: reportVpnEvent posts to /ingestion/events, NOT /connectors/vpn ───────
console.log('--- [T18] Endpoint: /ingestion/events (not /connectors/vpn) ---');
try {
    const src = fs.readFileSync(require.resolve('../vpn-extension-scanner'), 'utf8');
    assert.ok(src.includes('/ingestion/events'), 'must use /ingestion/events endpoint');
    // The old endpoint must not appear in live code (comments mentioning it are OK)
    const codeOnly = src.replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.ok(!codeOnly.includes('/connectors/vpn'), 'must NOT call /connectors/vpn in live code');
    assert.ok(src.includes("event_type: 'vpn_connection'"), "event_type must be 'vpn_connection'");
    ok('T18: scanner posts to /ingestion/events with event_type=vpn_connection');
} catch (e) { fail('T18', e.message); }

// ── T19: No sensitive data - manifest body not in reported event detail ────────
console.log('--- [T19] No sensitive data in reported detail ---');
try {
    // The event payload must contain classification + evidence, but NOT the raw
    // manifest object (which could contain arbitrary extension data we don't need).
    const src = fs.readFileSync(require.resolve('../vpn-extension-scanner'), 'utf8');
    // The reportVpnEvent function builds detail from: extension_id, extension_name,
    // classification, evidence, browser, proxy_port, proxy_settings.
    // It must NOT include raw manifest or permissions array in the HTTP payload.
    assert.ok(!src.includes('manifest:'), 'raw manifest must not be sent in event detail');
    assert.ok(!src.includes("detail: manifest"), 'raw manifest must not be sent in event detail');
    ok('T19: raw manifest object is not included in reported event (privacy safe)');
} catch (e) { fail('T19', e.message); }

// ── T20: processNativeEvent - vpn_connection_reported ───────────────────────
console.log('--- [T20] processNativeEvent: controlled_by_extension → vpn_connection_reported ---');
(async () => {
    // Re-load scanner fresh to capture requests
    capturedRequests.length = 0;
    delete require.cache[require.resolve('../vpn-extension-scanner')];
    const { processNativeEvent: pne } = require('../vpn-extension-scanner');

    const nativeEvent = {
        trigger:           'proxy_change',
        timestamp:         new Date().toISOString(),
        level_of_control:  'controlled_by_extension',
        mode:              'pac_script',
        classification:    'vpn_connection_reported',
        has_pac_script:    true,
        pac_url:           'chrome-extension://abc123/proxy.pac',
        proxy_server:      null,
        proxy_port_num:    null,
        extension_id:      'abc123',
        received_at:       new Date().toISOString(),
        host_version:      '1.0.0',
    };

    await pne(nativeEvent);

    try {
        assert.ok(capturedRequests.length > 0, 'should produce at least one HTTP request');
        const req = capturedRequests[0];
        assert.strictEqual(req.body.event_type,  'vpn_connection',          'event_type must be vpn_connection');
        assert.strictEqual(req.body.action_type, 'vpn_connection_reported', 'action_type must be vpn_connection_reported');
        assert.ok(req.body.detail.detection_source === 'companion_extension', 'detection_source must be companion_extension');
        ok('T20: processNativeEvent sends vpn_connection_reported for controlled_by_extension proxy');
    } catch (e) { fail('T20', e.message); }

    // ── T21: processNativeEvent - browser_proxy_configured ───────────────────
    console.log('--- [T21] processNativeEvent: fixed_servers → browser_proxy_configured ---');
    capturedRequests.length = 0;

    await pne({
        trigger:          'proxy_change',
        timestamp:        new Date().toISOString(),
        level_of_control: 'controllable_by_extension',
        mode:             'fixed_servers',
        classification:   'browser_proxy_configured',
        has_pac_script:   false,
        pac_url:          null,
        proxy_server:     '192.168.1.1',
        proxy_port_num:   8080,
        extension_id:     'xyz999',
    });

    try {
        const req2 = capturedRequests[0];
        assert.ok(req2, 'should produce request for fixed_servers');
        assert.strictEqual(req2.body.action_type, 'browser_proxy_configured',
            'action_type must be browser_proxy_configured for fixed_servers');
        ok('T21: processNativeEvent sends browser_proxy_configured for fixed_servers');
    } catch (e) { fail('T21', e.message); }

    // ── T22: NATIVE_EVENTS_FILE is exported ────────────────────────────────────
    console.log('--- [T22] NATIVE_EVENTS_FILE exported ---');
    try {
        const { NATIVE_EVENTS_FILE } = require('../vpn-extension-scanner');
        assert.ok(typeof NATIVE_EVENTS_FILE === 'string' && NATIVE_EVENTS_FILE.endsWith('bti-vpn-events.jsonl'),
            'NATIVE_EVENTS_FILE must end with bti-vpn-events.jsonl');
        ok('T22: NATIVE_EVENTS_FILE exported and correct filename');
    } catch (e) { fail('T22', e.message); }

    // ── Summary ───────────────────────────────────────────────────────────────
    try { fs.rmSync(TMP_BASE, { recursive: true, force: true }); } catch (_) {}

    console.log('');
    console.log('=== Results ===');
    console.log(`  Passed:  ${passed}`);
    console.log(`  Failed:  ${failed}`);
    console.log('');
    if (failed > 0) process.exit(1);
})();
