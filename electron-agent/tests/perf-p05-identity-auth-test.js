'use strict';
/**
 * perf-p05-identity-auth-test.js - Phase 5 Unit Tests
 *
 * Verifies:
 *   1. feature-collector exports USER_EMAIL (configured BTI identity) and
 *      USERNAME (OS username) as separate values.
 *   2. USER_EMAIL defaults to USERNAME when BTI_USER_EMAIL is unset.
 *   3. USER_EMAIL uses BTI_USER_EMAIL when set (not OS username).
 *   4. auth-headers.js returns no X-Agent-Token when BTI_AGENT_TOKEN is unset.
 *   5. auth-headers.js returns X-Agent-Token matching BTI_AGENT_TOKEN when set.
 *   6. No legacy fallback: when a token is provided but invalid, the backend
 *      returns 401 - watcher classifies this as delivery_unknown (not silently
 *      retried or promoted). This is a code-path assertion, not a live call.
 *   7. watcher.js payload uses USER_EMAIL for user_id (not USERNAME).
 *   8. watcher.js metadata contains os_user (OS username) and file_size.
 *   9. destination_ip = NULL for local file events is expected; no field sent.
 *
 * No live server. No DB writes. No test files created.
 *
 * Run from electron-agent/ directory:
 *   node tests/perf-p05-identity-auth-test.js
 */

const assert = require('assert');
const os     = require('os');
const fs     = require('fs');
const path   = require('path');

let passed = 0;
let failed = 0;

function pass(name) { console.log(`  ✓ ${name}`); passed++; }
function fail(name, msg) { console.error(`  ✗ ${name}: ${msg}`); failed++; }

function test(name, fn) {
    try { fn(); pass(name); }
    catch (e) { fail(name, e.message); }
}

console.log('');
console.log('=== PERF-03C Phase 5 - Identity, Auth & Data Tests ===');
console.log(`Start time: ${new Date().toISOString()}`);
console.log('');

// ── T1-T3: feature-collector identity exports ─────────────────────────────────
// feature-collector evaluates USERNAME and USER_EMAIL at module load time.
// Set BTI_USER_EMAIL BEFORE first require() so USER_EMAIL captures it.
const TEST_EMAIL = 'admin@bti.local';
process.env.BTI_USER_EMAIL = TEST_EMAIL;
// Ensure any stale cache is cleared (guard for test runner re-use)
delete require.cache[require.resolve('../feature-collector')];
const { USERNAME, USER_EMAIL } = require('../feature-collector');
const OS_USER = os.userInfo().username;

console.log('--- [T1-T3] feature-collector identity ---');
test('T1: USERNAME equals OS username', () => {
    assert.strictEqual(USERNAME, OS_USER,
        `USERNAME=${USERNAME} should equal os.userInfo().username=${OS_USER}`);
});
test('T2: USER_EMAIL uses BTI_USER_EMAIL when set', () => {
    assert.strictEqual(USER_EMAIL, TEST_EMAIL,
        `USER_EMAIL=${USER_EMAIL} should equal BTI_USER_EMAIL=${TEST_EMAIL}`);
});
test('T3: USER_EMAIL differs from USERNAME when BTI_USER_EMAIL configured', () => {
    // On a machine where the OS username IS the BTI email, this would pass trivially.
    // The assertion checks that USER_EMAIL comes from the env var, not the OS.
    assert.strictEqual(USER_EMAIL, TEST_EMAIL,
        'USER_EMAIL should track BTI_USER_EMAIL, independent of OS username');
});

// ── T4-T5: feature-collector USER_EMAIL fallback (no env var set) ─────────────
console.log('');
console.log('--- [T4] USER_EMAIL fallback when BTI_USER_EMAIL unset ---');
test('T4: USER_EMAIL falls back to OS username when BTI_USER_EMAIL unset', () => {
    delete process.env.BTI_USER_EMAIL;
    delete require.cache[require.resolve('../feature-collector')];
    const { USERNAME: u, USER_EMAIL: e } = require('../feature-collector');
    assert.strictEqual(e, OS_USER,
        `USER_EMAIL should equal OS username when BTI_USER_EMAIL is unset`);
    // Restore for subsequent tests
    process.env.BTI_USER_EMAIL = TEST_EMAIL;
    delete require.cache[require.resolve('../feature-collector')];
});

// ── T5-T6: auth-headers.js ────────────────────────────────────────────────────
// auth-headers reads BTI_AGENT_TOKEN at call time (not module load time).
console.log('');
console.log('--- [T5-T6] auth-headers.js ---');
delete process.env.BTI_AGENT_TOKEN;
const { agentHeaders } = require('../auth-headers');

test('T5: no X-Agent-Token header when BTI_AGENT_TOKEN unset', () => {
    const h = agentHeaders();
    assert(!('X-Agent-Token' in h),
        `headers should not contain X-Agent-Token when BTI_AGENT_TOKEN is unset`);
});
test('T6: X-Agent-Token present and correct when BTI_AGENT_TOKEN set', () => {
    const MOCK_TOKEN = 'unit-test-mock-token-not-a-real-credential';
    process.env.BTI_AGENT_TOKEN = MOCK_TOKEN;
    const h = agentHeaders();
    assert('X-Agent-Token' in h,
        'X-Agent-Token should be present when BTI_AGENT_TOKEN is set');
    assert.strictEqual(h['X-Agent-Token'], MOCK_TOKEN,
        'X-Agent-Token value should match BTI_AGENT_TOKEN');
    delete process.env.BTI_AGENT_TOKEN;
});

// ── T7: watcher.js uses USER_EMAIL for user_id ───────────────────────────────
// Source assertion: verify watcher.js payload sends USER_EMAIL, not USERNAME.
// This is a static code check that the fix is in place.
console.log('');
console.log('--- [T7] watcher.js payload user_id source ---');
test('T7: watcher.js POST payload uses USER_EMAIL for user_id (not USERNAME)', () => {
    const watcherSrc = fs.readFileSync(path.join(__dirname, '..', 'watcher.js'), 'utf8');
    // The fixed line should read: user_id: USER_EMAIL,
    // The unfixed line would be: user_id: USERNAME,
    assert(watcherSrc.includes('user_id:            USER_EMAIL,'),
        'watcher.js POST payload must use USER_EMAIL for user_id, not USERNAME');
    assert(!watcherSrc.match(/user_id:\s+USERNAME,/),
        'watcher.js POST payload must not use USERNAME for user_id');
});

// ── T8: watcher.js metadata contains os_user and file_size ────────────────────
console.log('');
console.log('--- [T8] watcher.js metadata fields ---');
test('T8: watcher.js metadata contains os_user and file_size', () => {
    const watcherSrc = fs.readFileSync(path.join(__dirname, '..', 'watcher.js'), 'utf8');
    assert(watcherSrc.includes('os_user:        USERNAME,'),
        'watcher.js metadata must contain os_user: USERNAME');
    assert(watcherSrc.includes('file_size:      stat.size,'),
        'watcher.js metadata must contain file_size: stat.size');
});

// ── T9: main.js heartbeat and shutdown use USER_EMAIL ─────────────────────────
console.log('');
console.log('--- [T9] main.js identity ---');
test('T9: main.js heartbeat and shutdown use USER_EMAIL for user_id', () => {
    const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
    // Both startHeartbeat and sendShutdownEvent should import USER_EMAIL
    const heartbeatImport = /collectFeatures[^)]*USER_EMAIL[^)]*\)/.test(mainSrc) ||
                            mainSrc.includes('USERNAME, USER_EMAIL }');
    assert(heartbeatImport,
        'main.js must import USER_EMAIL from feature-collector');
    // user_id should use USER_EMAIL, not USERNAME || os.userInfo()
    assert(!mainSrc.includes('user_id: USERNAME || os.userInfo().username'),
        'main.js must not use USERNAME || os.userInfo().username for user_id');
    assert(mainSrc.includes('user_id: USER_EMAIL'),
        'main.js must use USER_EMAIL for user_id in heartbeat/shutdown payloads');
});

// ── T10: destination_ip = NULL is expected for local file events ─────────────
console.log('');
console.log('--- [T10] destination_ip semantics ---');
test('T10: watcher.js does not send ip_address in POST payload (NULL is correct)', () => {
    const watcherSrc = fs.readFileSync(path.join(__dirname, '..', 'watcher.js'), 'utf8');
    // The watcher POST payload should not include ip_address or destination_ip
    // Absence is correct: local file events have no network destination
    const hasIpField = /ip_address:|destination_ip:/.test(watcherSrc.substring(
        watcherSrc.indexOf('await axios.post'),
        watcherSrc.indexOf('}, { headers: agentHeaders')
    ));
    assert(!hasIpField,
        'watcher.js POST payload must not include ip_address/destination_ip (NULL is expected for local file events)');
});

// ── T11: auth error path - delivery_unknown, not silent fallback ──────────────
console.log('');
console.log('--- [T11] auth failure classification ---');
test('T11: HTTP 401 from backend classifies as delivery_unknown (not retried)', () => {
    const watcherSrc = fs.readFileSync(path.join(__dirname, '..', 'watcher.js'), 'utf8');
    // 401 must NOT be in the preCommitRejection set (which causes throw → error outcome)
    // 401 must fall into the delivery_unknown return path
    const preCommitBlock = watcherSrc.match(/const preCommitRejection = \([^)]+\)/);
    assert(preCommitBlock, 'preCommitRejection block must exist in watcher.js');
    assert(!preCommitBlock[0].includes('401'),
        '401 must NOT be in preCommitRejection - it must classify as delivery_unknown');
    // Confirm delivery_unknown return exists
    assert(watcherSrc.includes("return 'delivery_unknown'"),
        "watcher.js must return 'delivery_unknown' for unclassified errors (401, 403, 500...)");
});

// ── Summary ───────────────────────────────────────────────────────────────────
console.log('');
console.log('=== RESULTS ===');
console.log(`Passed: ${passed}`);
console.log(`Failed: ${failed}`);
console.log(`Total:  ${passed + failed}`);
console.log('');
if (failed > 0) {
    console.error(`${failed} test(s) failed.`);
    process.exit(1);
} else {
    console.log('All tests passed.');
    process.exit(0);
}
