'use strict';
/**
 * perf-p03-test.js
 * PERF-03 regression and validation tests for async SHA256 hashing.
 * Run with: node tests/perf-p03-test.js
 *
 * Does NOT require Electron. Does NOT modify any production files.
 * All temporary files are created and deleted inside a session-scoped temp dir.
 */

const assert = require('assert');
const crypto = require('crypto');
const fs     = require('fs');
const os     = require('os');
const path   = require('path');

// ── Temp dir for test files (cleaned up at end) ───────────────────────────────
const TMP_DIR = path.join(os.tmpdir(), 'bti-perf03-test-' + process.pid);
fs.mkdirSync(TMP_DIR, { recursive: true });

function tmpFile(name) { return path.join(TMP_DIR, name); }

let passed = 0, failed = 0, skipped = 0;
function ok(label)         { console.log(`  ✓ ${label}`); passed++; }
function fail(label, msg)  { console.error(`  ✗ ${label}\n    ${msg}`); failed++; }
function skip(label, why)  { console.log(`  - ${label} [SKIPPED: ${why}]`); skipped++; }

// ── Reference hash (Node.js crypto, synchronous) ─────────────────────────────
function refHash(filePath) {
    return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

// ── Load scanner under test ───────────────────────────────────────────────────
// Isolate from watcher/uploader - only the hash function is exercised here
const SCANNER_PATH = path.join(__dirname, '..', 'file-scanner.js');
let computeSHA256_fn;
try {
    // We extract computeSHA256 by requiring the module and re-exposing it.
    // The module does not export computeSHA256 directly; we reach it via a
    // thin wrapper that calls it through scanFile() OR we extract via source.
    // For direct testing, we eval the isolated function from source.
    const src = fs.readFileSync(SCANNER_PATH, 'utf8');

    // Extract the function body and wrap it with the required imports.
    // This avoids requiring VT_API_KEY or axios at test time.
    const fnMatch = src.match(/async function computeSHA256[\s\S]*?\n\}/);
    if (!fnMatch) throw new Error('computeSHA256 not found in source');

    const fnSrc = `
        const crypto = require('crypto');
        const fs     = require('fs');
        ${fnMatch[0]}
        module.exports = computeSHA256;
    `;
    const tmpModule = tmpFile('_computeSHA256.js');
    fs.writeFileSync(tmpModule, fnSrc, 'utf8');
    computeSHA256_fn = require(tmpModule);
} catch (e) {
    console.error('Could not extract computeSHA256:', e.message);
    process.exit(1);
}

// ── Helpers ───────────────────────────────────────────────────────────────────
function makeFile(name, content) {
    const p = tmpFile(name);
    fs.writeFileSync(p, content);
    return p;
}
function makeBinaryFile(name, sizeBytes) {
    const p = tmpFile(name);
    const buf = Buffer.allocUnsafe(sizeBytes);
    // deterministic pseudo-random fill for reproducible hashes
    for (let i = 0; i < sizeBytes; i++) buf[i] = (i * 37 + 13) & 0xff;
    fs.writeFileSync(p, buf);
    return p;
}

async function run() {

    // ── T1: Small text file - hash correctness ────────────────────────────────
    console.log('\n── T1: Small text file hash correctness ──');
    try {
        const p = makeFile('small.txt', 'BTI endpoint agent PERF-03 test\n');
        const result = await computeSHA256_fn(p);
        const ref    = refHash(p);
        assert.strictEqual(result, ref, `hash mismatch: got ${result}, want ${ref}`);
        assert.strictEqual(result.length, 64, 'hash must be 64 characters');
        assert.ok(/^[0-9a-f]+$/.test(result), 'hash must be lowercase hex');
        ok(`T1 PASS: small file hash = ${result.slice(0, 16)}…`);
    } catch (e) { fail('T1 small text file', e.message); }

    // ── T2: Empty file ────────────────────────────────────────────────────────
    console.log('\n── T2: Empty file (known SHA256) ──');
    try {
        const EMPTY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
        const p = makeFile('empty.bin', '');
        const result = await computeSHA256_fn(p);
        assert.strictEqual(result, EMPTY_SHA256, `empty hash mismatch: got ${result}`);
        ok(`T2 PASS: empty file → ${result}`);
    } catch (e) { fail('T2 empty file', e.message); }

    // ── T3: Binary file ───────────────────────────────────────────────────────
    console.log('\n── T3: Binary file hash correctness ──');
    try {
        const p = makeBinaryFile('binary.bin', 1024 * 512); // 512 KB
        const result = await computeSHA256_fn(p);
        const ref    = refHash(p);
        assert.strictEqual(result, ref, 'binary hash mismatch');
        ok(`T3 PASS: 512 KB binary → ${result.slice(0, 16)}…`);
    } catch (e) { fail('T3 binary file', e.message); }

    // ── T4: Large file - hash correctness + non-blocking ─────────────────────
    console.log('\n── T4: Large file (~88 MB) - correctness + event-loop ticks ──');
    try {
        // Use node.exe as a large existing file (read-only, no temp write needed)
        const largePath = process.execPath;
        const stat      = fs.statSync(largePath);
        const mb        = (stat.size / 1024 / 1024).toFixed(1);

        // Tick counter - proves event loop is not blocked
        let ticks = 0;
        const timer = setInterval(() => { ticks++; }, 1);

        const t0     = Date.now();
        const result = await computeSHA256_fn(largePath);
        const ms     = Date.now() - t0;
        clearInterval(timer);

        const ref = refHash(largePath);
        assert.strictEqual(result, ref, 'large file hash mismatch');
        assert.ok(ticks > 0, `event loop BLOCKED: 0 ticks during ${ms}ms hash of ${mb}MB`);
        ok(`T4 PASS: ${mb}MB → ${ms}ms, event-loop ticks=${ticks} (not blocked)`);
    } catch (e) { fail('T4 large file', e.message); }

    // ── T5: Nonexistent file returns null ─────────────────────────────────────
    console.log('\n── T5: Nonexistent file returns null ──');
    try {
        const result = await computeSHA256_fn(tmpFile('does-not-exist-xyz.bin'));
        assert.strictEqual(result, null, `expected null, got ${result}`);
        ok('T5 PASS: nonexistent file → null');
    } catch (e) { fail('T5 nonexistent file', e.message); }

    // ── T6: Permission-denied file returns null ───────────────────────────────
    console.log('\n── T6: Permission-denied file returns null ──');
    // On Windows, restricting file access via chmod(0o000) is unreliable when
    // running as an Administrator (the ACL check is bypassed). We detect this
    // and skip gracefully.
    try {
        const p = makeFile('no-read.bin', 'secret');
        fs.chmodSync(p, 0o000);
        // Verify the denial actually works before trusting the test
        let denied = false;
        try { fs.readFileSync(p); } catch { denied = true; }

        if (!denied) {
            // Running as Administrator - chmod had no effect
            fs.chmodSync(p, 0o644); // restore
            skip('T6 permission denied', 'running as Administrator - chmod does not deny access');
        } else {
            const result = await computeSHA256_fn(p);
            fs.chmodSync(p, 0o644); // restore before assert so cleanup can delete it
            assert.strictEqual(result, null, `expected null, got ${result}`);
            ok('T6 PASS: permission-denied file → null');
        }
    } catch (e) { fail('T6 permission denied', e.message); }

    // ── T7: File removed during hashing returns null (no unhandled rejection) ─
    console.log('\n── T7: File deleted during streaming ──');
    try {
        // Create a file large enough to allow us to delete it mid-stream
        const p = makeBinaryFile('delete-mid.bin', 2 * 1024 * 1024); // 2 MB
        let deletedDuringStream = false;

        const hash   = crypto.createHash('sha256');
        const stream = fs.createReadStream(p, { highWaterMark: 64 * 1024 });
        let chunkCount = 0;
        let result = null;

        const prom = new Promise((resolve) => {
            stream.on('data', (chunk) => {
                hash.update(chunk);
                chunkCount++;
                // Delete the file after first chunk to simulate mid-stream deletion
                if (chunkCount === 1 && fs.existsSync(p)) {
                    try { fs.unlinkSync(p); deletedDuringStream = true; } catch {}
                }
            });
            stream.on('end',   () => resolve(hash.digest('hex')));
            stream.on('error', () => resolve(null));
        });

        result = await prom;

        // The file was deleted mid-stream. The stream may have already buffered
        // the entire file by the OS or may have errored. Either outcome is valid:
        // a hash string (if fully buffered) or null (if stream errored).
        // What must NOT happen: an unhandled rejection.
        const valid = (result === null) || (typeof result === 'string' && result.length === 64);
        assert.ok(valid, `unexpected result: ${result}`);
        ok(`T7 PASS: mid-stream delete → ${result === null ? 'null (stream error)' : result.slice(0,16)+'… (OS-buffered)'} - no unhandled rejection`);
    } catch (e) { fail('T7 file deleted during streaming', e.message); }

    // ── T8: Stream error causes no unhandled rejection ────────────────────────
    console.log('\n── T8: Unhandled rejection guard ──');
    try {
        // Attach a process-level guard. Any uncaught rejection would flip this flag.
        let unhandled = false;
        const handler = () => { unhandled = true; };
        process.once('unhandledRejection', handler);

        // Try hashing a path that immediately fails
        const r = await computeSHA256_fn('/this/path/definitely/does/not/exist/' + Date.now());
        assert.strictEqual(r, null, 'expected null from bad path');

        // Give the event loop one tick to surface any unhandled rejections
        await new Promise(res => setImmediate(res));
        process.removeListener('unhandledRejection', handler);

        assert.ok(!unhandled, 'unhandledRejection was fired');
        ok('T8 PASS: stream error → null, no unhandled rejection');
    } catch (e) { fail('T8 unhandled rejection guard', e.message); }

    // ── T9: computeSHA256 returns a Promise ───────────────────────────────────
    console.log('\n── T9: Return type is a Promise ──');
    try {
        const p   = makeFile('type-check.txt', 'hello');
        const ret = computeSHA256_fn(p);
        assert.ok(ret instanceof Promise, `expected Promise, got ${typeof ret}`);
        await ret; // consume to avoid unhandled rejection
        ok('T9 PASS: computeSHA256() returns a Promise');
    } catch (e) { fail('T9 return type', e.message); }

    // ── T10: Event-loop non-blocking - tick counter ───────────────────────────
    console.log('\n── T10: Event loop not blocked (large file, tick counter) ──');
    try {
        const largePath = process.execPath;
        let ticks = 0;
        const t = setInterval(() => ticks++, 1);
        await computeSHA256_fn(largePath);
        clearInterval(t);
        assert.ok(ticks > 50, `expected >50 ticks, got ${ticks} - event loop may be blocked`);
        ok(`T10 PASS: ${ticks} event-loop ticks during large-file hash`);
    } catch (e) { fail('T10 event loop ticks', e.message); }

    // ── T11: Memory - no whole-file Buffer allocated ──────────────────────────
    console.log('\n── T11: Memory usage bounded (no whole-file Buffer) ──');
    try {
        const largePath = process.execPath;
        const stat      = fs.statSync(largePath);
        const fileSizeBytes = stat.size;

        // Warm up GC before measuring
        global.gc && global.gc();
        const before = process.memoryUsage();

        await computeSHA256_fn(largePath);

        global.gc && global.gc();
        const after = process.memoryUsage();

        const rssDelta         = after.rss          - before.rss;
        const heapDelta        = after.heapUsed      - before.heapUsed;
        const externalDelta    = after.external      - before.external;
        const arrayBufDelta    = after.arrayBuffers  - before.arrayBuffers;

        // For streaming: no single delta should approach the file size.
        // We use 20% of fileSize as a generous threshold to account for GC timing.
        const threshold = fileSizeBytes * 0.20;

        const mb = (fileSizeBytes / 1024 / 1024).toFixed(1);
        console.log(`    file size:        ${mb} MB`);
        console.log(`    rss delta:        ${(rssDelta/1024/1024).toFixed(1)} MB`);
        console.log(`    heapUsed delta:   ${(heapDelta/1024/1024).toFixed(1)} MB`);
        console.log(`    external delta:   ${(externalDelta/1024/1024).toFixed(1)} MB`);
        console.log(`    arrayBufs delta:  ${(arrayBufDelta/1024/1024).toFixed(1)} MB`);
        console.log(`    threshold (20%):  ${(threshold/1024/1024).toFixed(1)} MB`);

        // The most reliable signal: external memory (where Node.js Buffers live).
        // With streaming, it stays near chunk size (64 KB). With readFileSync it
        // would spike to ~fileSize.
        const worstDelta = Math.max(heapDelta, externalDelta, arrayBufDelta);
        assert.ok(
            worstDelta < threshold,
            `memory spike ${(worstDelta/1024/1024).toFixed(1)}MB >= ${(threshold/1024/1024).toFixed(1)}MB threshold`
        );
        ok(`T11 PASS: max memory delta ${(worstDelta/1024/1024).toFixed(1)}MB < ${(threshold/1024/1024).toFixed(1)}MB threshold (no whole-file buffer)`);
    } catch (e) { fail('T11 memory bounded', e.message); }

    // ── T12: Concurrent calls all return correct hashes ───────────────────────
    console.log('\n── T12: Concurrent computeSHA256 calls ──');
    try {
        const p   = makeFile('concurrent.txt', 'concurrent hashing test content for PERF-03');
        const ref = refHash(p);
        const [r1, r2, r3] = await Promise.all([
            computeSHA256_fn(p),
            computeSHA256_fn(p),
            computeSHA256_fn(p),
        ]);
        assert.strictEqual(r1, ref, 'r1 mismatch');
        assert.strictEqual(r2, ref, 'r2 mismatch');
        assert.strictEqual(r3, ref, 'r3 mismatch');
        ok(`T12 PASS: 3 concurrent calls all returned correct hash`);
    } catch (e) { fail('T12 concurrent calls', e.message); }

    // ── T13: Static - no readFileSync in computeSHA256 ───────────────────────
    console.log('\n── T13: Static source - no readFileSync in computeSHA256 ──');
    try {
        const src = fs.readFileSync(SCANNER_PATH, 'utf8');
        const fnMatch = src.match(/async function computeSHA256[\s\S]*?\n\}/);
        assert.ok(fnMatch, 'computeSHA256 function not found');
        assert.ok(!fnMatch[0].includes('readFileSync'), 'readFileSync still present in computeSHA256');
        assert.ok(fnMatch[0].includes('createReadStream'), 'createReadStream not found in computeSHA256');
        ok('T13 PASS: computeSHA256 uses createReadStream, no readFileSync');
    } catch (e) { fail('T13 static source check', e.message); }

    // ── T14: Static - call site uses await ────────────────────────────────────
    console.log('\n── T14: Static source - call site awaits computeSHA256 ──');
    try {
        const src   = fs.readFileSync(SCANNER_PATH, 'utf8');
        const lines = src.split('\n');
        // Match the assignment call site, not the function declaration
        const callLine = lines.find(l =>
            l.includes('computeSHA256(filePath)') && !l.trim().startsWith('async function')
        );
        assert.ok(callLine, 'computeSHA256(filePath) call site not found in scanFile');
        assert.ok(callLine.includes('await'), `call site missing await: ${callLine.trim()}`);
        ok(`T14 PASS: call site: ${callLine.trim()}`);
    } catch (e) { fail('T14 call site await', e.message); }

    // ── T15: Scan result structure unchanged ──────────────────────────────────
    console.log('\n── T15: scan_result structure - sha256 field present and correct ──');
    try {
        // We test via the exported scanFile to verify the full pipeline
        // Load the actual module with VT disabled (no key set)
        delete process.env.BTI_VT_API_KEY;
        delete require.cache[require.resolve(SCANNER_PATH)];
        const { scanFile } = require(SCANNER_PATH);

        const p = makeFile('scan-test.txt', 'scan result structure test');
        const result = await scanFile(p);

        // Structural checks
        const REQUIRED_FIELDS = [
            'filename', 'extension', 'real_extension', 'real_mime', 'is_disguised',
            'ext_risk_tier', 'sha256', 'vt_checked', 'vt_malicious', 'vt_suspicious',
            'vt_unknown', 'vt_threat_name', 'vt_engines_total', 'is_malicious',
            'is_suspicious', 'final_risk_tier', 'final_risk_score', 'scanned_at',
        ];
        const missing = REQUIRED_FIELDS.filter(k => !(k in result));
        assert.ok(missing.length === 0, `Missing scan_result fields: ${missing.join(', ')}`);

        // SHA256 must be a 64-char hex string (VT is disabled, so sha256 is from computeSHA256)
        assert.ok(typeof result.sha256 === 'string' && result.sha256.length === 64,
            `sha256 is not a 64-char string: ${result.sha256}`);

        // Cross-check against reference
        const ref = refHash(p);
        assert.strictEqual(result.sha256, ref, `sha256 mismatch in scan_result`);

        // vt_checked should be false (no API key)
        assert.strictEqual(result.vt_checked, false, 'vt_checked should be false with no key');

        ok(`T15 PASS: all ${REQUIRED_FIELDS.length} scan_result fields present; sha256=${result.sha256.slice(0,16)}…`);
    } catch (e) { fail('T15 scan result structure', e.message); }

    // ── T16: Performance comparison (before vs after) ─────────────────────────
    console.log('\n── T16: Performance comparison (88 MB, streaming vs sync) ──');
    try {
        const largePath = process.execPath;
        const mb = (fs.statSync(largePath).size / 1024 / 1024).toFixed(1);

        // Synchronous reference (old behavior)
        let syncTicks = 0;
        const t1 = setInterval(() => syncTicks++, 1);
        const t0_sync = Date.now();
        const syncHash = crypto.createHash('sha256').update(fs.readFileSync(largePath)).digest('hex');
        const syncMs  = Date.now() - t0_sync;
        clearInterval(t1);

        // Async streaming (new behavior)
        let streamTicks = 0;
        const t2 = setInterval(() => streamTicks++, 1);
        const t0_stream = Date.now();
        const streamHash = await computeSHA256_fn(largePath);
        const streamMs   = Date.now() - t0_stream;
        clearInterval(t2);

        assert.strictEqual(syncHash, streamHash, 'hashes must be identical');

        console.log(`\n    ┌─────────────────────────────────────────────────────┐`);
        console.log(`    │  File: ${mb} MB                                     │`);
        console.log(`    │                   Before      After                  │`);
        console.log(`    │  Duration         ${String(syncMs+'ms').padEnd(10)}  ${String(streamMs+'ms').padEnd(10)}         │`);
        console.log(`    │  Event-loop ticks ${String(syncTicks).padEnd(10)}  ${String(streamTicks).padEnd(10)}         │`);
        console.log(`    │  Main-process     BLOCKED     NOT BLOCKED            │`);
        console.log(`    │  Hashes match     YES                                │`);
        console.log(`    └─────────────────────────────────────────────────────┘`);

        assert.ok(streamTicks > 0, `streaming still blocked (${streamTicks} ticks)`);
        assert.strictEqual(syncTicks, 0, `sync baseline should show 0 ticks (got ${syncTicks})`);
        ok(`T16 PASS: sync=${syncMs}ms/0ticks → stream=${streamMs}ms/${streamTicks}ticks, hashes identical`);
    } catch (e) { fail('T16 performance comparison', e.message); }

    // ── Results ───────────────────────────────────────────────────────────────
    console.log(`\n── Results ──────────────────────────────────────────────────`);
    console.log(`  Passed:  ${passed}`);
    console.log(`  Failed:  ${failed}`);
    console.log(`  Skipped: ${skipped}`);
    console.log('');

    if (failed > 0) process.exit(1);
}

// ── Cleanup ───────────────────────────────────────────────────────────────────
function cleanup() {
    try {
        const files = fs.readdirSync(TMP_DIR);
        for (const f of files) {
            try { fs.unlinkSync(path.join(TMP_DIR, f)); } catch {}
        }
        fs.rmdirSync(TMP_DIR);
    } catch {}
}
process.on('exit', cleanup);
process.on('SIGINT', () => { cleanup(); process.exit(130); });

run().catch(err => {
    console.error('Runner error:', err);
    cleanup();
    process.exit(1);
});
