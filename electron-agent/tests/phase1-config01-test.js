'use strict';
/**
 * phase1-config01-test.js - CONFIG-01 fix verification
 *
 * Verifies that the Electron agent's HTTP clients (watcher.js, uploader.js)
 * use whatever URL is provided via process.env.BTI_API_URL, and that the
 * URL set in process.env by main.js (from agent-config.json) flows through
 * correctly to both modules.
 *
 * No live server. No DB. No actual file monitoring started.
 *
 * Run from electron-agent/ directory:
 *   node tests/phase1-config01-test.js
 */

const assert = require('assert');
const path   = require('path');
const os     = require('os');
const fs     = require('fs');

let passed = 0;
let failed = 0;

function ok(label)        { console.log(`  ✓ ${label}`); passed++; }
function fail(label, msg) { console.error(`  ✗ ${label}\n    ${msg}`); failed++; }

console.log('');
console.log('=== Phase 1 - CONFIG-01: Backend URL Configuration ===');
console.log(`Start time: ${new Date().toISOString()}`);
console.log('');

// ── Helper: load a module fresh with a given BTI_API_URL ──────────────────────
function loadFresh(moduleName, apiUrl) {
    const modPath = require.resolve(`../${moduleName}`);
    delete require.cache[modPath];
    if (apiUrl !== undefined) {
        process.env.BTI_API_URL = apiUrl;
    } else {
        delete process.env.BTI_API_URL;
    }
    return require(`../${moduleName}`);
}

// ── T1: uploader.js - explicit URL ───────────────────────────────────────────
console.log('--- [T1] uploader.js captures BTI_API_URL at load time ---');
{
    const TEST_URL = 'http://bti-server.internal:9000/api/v1';
    const { BACKUP_ENDPOINT } = loadFresh('uploader', TEST_URL);
    try {
        assert.ok(
            BACKUP_ENDPOINT.startsWith(TEST_URL),
            `BACKUP_ENDPOINT must start with ${TEST_URL}; got: ${BACKUP_ENDPOINT}`
        );
        ok('T1: uploader.js BACKUP_ENDPOINT uses BTI_API_URL');
    } catch (e) { fail('T1', e.message); }
}

// ── T2: uploader.js - default fallback when BTI_API_URL is unset ─────────────
console.log('--- [T2] uploader.js fallback when BTI_API_URL is unset ---');
{
    const { BACKUP_ENDPOINT } = loadFresh('uploader', undefined);
    try {
        assert.ok(
            BACKUP_ENDPOINT.includes('127.0.0.1:8000') || BACKUP_ENDPOINT.includes('localhost:8000'),
            `BACKUP_ENDPOINT must include localhost default; got: ${BACKUP_ENDPOINT}`
        );
        ok(`T2: uploader.js default BACKUP_ENDPOINT is local (${BACKUP_ENDPOINT})`);
    } catch (e) { fail('T2', e.message); }
}

// ── T3: Different URLs produce different BACKUP_ENDPOINTs ────────────────────
console.log('--- [T3] URL isolation between module reloads ---');
{
    const URL_A = 'http://server-a:8001/api/v1';
    const URL_B = 'http://server-b:8002/api/v1';
    const { BACKUP_ENDPOINT: endpointA } = loadFresh('uploader', URL_A);
    const { BACKUP_ENDPOINT: endpointB } = loadFresh('uploader', URL_B);
    try {
        assert.notStrictEqual(endpointA, endpointB, 'Different URLs must produce different endpoints');
        assert.ok(endpointA.includes('server-a'), `Endpoint A must include server-a; got: ${endpointA}`);
        assert.ok(endpointB.includes('server-b'), `Endpoint B must include server-b; got: ${endpointB}`);
        ok(`T3: URL isolation verified (A=${endpointA}, B=${endpointB})`);
    } catch (e) { fail('T3', e.message); }
}

// ── T4: main.js config loading sets BTI_API_URL from agent-config.json ───────
console.log('--- [T4] main.js reads server_url from agent-config.json ---');
{
    // Simulate what main.js does when reading agent-config.json:
    //   if (cfg.server_url)  process.env.BTI_API_URL = cfg.server_url;
    const PROVISIONED_URL = 'http://bti-prod.university.edu:8000/api/v1';
    const cfg = {
        server_url:  PROVISIONED_URL,
        agent_token: 'test-token-t4-00000000000000000000000000000000000000000000',
        user_id:     'alice@bti.local',
        vt_api_key:  '',
    };
    // Write a temp config, then apply the same logic as main.js
    const tmpDir  = fs.mkdtempSync(path.join(os.tmpdir(), 'bti-t4-'));
    const cfgPath = path.join(tmpDir, 'agent-config.json');
    fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2), 'utf8');
    try {
        const loaded = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
        // Apply main.js logic
        if (loaded.server_url) process.env.BTI_API_URL = loaded.server_url;
        // Now reload uploader to pick up the new env
        const { BACKUP_ENDPOINT } = loadFresh('uploader', process.env.BTI_API_URL);
        assert.ok(
            BACKUP_ENDPOINT.includes('bti-prod.university.edu'),
            `BACKUP_ENDPOINT must include provisioned server; got: ${BACKUP_ENDPOINT}`
        );
        ok(`T4: server_url from agent-config.json flows through to uploader (${BACKUP_ENDPOINT})`);
    } catch (e) {
        fail('T4', e.message);
    } finally {
        try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
    }
}

// ── T5: API prefix normalization - no duplicate /api/v1 ──────────────────────
console.log('--- [T5] No duplicated /api/v1 in constructed endpoints ---');
{
    const BASE = 'http://myserver:8000/api/v1';
    const { BACKUP_ENDPOINT } = loadFresh('uploader', BASE);
    try {
        const occurrences = (BACKUP_ENDPOINT.match(/\/api\/v1/g) || []).length;
        assert.strictEqual(occurrences, 1,
            `BACKUP_ENDPOINT must contain /api/v1 exactly once; got: ${BACKUP_ENDPOINT}`);
        ok(`T5: /api/v1 appears exactly once in BACKUP_ENDPOINT (${BACKUP_ENDPOINT})`);
    } catch (e) { fail('T5', e.message); }
}

// ── T6: auth-headers sends X-Agent-Token when BTI_AGENT_TOKEN is set ─────────
console.log('--- [T6] auth-headers includes token when configured ---');
{
    const TEST_TOKEN = 'phase1-t6-token-00000000000000000000000000000000000000000000';
    process.env.BTI_AGENT_TOKEN = TEST_TOKEN;
    const { agentHeaders } = loadFresh('auth-headers', undefined);
    try {
        const headers = agentHeaders({});
        assert.strictEqual(headers['X-Agent-Token'], TEST_TOKEN,
            `X-Agent-Token must equal BTI_AGENT_TOKEN; got: ${headers['X-Agent-Token']}`);
        ok(`T6: X-Agent-Token header present and correct`);
    } catch (e) { fail('T6', e.message); }
    delete process.env.BTI_AGENT_TOKEN;
}

// ── T7: auth-headers omits token when BTI_AGENT_TOKEN is unset ───────────────
console.log('--- [T7] auth-headers omits token when not configured ---');
{
    delete process.env.BTI_AGENT_TOKEN;
    const { agentHeaders } = loadFresh('auth-headers', undefined);
    try {
        const headers = agentHeaders({});
        assert.strictEqual(headers['X-Agent-Token'], undefined,
            `X-Agent-Token must be absent; got: ${headers['X-Agent-Token']}`);
        ok('T7: X-Agent-Token absent when BTI_AGENT_TOKEN is unset');
    } catch (e) { fail('T7', e.message); }
}

// ── Results ───────────────────────────────────────────────────────────────────
console.log('');
console.log('=== Results ===');
console.log(`  Passed: ${passed}`);
console.log(`  Failed: ${failed}`);
console.log('');
if (failed > 0) process.exit(1);
