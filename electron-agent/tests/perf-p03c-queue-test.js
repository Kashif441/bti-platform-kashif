'use strict';

const assert = require('assert');
const crypto = require('crypto');
const fs     = require('fs');
const os     = require('os');
const path   = require('path');

const TMP_DIR = path.join(os.tmpdir(), 'bti-perf03c-test-' + process.pid);
fs.mkdirSync(TMP_DIR, { recursive: true });

function tmpFile(name) { return path.join(TMP_DIR, name); }

let passed = 0, failed = 0, skipped = 0;
function ok(label)        { console.log(`  ✓ ${label}`); passed++; }
function fail(label, msg) { console.error(`  ✗ ${label}\n    ${msg}`); failed++; }
function skip(label, why) { console.log(`  - ${label} [SKIPPED: ${why}]`); skipped++; }

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

// Reload the module fresh for each test
function loadQueue() {
  // Clear require cache
  const modPath = require.resolve('../scan-queue.js');
  delete require.cache[modPath];
  return require('../scan-queue.js');
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 1: Successful admission
// ─────────────────────────────────────────────────────────────────────────────
async function test01_successfulAdmission() {
  const label = 'T01 - successful admission returns admitted:true';
  try {
    const q = loadQueue();
    const qf = tmpFile('t01.jsonl');

    let processorCalled = false;
    q.initQueue({
      queueFile: qf,
      noWorkers: true,
      processor: async (job, signal) => { processorCalled = true; return 'completed'; },
    });

    const result = q.enqueueFile('/tmp/test.pdf', { fileSize: 100, fileMtime: 1000 });
    assert.strictEqual(result.admitted, true, 'admitted should be true');
    assert.ok(['MEMORY_PENDING', 'PERSISTED_PENDING'].includes(result.state),
      `state should be MEMORY_PENDING or PERSISTED_PENDING, got: ${result.state}`);

    // Confirm record on disk
    const records = q._parseAllRecords(qf);
    assert.strictEqual(records.length, 1);
    assert.strictEqual(records[0].type, 'enqueue');
    assert.strictEqual(records[0].filePath, '/tmp/test.pdf');

    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 2: Persistence failure - appendFileSync throws → admitted:false
// ─────────────────────────────────────────────────────────────────────────────
async function test02_persistenceFailure() {
  const label = 'T02 - persistence failure returns admitted:false with reason persist_failed';
  try {
    const q = loadQueue();
    // Use a directory path as the queue file so writes fail
    const badQf = TMP_DIR; // is a directory, not a file
    q.initQueue({
      queueFile: badQf,
      noWorkers: true,
      processor: async () => 'completed',
    });

    const result = q.enqueueFile('/tmp/test.pdf');
    assert.strictEqual(result.admitted, false);
    assert.strictEqual(result.reason, 'persist_failed');

    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 3: Duplicate path - second admission rejected
// ─────────────────────────────────────────────────────────────────────────────
async function test03_duplicatePath() {
  const label = 'T03 - duplicate path rejected with reason duplicate';
  try {
    const q = loadQueue();
    const qf = tmpFile('t03.jsonl');
    q.initQueue({ queueFile: qf, noWorkers: true, processor: async () => 'completed' });

    const r1 = q.enqueueFile('/tmp/dup.pdf');
    assert.strictEqual(r1.admitted, true);

    const r2 = q.enqueueFile('/tmp/dup.pdf');
    assert.strictEqual(r2.admitted, false);
    assert.strictEqual(r2.reason, 'duplicate');

    // Only one enqueue record on disk
    const records = q._parseAllRecords(qf);
    assert.strictEqual(records.filter(r => r.type === 'enqueue').length, 1);

    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 4: Two-worker concurrency limit
// ─────────────────────────────────────────────────────────────────────────────
async function test04_twoWorkerConcurrencyLimit() {
  const label = 'T04 - at most 2 workers run concurrently';
  try {
    const q = loadQueue();
    const qf = tmpFile('t04.jsonl');
    q._setTestConfig({ MAX_SCAN_WORKERS: 2, MAX_MEMORY_QUEUE: 50 });

    let concurrent = 0;
    let maxConcurrent = 0;

    q.initQueue({
      queueFile: qf,
      processor: async (job, signal) => {
        concurrent++;
        if (concurrent > maxConcurrent) maxConcurrent = concurrent;
        await sleep(40);   // hold the slot briefly so overlap is observable
        concurrent--;
        return 'completed';
      },
    });

    q.enqueueFile('/a.pdf');
    q.enqueueFile('/b.pdf');
    q.enqueueFile('/c.pdf');

    await q.closeQueue();

    assert.ok(maxConcurrent <= 2, `max concurrent workers was ${maxConcurrent}, expected ≤ 2`);
    assert.ok(maxConcurrent >= 1, 'at least 1 worker should have run');

    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 5: In-memory capacity limit - 51st job goes PERSISTED_PENDING
// ─────────────────────────────────────────────────────────────────────────────
async function test05_inMemoryCapacityLimit() {
  const label = 'T05 - 51st job overflows to PERSISTED_PENDING';
  try {
    const q = loadQueue();
    const qf = tmpFile('t05.jsonl');
    q._setTestConfig({ MAX_MEMORY_QUEUE: 50 });

    q.initQueue({ queueFile: qf, noWorkers: true, processor: async () => 'completed' });

    let lastState;
    for (let i = 0; i < 51; i++) {
      const r = q.enqueueFile(`/file${i}.pdf`);
      assert.strictEqual(r.admitted, true, `job ${i} should be admitted`);
      lastState = r.state;
    }

    assert.strictEqual(lastState, 'PERSISTED_PENDING',
      `51st job should be PERSISTED_PENDING, got ${lastState}`);

    const stats = q.queueStats();
    assert.ok(stats.memoryPending <= 50, `memQueue should be ≤ 50, got ${stats.memoryPending}`);

    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 6: Persisted overflow loading - after workers drain mem, disk jobs load
// ─────────────────────────────────────────────────────────────────────────────
async function test06_persistedOverflowLoading() {
  const label = 'T06 - disk overflow jobs load into memory when workers drain';
  try {
    const q = loadQueue();
    const qf = tmpFile('t06.jsonl');
    // MAX_MEMORY_QUEUE=1 so /a goes to mem, /b overflows to disk
    q._setTestConfig({ MAX_MEMORY_QUEUE: 1 });

    const processed = [];
    q.initQueue({
      queueFile: qf,
      processor: async (job, signal) => {
        await sleep(10);
        processed.push(job.filePath);
        return 'completed';
      },
    });

    q.enqueueFile('/a.pdf');  // MEMORY_PENDING
    q.enqueueFile('/b.pdf');  // PERSISTED_PENDING (disk overflow)

    // Let workers run naturally: /a finishes (10ms), _maybeLoadFromDisk promotes /b,
    // /b finishes (10ms), plus margin. closeQueue is called AFTER, not before.
    await sleep(150);

    const result = await q.closeQueue();

    assert.ok(processed.includes('/a.pdf'), '/a.pdf should have been processed');
    assert.ok(processed.includes('/b.pdf'), '/b.pdf should have been processed from disk');
    assert.strictEqual(result.outcome, 'DRAINED', 'queue should be fully drained');
    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 7: Restart recovery - reinit re-loads surviving enqueue records
// ─────────────────────────────────────────────────────────────────────────────
async function test07_restartRecovery() {
  const label = 'T07 - restart re-loads PERSISTED_PENDING jobs without duplicates';
  try {
    const qf = tmpFile('t07.jsonl');

    // Write two enqueue + one done record manually
    const j1 = { jobId: 'J1', filePath: '/a.pdf', fileSize: 0, fileMtime: 0, enqueuedAt: 1, origin: 't' };
    const j2 = { jobId: 'J2', filePath: '/b.pdf', fileSize: 0, fileMtime: 0, enqueuedAt: 2, origin: 't' };
    fs.writeFileSync(qf,
      JSON.stringify({ type: 'enqueue', ...j1 }) + '\n' +
      JSON.stringify({ type: 'enqueue', ...j2 }) + '\n' +
      JSON.stringify({ type: 'done', jobId: 'J1', completedAt: 3, outcome: 'completed' }) + '\n',
      'utf8');

    const q = loadQueue();
    q.initQueue({ queueFile: qf, noWorkers: true, processor: async () => 'completed' });

    const diskJobs = q._loadFromDisk();
    // J1 has a done record so should be absent; J2 should be present
    assert.strictEqual(diskJobs.length, 1);
    assert.strictEqual(diskJobs[0].jobId, 'J2');

    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 8: Truncated final JSONL record - skipped without throwing
// ─────────────────────────────────────────────────────────────────────────────
async function test08_truncatedFinalRecord() {
  const label = 'T08 - truncated final JSONL record is skipped, prior records parsed';
  try {
    const qf = tmpFile('t08.jsonl');
    const j1 = { jobId: 'J1', filePath: '/a.pdf', fileSize: 0, fileMtime: 0, enqueuedAt: 1, origin: 't' };
    // Write good record + truncated record
    fs.writeFileSync(qf,
      JSON.stringify({ type: 'enqueue', ...j1 }) + '\n' +
      '{"type":"enqueue","jobId":"J2","filePath":"/b.pdf","truncated',  // no closing
      'utf8');

    const q = loadQueue();
    const records = q._parseAllRecords(qf);
    assert.strictEqual(records.length, 1, 'Only the complete record should parse');
    assert.strictEqual(records[0].jobId, 'J1');

    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 9: Multibyte Unicode paths across chunk boundaries
// ─────────────────────────────────────────────────────────────────────────────
async function test09_multibyteUnicode() {
  const label = 'T09 - multibyte Unicode path recovered intact across chunk boundary';
  try {
    const qf = tmpFile('t09.jsonl');
    const q = loadQueue();

    // '文' = 0xE6 0x96 0x87 (3 bytes)
    const prefix  = '{"type":"enqueue","jobId":"J1","filePath":"/tmp/';  // 48 bytes
    const suffix  = '.pdf","fileSize":0,"fileMtime":0,"enqueuedAt":1,"origin":"t"}';
    const enqBuf = Buffer.concat([
      Buffer.from(prefix, 'utf8'),
      Buffer.from([0xE6, 0x96, 0x87]),   // '文'
      Buffer.from(suffix + '\n', 'utf8'),
    ]);
    fs.writeFileSync(qf, enqBuf);

    // Set INITIAL_READ so the boundary cuts in the middle of '文'
    // prefix = 48 bytes, then 0xE6 is byte 48 → set INITIAL_READ=49
    q._setTestConfig({ INITIAL_READ: 49, EXTEND_READ: 200 });
    q.initQueue({ queueFile: qf, noWorkers: true, processor: async () => 'completed' });

    const records = q._parseAllRecords(qf);
    assert.strictEqual(records.length, 1, 'Should parse 1 record');
    assert.ok(records[0].filePath.includes('文'),
      `filePath should contain '文', got: ${records[0].filePath}`);

    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 10: Compaction preserves unresolved jobs
// ─────────────────────────────────────────────────────────────────────────────
async function test10_compactionPreservesUnresolved() {
  const label = 'T10 - compaction keeps unresolved, removes completed jobs';
  try {
    const qf = tmpFile('t10.jsonl');
    const j1 = { jobId: 'J1', filePath: '/a.pdf', fileSize: 0, fileMtime: 0, enqueuedAt: 1, origin: 't' };
    const j2 = { jobId: 'J2', filePath: '/b.pdf', fileSize: 0, fileMtime: 0, enqueuedAt: 2, origin: 't' };
    fs.writeFileSync(qf,
      JSON.stringify({ type: 'enqueue', ...j1 }) + '\n' +
      JSON.stringify({ type: 'enqueue', ...j2 }) + '\n' +
      JSON.stringify({ type: 'done', jobId: 'J1', completedAt: 3, outcome: 'completed' }) + '\n',
      'utf8');

    const q = loadQueue();
    q.initQueue({ queueFile: qf, noWorkers: true, processor: async () => 'completed' });
    q._compact();

    const after    = q._parseAllRecords(qf);
    const jobRecs  = after.filter(r => r.type === 'enqueue' || r.type === 'done');
    const sentinel = after.find(r => r.type === 'compact_complete');
    const jobIds   = after.map(r => r.jobId);
    assert.ok(!jobIds.includes('J1'), 'J1 (completed) should be removed');
    assert.ok(jobIds.includes('J2'),  'J2 (pending) should be kept');
    assert.ok(sentinel, 'compact_complete sentinel should be present');
    assert.strictEqual(jobRecs.length, 1, 'exactly 1 job record (J2) should remain');

    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 11: Worker exception - activeScanCount and pendingPaths cleaned up
// ─────────────────────────────────────────────────────────────────────────────
async function test11_workerExceptionCleanup() {
  const label = 'T11 - worker exception cleans up activeScanCount and pendingPaths';
  try {
    const q = loadQueue();
    const qf = tmpFile('t11.jsonl');

    q.initQueue({
      queueFile: qf,
      processor: async (job, signal) => {
        throw new Error('simulated processor error');
      },
    });

    q.enqueueFile('/crash.pdf');
    await q.closeQueue();

    const stats = q.queueStats();
    assert.strictEqual(stats.activeScanCount, 0, 'activeScanCount should be 0 after exception');
    assert.strictEqual(stats.totalTracked, 0, 'pendingPaths should be cleared after exception');

    // done record with outcome:error should be on disk
    const records = q._parseAllRecords(qf);
    const done = records.find(r => r.type === 'done');
    assert.ok(done, 'done record should exist');
    assert.strictEqual(done.outcome, 'error');

    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 12: Shutdown with pending overflow → PERSISTED_FOR_RESTART
// ─────────────────────────────────────────────────────────────────────────────
async function test12_shutdownWithPendingOverflow() {
  const label = 'T12 - closeQueue returns PERSISTED_FOR_RESTART when disk has jobs';
  try {
    const q = loadQueue();
    const qf = tmpFile('t12.jsonl');
    q._setTestConfig({ MAX_MEMORY_QUEUE: 1 });

    // Block the processor so the second job never gets processed
    const latch = [];
    q.initQueue({
      queueFile: qf,
      processor: async (job, signal) => {
        await new Promise(resolve => latch.push(resolve));
        return 'completed';
      },
    });

    q.enqueueFile('/a.pdf');  // goes to memory
    q.enqueueFile('/b.pdf');  // goes to disk (overflow)

    await sleep(30);  // let worker pick up /a

    // Close - /a is active, /b is on disk
    const closePromise = q.closeQueue();

    // Release /a
    if (latch.length > 0) latch.shift()();

    const result = await closePromise;
    assert.strictEqual(result.outcome, 'PERSISTED_FOR_RESTART');

    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 13: DELIVERY_UNKNOWN jobs excluded from automatic recovery
// ─────────────────────────────────────────────────────────────────────────────
async function test13_deliveryUnknownNotRetried() {
  const label = 'T13 - DELIVERY_UNKNOWN done record prevents job from re-loading on restart';
  try {
    const qf = tmpFile('t13.jsonl');
    const j1 = { jobId: 'J1', filePath: '/a.pdf', fileSize: 0, fileMtime: 0, enqueuedAt: 1, origin: 't' };
    // Write enqueue + done with delivery_unknown outcome
    fs.writeFileSync(qf,
      JSON.stringify({ type: 'enqueue', ...j1 }) + '\n' +
      JSON.stringify({ type: 'done', jobId: 'J1', completedAt: 2, outcome: 'delivery_unknown' }) + '\n',
      'utf8');

    const q = loadQueue();
    q.initQueue({ queueFile: qf, noWorkers: true, processor: async () => 'completed' });

    const diskJobs = q._loadFromDisk();
    assert.strictEqual(diskJobs.length, 0,
      'DELIVERY_UNKNOWN job should NOT be loaded on restart');

    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 14: Queue closure wakes blocked workers
// ─────────────────────────────────────────────────────────────────────────────
async function test14_closureWakesBlockedWorkers() {
  const label = 'T14 - closeQueue resolves even when workers are idle (no deadlock)';
  try {
    const q = loadQueue();
    const qf = tmpFile('t14.jsonl');

    q.initQueue({
      queueFile: qf,
      processor: async (job, signal) => 'completed',
    });

    // No jobs - both workers are blocked on _waitForNotification
    const start = Date.now();
    const result = await q.closeQueue();
    const elapsed = Date.now() - start;

    assert.ok(elapsed < 1000, `closeQueue should return quickly, took ${elapsed}ms`);
    assert.strictEqual(result.outcome, 'DRAINED');

    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 15: Repeated recovery without duplicate loading
// ─────────────────────────────────────────────────────────────────────────────
async function test15_repeatedRecoveryNoDuplicates() {
  const label = 'T15 - calling _loadFromDisk twice returns same jobs, no duplicates';
  try {
    const qf = tmpFile('t15.jsonl');
    const j1 = { jobId: 'J1', filePath: '/a.pdf', fileSize: 0, fileMtime: 0, enqueuedAt: 1, origin: 't' };
    const j2 = { jobId: 'J2', filePath: '/b.pdf', fileSize: 0, fileMtime: 0, enqueuedAt: 2, origin: 't' };
    fs.writeFileSync(qf,
      JSON.stringify({ type: 'enqueue', ...j1 }) + '\n' +
      JSON.stringify({ type: 'enqueue', ...j2 }) + '\n',
      'utf8');

    const q = loadQueue();
    q.initQueue({ queueFile: qf, noWorkers: true, processor: async () => 'completed' });

    const first  = q._loadFromDisk();
    const second = q._loadFromDisk();

    assert.strictEqual(first.length, 2, 'first load: 2 jobs');
    assert.strictEqual(second.length, 2, 'second load: 2 jobs (no duplicates from double call)');
    // Job IDs should match, not doubled
    const ids1 = first.map(j => j.jobId).sort();
    const ids2 = second.map(j => j.jobId).sort();
    assert.deepStrictEqual(ids1, ids2);

    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 16: Partial .new, valid queue file → .new discarded, queue intact
// ─────────────────────────────────────────────────────────────────────────────
async function test16_partialNewDiscarded() {
  const label = 'T16 - truncated .new discarded, valid queue file preserved';
  try {
    const qf  = tmpFile('t16.jsonl');
    const newf = qf + '.new';
    const j1 = { jobId: 'J1', filePath: '/a.pdf', fileSize: 0, fileMtime: 0, enqueuedAt: 1, origin: 't' };

    // Write a valid queue file
    fs.writeFileSync(qf, JSON.stringify({ type: 'enqueue', ...j1 }) + '\n', 'utf8');
    // Write a truncated .new (no sentinel - simulates crash mid-writeFileSync)
    fs.writeFileSync(newf, '{"type":"enqueue","jobId":"J2","filePath":"/b.pdf","truncated', 'utf8');

    const q = loadQueue();
    q.initQueue({ queueFile: qf, noWorkers: true, processor: async () => 'completed' });

    // .new should have been discarded; original queue file should still be there
    assert.ok(!fs.existsSync(newf), '.new should be deleted after invalid validation');
    assert.ok(fs.existsSync(qf), 'original queue file should still exist');

    const diskJobs = q._loadFromDisk();
    assert.strictEqual(diskJobs.length, 1, 'J1 from original queue file should be loaded');
    assert.strictEqual(diskJobs[0].jobId, 'J1');

    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 17: Valid .new, intact queue file → .new promoted
// ─────────────────────────────────────────────────────────────────────────────
async function test17_validNewPromoted() {
  const label = 'T17 - valid .new (sentinel present) promoted over existing queue file';
  try {
    const qf  = tmpFile('t17.jsonl');
    const newf = qf + '.new';
    const bakf = qf + '.bak';
    const j1 = { jobId: 'J1', filePath: '/a.pdf', fileSize: 0, fileMtime: 0, enqueuedAt: 1, origin: 't' };
    const j2 = { jobId: 'J2', filePath: '/b.pdf', fileSize: 0, fileMtime: 0, enqueuedAt: 2, origin: 't' };

    // Existing canonical queue file with J1
    fs.writeFileSync(qf, JSON.stringify({ type: 'enqueue', ...j1 }) + '\n', 'utf8');

    // Valid .new with J2 + sentinel (simulates completed-but-not-swapped compaction)
    fs.writeFileSync(newf,
      JSON.stringify({ type: 'enqueue', ...j2 }) + '\n' +
      JSON.stringify({ type: 'compact_complete', timestamp: Date.now() }) + '\n',
      'utf8');

    const q = loadQueue();
    q.initQueue({ queueFile: qf, noWorkers: true, processor: async () => 'completed' });

    // .new should be promoted to _queueFile; original becomes .bak then deleted
    assert.ok(!fs.existsSync(newf), '.new should be gone after promotion');
    assert.ok(!fs.existsSync(bakf), '.bak should be cleaned up after promotion');
    assert.ok(fs.existsSync(qf), 'canonical queue file should exist');

    const diskJobs = q._loadFromDisk();
    // Only J2 should remain (from the promoted .new); sentinel is not a job
    assert.strictEqual(diskJobs.length, 1, 'promoted .new: 1 job expected');
    assert.strictEqual(diskJobs[0].jobId, 'J2');

    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 18: .bak present, queue file absent → .bak restored
// ─────────────────────────────────────────────────────────────────────────────
async function test18_bakRestoredWhenQueueMissing() {
  const label = 'T18 - .bak restored when queue file is absent and no .new';
  try {
    const qf  = tmpFile('t18.jsonl');
    const bakf = qf + '.bak';
    const j1 = { jobId: 'J1', filePath: '/a.pdf', fileSize: 0, fileMtime: 0, enqueuedAt: 1, origin: 't' };

    // Only .bak exists - simulates crash after rename(_queueFile → .bak) but before rename(.new → _queueFile)
    // In that case .new would exist too, but here we test the orphan .bak fallback (no .new)
    fs.writeFileSync(bakf, JSON.stringify({ type: 'enqueue', ...j1 }) + '\n', 'utf8');
    // No _queueFile, no .new

    const q = loadQueue();
    q.initQueue({ queueFile: qf, noWorkers: true, processor: async () => 'completed' });

    // .bak should have been renamed to _queueFile
    assert.ok(fs.existsSync(qf), 'queue file should be restored from .bak');
    assert.ok(!fs.existsSync(bakf), '.bak should be gone after restoration');

    const diskJobs = q._loadFromDisk();
    assert.strictEqual(diskJobs.length, 1);
    assert.strictEqual(diskJobs[0].jobId, 'J1');

    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 19: Corrupt .new, valid queue file → .new discarded, queue intact
// ─────────────────────────────────────────────────────────────────────────────
async function test19_corruptNewDiscarded() {
  const label = 'T19 - corrupt .new (no sentinel) discarded, valid queue file preserved';
  try {
    const qf  = tmpFile('t19.jsonl');
    const newf = qf + '.new';
    const j1 = { jobId: 'J1', filePath: '/a.pdf', fileSize: 0, fileMtime: 0, enqueuedAt: 1, origin: 't' };

    fs.writeFileSync(qf, JSON.stringify({ type: 'enqueue', ...j1 }) + '\n', 'utf8');
    // .new with valid JSON lines but NO sentinel (last line is not compact_complete)
    const j2 = { jobId: 'J2', filePath: '/b.pdf', fileSize: 0, fileMtime: 0, enqueuedAt: 2, origin: 't' };
    fs.writeFileSync(newf, JSON.stringify({ type: 'enqueue', ...j2 }) + '\n', 'utf8');

    const q = loadQueue();
    q.initQueue({ queueFile: qf, noWorkers: true, processor: async () => 'completed' });

    assert.ok(!fs.existsSync(newf), '.new without sentinel should be discarded');
    assert.ok(fs.existsSync(qf), 'original queue file should be intact');

    const diskJobs = q._loadFromDisk();
    assert.strictEqual(diskJobs.length, 1);
    assert.strictEqual(diskJobs[0].jobId, 'J1', 'original J1 should be preserved');

    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 20: Processor succeeds, done record fails → persistErrors=1
// ─────────────────────────────────────────────────────────────────────────────
async function test20_processorSucceedsDoneRecordFails() {
  const label = 'T20 - processor success + done record failure → persistErrors=1, job unresolved';
  try {
    const q = loadQueue();
    const qf = tmpFile('t20.jsonl');
    q._setTestConfig({ failDoneRecords: true });

    q.initQueue({
      queueFile: qf,
      processor: async (job, signal) => 'completed',
    });

    q.enqueueFile('/a.pdf');
    await q.closeQueue();

    const stats = q.queueStats();
    assert.strictEqual(stats.persistErrors, 1,
      `persistErrors should be 1, got ${stats.persistErrors}`);

    // Job has no done record on disk → still unresolved → PERSISTED_FOR_RESTART
    const diskJobs = q._loadFromDisk();
    assert.strictEqual(diskJobs.length, 1, 'job should still be unresolved on disk');
    assert.strictEqual(diskJobs[0].filePath, '/a.pdf');

    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 21: Done records fail for all jobs → all jobs remain unresolved
// ─────────────────────────────────────────────────────────────────────────────
async function test21_allDoneRecordsFail() {
  const label = 'T21 - all done record writes fail → all jobs unresolved after drain';
  try {
    const q = loadQueue();
    const qf = tmpFile('t21.jsonl');
    q._setTestConfig({ failDoneRecords: true });

    q.initQueue({
      queueFile: qf,
      processor: async (job, signal) => 'completed',
    });

    q.enqueueFile('/a.pdf');
    q.enqueueFile('/b.pdf');
    q.enqueueFile('/c.pdf');

    await q.closeQueue();

    const stats = q.queueStats();
    assert.strictEqual(stats.persistErrors, 3,
      `persistErrors should be 3, got ${stats.persistErrors}`);

    const diskJobs = q._loadFromDisk();
    assert.strictEqual(diskJobs.length, 3, 'all 3 jobs should remain unresolved on disk');

    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 22: DELIVERY_UNKNOWN audit preserved through compaction; not retried
// ─────────────────────────────────────────────────────────────────────────────
async function test22_deliveryUnknownAuditPreservedInCompaction() {
  const label = 'T22 - DU job preserved as audit record in compact file; not re-queued on restart';
  try {
    const qf = tmpFile('t22.jsonl');
    const j1 = { jobId: 'J1', filePath: '/a.pdf', fileSize: 0, fileMtime: 0, enqueuedAt: 1, origin: 't' };
    const j2 = { jobId: 'J2', filePath: '/b.pdf', fileSize: 0, fileMtime: 0, enqueuedAt: 2, origin: 't' };

    // J1 → delivery_unknown; J2 → still pending
    fs.writeFileSync(qf,
      JSON.stringify({ type: 'enqueue', ...j1 }) + '\n' +
      JSON.stringify({ type: 'enqueue', ...j2 }) + '\n' +
      JSON.stringify({ type: 'done', jobId: 'J1', completedAt: 3, outcome: 'delivery_unknown' }) + '\n',
      'utf8');

    const q = loadQueue();
    q.initQueue({ queueFile: qf, noWorkers: true, processor: async () => 'completed' });
    q._compact();

    const records = q._parseAllRecords(qf);

    // J1's enqueue AND done(delivery_unknown) records should be in compact file
    const j1Enqueue = records.find(r => r.type === 'enqueue' && r.jobId === 'J1');
    const j1Done    = records.find(r => r.type === 'done'    && r.jobId === 'J1');
    assert.ok(j1Enqueue, 'DU job enqueue should be preserved as audit record');
    assert.ok(j1Done,    'DU job done record should be preserved as audit record');
    assert.strictEqual(j1Done.outcome, 'delivery_unknown');

    // J2 pending enqueue should still be there
    const j2Enqueue = records.find(r => r.type === 'enqueue' && r.jobId === 'J2');
    assert.ok(j2Enqueue, 'pending J2 should still be in compact file');

    // Sentinel should be present
    const sentinel = records.find(r => r.type === 'compact_complete');
    assert.ok(sentinel, 'compact_complete sentinel should be present');

    // Restart: DU job should NOT be loaded for reprocessing
    const diskJobs = q._loadFromDisk();
    const j1InPending = diskJobs.find(j => j.jobId === 'J1');
    assert.ok(!j1InPending, 'DU job should NOT be in pending list after restart');
    assert.strictEqual(diskJobs.length, 1, 'only J2 should be pending after restart');

    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 23: MAX_TOTAL_JOBS bound enforced including disk overflow
// ─────────────────────────────────────────────────────────────────────────────
async function test23_maxTotalJobsBoundEnforced() {
  const label = 'T23 - MAX_TOTAL_JOBS=3 rejects 4th enqueue with capacity_exceeded';
  try {
    const q = loadQueue();
    const qf = tmpFile('t23.jsonl');
    q._setTestConfig({ MAX_TOTAL_JOBS: 3, MAX_MEMORY_QUEUE: 2 });

    q.initQueue({ queueFile: qf, noWorkers: true, processor: async () => 'completed' });

    const r1 = q.enqueueFile('/a.pdf');
    const r2 = q.enqueueFile('/b.pdf');
    const r3 = q.enqueueFile('/c.pdf');
    const r4 = q.enqueueFile('/d.pdf');  // should be rejected

    assert.strictEqual(r1.admitted, true, '/a.pdf should be admitted');
    assert.strictEqual(r2.admitted, true, '/b.pdf should be admitted');
    assert.strictEqual(r3.admitted, true, '/c.pdf should be admitted');
    assert.strictEqual(r4.admitted, false, '/d.pdf should be rejected');
    assert.strictEqual(r4.reason, 'capacity_exceeded',
      `reason should be capacity_exceeded, got: ${r4.reason}`);

    // totalTracked should be exactly 3
    const stats = q.queueStats();
    assert.strictEqual(stats.totalTracked, 3, `totalTracked should be 3, got ${stats.totalTracked}`);

    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 24: Rejected admissions write no enqueue record to disk
// ─────────────────────────────────────────────────────────────────────────────
async function test24_rejectedAdmissionWritesNoRecord() {
  const label = 'T24 - rejected admission (capacity_exceeded) writes no enqueue record';
  try {
    const q = loadQueue();
    const qf = tmpFile('t24.jsonl');
    q._setTestConfig({ MAX_TOTAL_JOBS: 1 });

    q.initQueue({ queueFile: qf, noWorkers: true, processor: async () => 'completed' });

    q.enqueueFile('/a.pdf');         // admitted - 1 record
    q.enqueueFile('/b.pdf');         // rejected capacity_exceeded

    const records = q._parseAllRecords(qf);
    const enqueues = records.filter(r => r.type === 'enqueue');
    assert.strictEqual(enqueues.length, 1, 'only 1 enqueue record should exist on disk');
    assert.strictEqual(enqueues[0].filePath, '/a.pdf');

    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 25: End-to-end restart recovery across fresh module instance
// ─────────────────────────────────────────────────────────────────────────────
async function test25_endToEndRestartRecovery() {
  const label = 'T25 - fresh module instance recovers exactly the unresolved jobs';
  try {
    const qf = tmpFile('t25.jsonl');

    // "First process": enqueue 3, process 2, leave 1 unresolved
    {
      const q = loadQueue();
      let count = 0;
      q.initQueue({
        queueFile: qf,
        processor: async (job, signal) => {
          if (job.filePath === '/c.pdf') {
            // Simulate a crash - don't return, don't throw, just hang for a bit.
            // In this test we stop the queue before this can complete, so
            // we write the enqueue record but don't process it.
            await sleep(100000);
          }
          count++;
          return 'completed';
        },
      });

      q.enqueueFile('/a.pdf');
      q.enqueueFile('/b.pdf');
      await sleep(80);  // let /a and /b process

      // Write /c.pdf directly as PERSISTED_PENDING (don't allow workers to pick it up)
      // We do this by calling enqueueFile after closeQueue
    }

    // Fresh module instance
    {
      const qf2 = tmpFile('t25.jsonl');
      // Write 3 enqueue records + 2 done records manually
      const j1 = { jobId: 'J1', filePath: '/a.pdf', fileSize: 0, fileMtime: 0, enqueuedAt: 1, origin: 't' };
      const j2 = { jobId: 'J2', filePath: '/b.pdf', fileSize: 0, fileMtime: 0, enqueuedAt: 2, origin: 't' };
      const j3 = { jobId: 'J3', filePath: '/c.pdf', fileSize: 0, fileMtime: 0, enqueuedAt: 3, origin: 't' };
      fs.writeFileSync(qf2,
        JSON.stringify({ type: 'enqueue', ...j1 }) + '\n' +
        JSON.stringify({ type: 'enqueue', ...j2 }) + '\n' +
        JSON.stringify({ type: 'enqueue', ...j3 }) + '\n' +
        JSON.stringify({ type: 'done', jobId: 'J1', completedAt: 4, outcome: 'completed' }) + '\n' +
        JSON.stringify({ type: 'done', jobId: 'J2', completedAt: 5, outcome: 'completed' }) + '\n',
        'utf8');

      const q2 = loadQueue();
      const recovered = [];
      q2.initQueue({
        queueFile: qf2,
        processor: async (job, signal) => {
          recovered.push(job.filePath);
          return 'completed';
        },
      });

      await q2.closeQueue();

      assert.strictEqual(recovered.length, 1, 'only 1 job should be recovered on restart');
      assert.strictEqual(recovered[0], '/c.pdf', 'recovered job should be /c.pdf');
    }

    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 26: Malformed middle JSONL record - valid records before and after parsed
// ─────────────────────────────────────────────────────────────────────────────
async function test26_malformedMiddleRecordPreservesOthers() {
  const label = 'T26 - malformed middle JSONL record is skipped; valid records before and after parsed';
  try {
    const qf = tmpFile('t26.jsonl');
    const j1 = { jobId: 'J1', filePath: '/a.pdf', fileSize: 0, fileMtime: 0, enqueuedAt: 1, origin: 't' };
    const j3 = { jobId: 'J3', filePath: '/c.pdf', fileSize: 0, fileMtime: 0, enqueuedAt: 3, origin: 't' };

    fs.writeFileSync(qf,
      JSON.stringify({ type: 'enqueue', ...j1 }) + '\n' +
      '{this is not valid JSON at all}\n' +
      JSON.stringify({ type: 'enqueue', ...j3 }) + '\n',
      'utf8');

    const q = loadQueue();
    const records = q._parseAllRecords(qf);

    assert.strictEqual(records.length, 2, 'should parse 2 valid records, skipping corrupt line');
    assert.ok(records.find(r => r.jobId === 'J1'), 'J1 should be parsed');
    assert.ok(records.find(r => r.jobId === 'J3'), 'J3 should be parsed');

    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 27: totalTracked reflects ALL disk paths after restart (FIX 1)
// ─────────────────────────────────────────────────────────────────────────────
async function test27_totalTrackedCoversAllDiskPaths() {
  const label = 'T27 - totalTracked reflects ALL disk paths after restart, not just memory-promoted';
  try {
    const qf = tmpFile('t27.jsonl');

    // Write 5 unresolved enqueue records with no done records
    let content = '';
    for (let i = 1; i <= 5; i++) {
      const job = { jobId: `J${i}`, filePath: `/file${i}.pdf`, fileSize: 0, fileMtime: 0, enqueuedAt: i, origin: 't' };
      content += JSON.stringify({ type: 'enqueue', ...job }) + '\n';
    }
    fs.writeFileSync(qf, content, 'utf8');

    // Restart with MAX_MEMORY_QUEUE=2 so only 2 of the 5 are promoted to memory
    const q = loadQueue();
    q._setTestConfig({ MAX_MEMORY_QUEUE: 2, MAX_TOTAL_JOBS: 500 });
    q.initQueue({ queueFile: qf, noWorkers: true, processor: async () => 'completed' });

    const stats = q.queueStats();
    assert.strictEqual(stats.totalTracked, 5,
      `totalTracked should be 5 (all disk paths), got ${stats.totalTracked}`);
    assert.ok(stats.memoryPending <= 2,
      `memoryPending should be ≤ 2 (MAX_MEMORY_QUEUE), got ${stats.memoryPending}`);

    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 28: New admission rejected when totalTracked >= MAX_TOTAL_JOBS after restart (FIX 1)
// ─────────────────────────────────────────────────────────────────────────────
async function test28_admissionRejectedWhenAtCapacityAfterRestart() {
  const label = 'T28 - new admission rejected (capacity_exceeded) when disk already fills MAX_TOTAL_JOBS';
  try {
    const qf = tmpFile('t28.jsonl');

    // Write 3 unresolved jobs - which is exactly MAX_TOTAL_JOBS for this test
    let content = '';
    for (let i = 1; i <= 3; i++) {
      const job = { jobId: `J${i}`, filePath: `/file${i}.pdf`, fileSize: 0, fileMtime: 0, enqueuedAt: i, origin: 't' };
      content += JSON.stringify({ type: 'enqueue', ...job }) + '\n';
    }
    fs.writeFileSync(qf, content, 'utf8');

    const q = loadQueue();
    q._setTestConfig({ MAX_TOTAL_JOBS: 3, MAX_MEMORY_QUEUE: 2 });
    q.initQueue({ queueFile: qf, noWorkers: true, processor: async () => 'completed' });

    // All 3 slots are taken by disk jobs - a new admission must be rejected
    const r = q.enqueueFile('/newfile.pdf');
    assert.strictEqual(r.admitted, false, 'new job should be rejected');
    assert.strictEqual(r.reason, 'capacity_exceeded',
      `reason should be capacity_exceeded, got: ${r.reason}`);

    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 29: Disk-only path rejected as duplicate after restart (FIX 1)
// ─────────────────────────────────────────────────────────────────────────────
async function test29_diskOnlyPathRejectedAsDuplicate() {
  const label = 'T29 - disk-only path (beyond MAX_MEMORY_QUEUE) rejected as duplicate after restart';
  try {
    const qf = tmpFile('t29.jsonl');

    // Write 3 unresolved jobs - with MAX_MEMORY_QUEUE=1, jobs 2 and 3 are disk-only
    const paths = ['/alpha.pdf', '/beta.pdf', '/gamma.pdf'];
    let content = '';
    for (let i = 0; i < paths.length; i++) {
      const job = { jobId: `J${i+1}`, filePath: paths[i], fileSize: 0, fileMtime: 0, enqueuedAt: i+1, origin: 't' };
      content += JSON.stringify({ type: 'enqueue', ...job }) + '\n';
    }
    fs.writeFileSync(qf, content, 'utf8');

    const q = loadQueue();
    q._setTestConfig({ MAX_MEMORY_QUEUE: 1, MAX_TOTAL_JOBS: 500 });
    q.initQueue({ queueFile: qf, noWorkers: true, processor: async () => 'completed' });

    const stats = q.queueStats();
    assert.strictEqual(stats.totalTracked, 3, 'all 3 paths should be tracked');
    assert.strictEqual(stats.memoryPending, 1, 'only 1 path promoted to memory');

    // /beta.pdf and /gamma.pdf are disk-only - trying to re-enqueue should fail as duplicate
    const r1 = q.enqueueFile('/beta.pdf');
    assert.strictEqual(r1.admitted, false, '/beta.pdf should be rejected as duplicate');
    assert.strictEqual(r1.reason, 'duplicate');

    const r2 = q.enqueueFile('/gamma.pdf');
    assert.strictEqual(r2.admitted, false, '/gamma.pdf should be rejected as duplicate');
    assert.strictEqual(r2.reason, 'duplicate');

    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 30: Completing one job releases exactly one capacity slot (FIX 1)
// ─────────────────────────────────────────────────────────────────────────────
async function test30_completingJobReleasesOneSlot() {
  const label = 'T30 - completing one job releases exactly one capacity slot';
  try {
    const q = loadQueue();
    const qf = tmpFile('t30.jsonl');
    q._setTestConfig({ MAX_TOTAL_JOBS: 2, MAX_MEMORY_QUEUE: 10 });

    // Enqueue 2 jobs - fills capacity
    const processed = [];
    q.initQueue({
      queueFile: qf,
      processor: async (job, signal) => {
        await sleep(20);
        processed.push(job.filePath);
        return 'completed';
      },
    });

    q.enqueueFile('/x.pdf');
    q.enqueueFile('/y.pdf');

    const rFull = q.enqueueFile('/z.pdf');
    assert.strictEqual(rFull.admitted, false, '/z.pdf rejected when at capacity');
    assert.strictEqual(rFull.reason, 'capacity_exceeded');

    // Let one job complete
    await sleep(60);

    // Now exactly one slot is free
    const stats = q.queueStats();
    assert.ok(stats.totalTracked < 2, `totalTracked should be < 2, got ${stats.totalTracked}`);

    const rNew = q.enqueueFile('/z.pdf');
    assert.strictEqual(rNew.admitted, true, '/z.pdf should be admitted after a slot freed');

    await q.closeQueue();
    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 31: Memory queue stays bounded by MAX_MEMORY_QUEUE during restart recovery (FIX 1)
// ─────────────────────────────────────────────────────────────────────────────
async function test31_memQueueBoundedDuringRestartRecovery() {
  const label = 'T31 - memQueue never exceeds MAX_MEMORY_QUEUE during restart recovery';
  try {
    const qf = tmpFile('t31.jsonl');

    // Write 10 unresolved jobs to disk
    let content = '';
    for (let i = 1; i <= 10; i++) {
      const job = { jobId: `J${i}`, filePath: `/f${i}.pdf`, fileSize: 0, fileMtime: 0, enqueuedAt: i, origin: 't' };
      content += JSON.stringify({ type: 'enqueue', ...job }) + '\n';
    }
    fs.writeFileSync(qf, content, 'utf8');

    const q = loadQueue();
    q._setTestConfig({ MAX_MEMORY_QUEUE: 3, MAX_TOTAL_JOBS: 500 });
    q.initQueue({ queueFile: qf, noWorkers: true, processor: async () => 'completed' });

    const stats = q.queueStats();
    assert.ok(stats.memoryPending <= 3,
      `memQueue should be ≤ MAX_MEMORY_QUEUE (3), got ${stats.memoryPending}`);
    assert.strictEqual(stats.totalTracked, 10,
      `totalTracked should be 10, got ${stats.totalTracked}`);

    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 32: _isValidCompactFileStrict returns true for valid compact file (FIX 2)
// ─────────────────────────────────────────────────────────────────────────────
async function test32_strictValidatorAcceptsValidCompactFile() {
  const label = 'T32 - _isValidCompactFileStrict returns true for a well-formed compact file';
  try {
    const qf = tmpFile('t32.jsonl');
    const j1 = { jobId: 'J1', filePath: '/a.pdf', fileSize: 0, fileMtime: 0, enqueuedAt: 1, origin: 't' };
    fs.writeFileSync(qf,
      JSON.stringify({ type: 'enqueue', ...j1 }) + '\n' +
      JSON.stringify({ type: 'compact_complete', timestamp: Date.now() }) + '\n',
      'utf8');

    const q = loadQueue();
    const result = q._isValidCompactFileStrict(qf);
    assert.strictEqual(result, true, 'valid compact file should pass strict validation');

    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 33: Corrupt middle record passes tolerant, fails strict (FIX 2)
// ─────────────────────────────────────────────────────────────────────────────
async function test33_corruptMiddleRecordPassesTolerantFailsStrict() {
  const label = 'T33 - corrupt middle record passes tolerant _isValidCompactFile, fails strict';
  try {
    const qf = tmpFile('t33.jsonl');
    const j1 = { jobId: 'J1', filePath: '/a.pdf', fileSize: 0, fileMtime: 0, enqueuedAt: 1, origin: 't' };
    const j3 = { jobId: 'J3', filePath: '/c.pdf', fileSize: 0, fileMtime: 0, enqueuedAt: 3, origin: 't' };
    fs.writeFileSync(qf,
      JSON.stringify({ type: 'enqueue', ...j1 }) + '\n' +
      '{this is corrupt JSON}\n' +
      JSON.stringify({ type: 'enqueue', ...j3 }) + '\n' +
      JSON.stringify({ type: 'compact_complete', timestamp: Date.now() }) + '\n',
      'utf8');

    const q = loadQueue();
    const tolerant = q._isValidCompactFile(qf);
    const strict   = q._isValidCompactFileStrict(qf);

    assert.strictEqual(tolerant, true,
      '_isValidCompactFile (tolerant) should pass - last parseable record is sentinel');
    assert.strictEqual(strict, false,
      '_isValidCompactFileStrict should fail - corrupt middle record');

    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 34: Truncated record before sentinel → strict returns false (FIX 2)
// ─────────────────────────────────────────────────────────────────────────────
async function test34_truncatedRecordBeforeSentinelFailsStrict() {
  const label = 'T34 - truncated record before sentinel → _isValidCompactFileStrict returns false';
  try {
    const qf = tmpFile('t34.jsonl');
    fs.writeFileSync(qf,
      '{"type":"enqueue","jobId":"J1","filePath":"/a.pdf","truncated\n' +
      JSON.stringify({ type: 'compact_complete', timestamp: Date.now() }) + '\n',
      'utf8');

    const q = loadQueue();
    const result = q._isValidCompactFileStrict(qf);
    assert.strictEqual(result, false, 'truncated record should cause strict validation to fail');

    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 35: Missing sentinel → strict returns false (FIX 2)
// ─────────────────────────────────────────────────────────────────────────────
async function test35_missingSentinelFailsStrict() {
  const label = 'T35 - file without sentinel → _isValidCompactFileStrict returns false';
  try {
    const qf = tmpFile('t35.jsonl');
    const j1 = { jobId: 'J1', filePath: '/a.pdf', fileSize: 0, fileMtime: 0, enqueuedAt: 1, origin: 't' };
    fs.writeFileSync(qf,
      JSON.stringify({ type: 'enqueue', ...j1 }) + '\n',
      'utf8');

    const q = loadQueue();
    const result = q._isValidCompactFileStrict(qf);
    assert.strictEqual(result, false, 'file missing sentinel should fail strict validation');

    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 36: Duplicate sentinel → strict returns false (FIX 2)
// ─────────────────────────────────────────────────────────────────────────────
async function test36_duplicateSentinelFailsStrict() {
  const label = 'T36 - duplicate sentinel → _isValidCompactFileStrict returns false';
  try {
    const qf = tmpFile('t36.jsonl');
    const j1 = { jobId: 'J1', filePath: '/a.pdf', fileSize: 0, fileMtime: 0, enqueuedAt: 1, origin: 't' };
    fs.writeFileSync(qf,
      JSON.stringify({ type: 'enqueue', ...j1 }) + '\n' +
      JSON.stringify({ type: 'compact_complete', timestamp: 1 }) + '\n' +
      JSON.stringify({ type: 'compact_complete', timestamp: 2 }) + '\n',
      'utf8');

    const q = loadQueue();
    const result = q._isValidCompactFileStrict(qf);
    assert.strictEqual(result, false, 'duplicate sentinel should fail strict validation');

    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 37: Record after sentinel → strict returns false (FIX 2)
// ─────────────────────────────────────────────────────────────────────────────
async function test37_recordAfterSentinelFailsStrict() {
  const label = 'T37 - record after sentinel → _isValidCompactFileStrict returns false';
  try {
    const qf = tmpFile('t37.jsonl');
    const j1 = { jobId: 'J1', filePath: '/a.pdf', fileSize: 0, fileMtime: 0, enqueuedAt: 1, origin: 't' };
    const j2 = { jobId: 'J2', filePath: '/b.pdf', fileSize: 0, fileMtime: 0, enqueuedAt: 2, origin: 't' };
    fs.writeFileSync(qf,
      JSON.stringify({ type: 'enqueue', ...j1 }) + '\n' +
      JSON.stringify({ type: 'compact_complete', timestamp: Date.now() }) + '\n' +
      JSON.stringify({ type: 'enqueue', ...j2 }) + '\n',   // record AFTER sentinel
      'utf8');

    const q = loadQueue();
    const result = q._isValidCompactFileStrict(qf);
    assert.strictEqual(result, false, 'record after sentinel should fail strict validation');

    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 38: Enqueue record missing jobId → strict returns false (FIX 2)
// ─────────────────────────────────────────────────────────────────────────────
async function test38_enqueueRecordMissingJobIdFailsStrict() {
  const label = 'T38 - enqueue record without jobId → _isValidCompactFileStrict returns false';
  try {
    const qf = tmpFile('t38.jsonl');
    // Valid JSON but jobId is absent
    fs.writeFileSync(qf,
      JSON.stringify({ type: 'enqueue', filePath: '/a.pdf', fileSize: 0 }) + '\n' +
      JSON.stringify({ type: 'compact_complete', timestamp: Date.now() }) + '\n',
      'utf8');

    const q = loadQueue();
    const result = q._isValidCompactFileStrict(qf);
    assert.strictEqual(result, false, 'enqueue record missing jobId should fail strict validation');

    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 39: .new strict-invalid but tolerant-valid → discarded, canonical preserved (FIX 2)
// ─────────────────────────────────────────────────────────────────────────────
async function test39_newStrictInvalidTolerntValidDiscardedCanonicalPreserved() {
  const label = 'T39 - .new with corrupt middle record (tolerant-valid) → discarded, canonical preserved';
  try {
    const qf  = tmpFile('t39.jsonl');
    const newf = qf + '.new';
    const j1 = { jobId: 'J1', filePath: '/canonical.pdf', fileSize: 0, fileMtime: 0, enqueuedAt: 1, origin: 't' };
    const j3 = { jobId: 'J3', filePath: '/c.pdf',         fileSize: 0, fileMtime: 0, enqueuedAt: 3, origin: 't' };

    // Canonical queue file with J1
    fs.writeFileSync(qf, JSON.stringify({ type: 'enqueue', ...j1 }) + '\n', 'utf8');

    // .new has a corrupt middle record - passes tolerant (last parseable record is sentinel)
    // but FAILS strict (corrupt line present)
    fs.writeFileSync(newf,
      JSON.stringify({ type: 'enqueue', ...j3 }) + '\n' +
      '{this is corrupt}\n' +
      JSON.stringify({ type: 'compact_complete', timestamp: Date.now() }) + '\n',
      'utf8');

    const q = loadQueue();
    q.initQueue({ queueFile: qf, noWorkers: true, processor: async () => 'completed' });

    // .new should be discarded (strict validation failed)
    assert.ok(!fs.existsSync(newf), '.new should be discarded after strict validation failure');
    // Canonical file should be intact
    assert.ok(fs.existsSync(qf), 'canonical queue file should still exist');

    // J1 from canonical should be loadable; J3 from .new should NOT appear
    const diskJobs = q._loadFromDisk();
    assert.strictEqual(diskJobs.length, 1, 'only J1 from canonical should be loaded');
    assert.strictEqual(diskJobs[0].jobId, 'J1');

    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 40: .new strict-invalid, _queueFile absent, .bak valid → .bak restored (FIX 2)
// ─────────────────────────────────────────────────────────────────────────────
async function test40_newInvalidQueueAbsentBakRestored() {
  const label = 'T40 - .new invalid + _queueFile absent + .bak valid → .bak restored as _queueFile';
  try {
    const qf  = tmpFile('t40.jsonl');
    const newf = qf + '.new';
    const bakf = qf + '.bak';
    const j1 = { jobId: 'J1', filePath: '/bak-job.pdf', fileSize: 0, fileMtime: 0, enqueuedAt: 1, origin: 't' };

    // .bak has a valid enqueue record (last known-good canonical before interrupted compaction)
    fs.writeFileSync(bakf, JSON.stringify({ type: 'enqueue', ...j1 }) + '\n', 'utf8');
    // .new is strict-invalid (truncated, no sentinel)
    fs.writeFileSync(newf, '{"type":"enqueue","jobId":"J2","truncated', 'utf8');
    // _queueFile does NOT exist (crashed between rename(_queueFile→.bak) and rename(.new→_queueFile))

    const q = loadQueue();
    q.initQueue({ queueFile: qf, noWorkers: true, processor: async () => 'completed' });

    // .new should be discarded
    assert.ok(!fs.existsSync(newf), '.new should be discarded');
    // .bak should be restored as _queueFile
    assert.ok(fs.existsSync(qf), '_queueFile should be restored from .bak');
    assert.ok(!fs.existsSync(bakf), '.bak should be gone after restoration');

    // J1 should be loadable from the restored file
    const diskJobs = q._loadFromDisk();
    assert.strictEqual(diskJobs.length, 1);
    assert.strictEqual(diskJobs[0].jobId, 'J1');

    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 41: Second initQueue call throws 'already initialized' (FIX 3)
// ─────────────────────────────────────────────────────────────────────────────
async function test41_doubleInitThrows() {
  const label = "T41 - second initQueue call throws 'already initialized'";
  try {
    const q = loadQueue();
    const qf = tmpFile('t41.jsonl');
    q.initQueue({ queueFile: qf, noWorkers: true, processor: async () => 'completed' });

    let threw = false;
    let thrownMessage = '';
    try {
      q.initQueue({ queueFile: qf, noWorkers: true, processor: async () => 'completed' });
    } catch (err) {
      threw = true;
      thrownMessage = err.message;
    }

    assert.strictEqual(threw, true, 'second initQueue should throw');
    assert.ok(thrownMessage.includes('already initialized'),
      `error message should mention 'already initialized', got: ${thrownMessage}`);

    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 42: Unknown record type before valid sentinel → strict false (FIX 1)
// ─────────────────────────────────────────────────────────────────────────────
async function test42_unknownRecordTypeFailsStrict() {
  const label = 'T42 - unknown record type before sentinel → _isValidCompactFileStrict false';
  try {
    const qf = tmpFile('t42.jsonl');
    const j1 = { jobId: 'J1', filePath: '/a.pdf', fileSize: 0, fileMtime: 0, enqueuedAt: 1, origin: 't' };
    fs.writeFileSync(qf,
      JSON.stringify({ type: 'enqueue', ...j1 }) + '\n' +
      JSON.stringify({ type: 'unknown_future_type', data: 'payload' }) + '\n' +
      JSON.stringify({ type: 'compact_complete', timestamp: Date.now() }) + '\n',
      'utf8');

    const q = loadQueue();
    assert.strictEqual(q._isValidCompactFileStrict(qf), false,
      'unknown record type should fail strict validation');
    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 43: Enqueue record with missing or wrong-typed required field (FIX 1)
// ─────────────────────────────────────────────────────────────────────────────
async function test43_enqueueWithBadFieldFailsStrict() {
  const label = 'T43 - enqueue with missing/wrong-typed field → strict false';
  try {
    const q = loadQueue();
    const sentinel = JSON.stringify({ type: 'compact_complete', timestamp: Date.now() });

    // Missing filePath
    const qf1 = tmpFile('t43a.jsonl');
    fs.writeFileSync(qf1,
      JSON.stringify({ type: 'enqueue', jobId: 'J1', fileSize: 0, fileMtime: 0, enqueuedAt: 1, origin: 't' }) + '\n' +
      sentinel + '\n', 'utf8');
    assert.strictEqual(q._isValidCompactFileStrict(qf1), false, 'missing filePath should fail');

    // fileSize is a string instead of a number
    const qf2 = tmpFile('t43b.jsonl');
    fs.writeFileSync(qf2,
      JSON.stringify({ type: 'enqueue', jobId: 'J1', filePath: '/a.pdf', fileSize: '0', fileMtime: 0, enqueuedAt: 1, origin: 't' }) + '\n' +
      sentinel + '\n', 'utf8');
    assert.strictEqual(q._isValidCompactFileStrict(qf2), false, 'string fileSize should fail');

    // enqueuedAt is null
    const qf3 = tmpFile('t43c.jsonl');
    fs.writeFileSync(qf3,
      JSON.stringify({ type: 'enqueue', jobId: 'J1', filePath: '/a.pdf', fileSize: 0, fileMtime: 0, enqueuedAt: null, origin: 't' }) + '\n' +
      sentinel + '\n', 'utf8');
    assert.strictEqual(q._isValidCompactFileStrict(qf3), false, 'null enqueuedAt should fail');

    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 44: Done record with missing or wrong-typed required field (FIX 1)
// ─────────────────────────────────────────────────────────────────────────────
async function test44_doneWithBadFieldFailsStrict() {
  const label = 'T44 - done with missing/wrong-typed field → strict false';
  try {
    const q = loadQueue();
    const j1 = { jobId: 'J1', filePath: '/a.pdf', fileSize: 0, fileMtime: 0, enqueuedAt: 1, origin: 't' };
    const sentinel = JSON.stringify({ type: 'compact_complete', timestamp: Date.now() });

    // Missing completedAt
    const qf1 = tmpFile('t44a.jsonl');
    fs.writeFileSync(qf1,
      JSON.stringify({ type: 'enqueue', ...j1 }) + '\n' +
      JSON.stringify({ type: 'done', jobId: 'J1', outcome: 'delivery_unknown' }) + '\n' +
      sentinel + '\n', 'utf8');
    assert.strictEqual(q._isValidCompactFileStrict(qf1), false, 'missing completedAt should fail');

    // outcome is a number, not a string
    const qf2 = tmpFile('t44b.jsonl');
    fs.writeFileSync(qf2,
      JSON.stringify({ type: 'enqueue', ...j1 }) + '\n' +
      JSON.stringify({ type: 'done', jobId: 'J1', completedAt: 2, outcome: 42 }) + '\n' +
      sentinel + '\n', 'utf8');
    assert.strictEqual(q._isValidCompactFileStrict(qf2), false, 'numeric outcome should fail');

    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 45: Done record referencing nonexistent enqueue jobId (FIX 1)
// ─────────────────────────────────────────────────────────────────────────────
async function test45_doneWithoutMatchingEnqueueFailsStrict() {
  const label = 'T45 - done referring to nonexistent enqueue jobId → strict false';
  try {
    const q = loadQueue();
    const j1 = { jobId: 'J1', filePath: '/a.pdf', fileSize: 0, fileMtime: 0, enqueuedAt: 1, origin: 't' };
    const qf = tmpFile('t45.jsonl');
    // done refers to J2 but only J1 enqueue exists
    fs.writeFileSync(qf,
      JSON.stringify({ type: 'enqueue', ...j1 }) + '\n' +
      JSON.stringify({ type: 'done', jobId: 'J2', completedAt: 2, outcome: 'delivery_unknown' }) + '\n' +
      JSON.stringify({ type: 'compact_complete', timestamp: Date.now() }) + '\n',
      'utf8');
    assert.strictEqual(q._isValidCompactFileStrict(qf), false,
      'done with no matching enqueue should fail');
    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 46: Duplicate enqueue for same jobId → strict false (FIX 1)
// ─────────────────────────────────────────────────────────────────────────────
async function test46_duplicateEnqueueFailsStrict() {
  const label = 'T46 - duplicate enqueue for same jobId → strict false';
  try {
    const q = loadQueue();
    const j1 = { jobId: 'J1', filePath: '/a.pdf', fileSize: 0, fileMtime: 0, enqueuedAt: 1, origin: 't' };
    const qf = tmpFile('t46.jsonl');
    fs.writeFileSync(qf,
      JSON.stringify({ type: 'enqueue', ...j1 }) + '\n' +
      JSON.stringify({ type: 'enqueue', ...j1 }) + '\n' +   // exact duplicate
      JSON.stringify({ type: 'compact_complete', timestamp: Date.now() }) + '\n',
      'utf8');
    assert.strictEqual(q._isValidCompactFileStrict(qf), false,
      'duplicate enqueue should fail strict validation');
    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 47: Valid enqueue/done DU pair passes strict validator (FIX 1)
// ─────────────────────────────────────────────────────────────────────────────
async function test47_validEnqueueDonePairPassesStrict() {
  const label = 'T47 - valid enqueue/done (DELIVERY_UNKNOWN audit pair) passes strict';
  try {
    const q = loadQueue();
    const j1 = { jobId: 'J1', filePath: '/a.pdf', fileSize: 0, fileMtime: 0, enqueuedAt: 1, origin: 't' };
    const qf = tmpFile('t47.jsonl');
    fs.writeFileSync(qf,
      JSON.stringify({ type: 'enqueue', ...j1 }) + '\n' +
      JSON.stringify({ type: 'done', jobId: 'J1', completedAt: 2, outcome: 'delivery_unknown' }) + '\n' +
      JSON.stringify({ type: 'compact_complete', timestamp: Date.now() }) + '\n',
      'utf8');
    assert.strictEqual(q._isValidCompactFileStrict(qf), true,
      'valid enqueue/done DU pair should pass strict validation');
    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 48: Mixed completed/pending/DU jobs after restart - exact outstanding capacity (FIX 1)
// ─────────────────────────────────────────────────────────────────────────────
async function test48_mixedJobTypesAfterRestart() {
  const label = 'T48 - mixed completed/pending/DU after restart: only pending counted in capacity';
  try {
    const qf = tmpFile('t48.jsonl');
    // J1 completed: not outstanding after restart
    // J2 pending: outstanding - occupies one capacity slot
    // J3 delivery_unknown: not outstanding after restart (terminal)
    const j1 = { jobId: 'J1', filePath: '/completed.pdf', fileSize: 0, fileMtime: 0, enqueuedAt: 1, origin: 't' };
    const j2 = { jobId: 'J2', filePath: '/pending.pdf',   fileSize: 0, fileMtime: 0, enqueuedAt: 2, origin: 't' };
    const j3 = { jobId: 'J3', filePath: '/du.pdf',        fileSize: 0, fileMtime: 0, enqueuedAt: 3, origin: 't' };
    fs.writeFileSync(qf,
      JSON.stringify({ type: 'enqueue', ...j1 }) + '\n' +
      JSON.stringify({ type: 'enqueue', ...j2 }) + '\n' +
      JSON.stringify({ type: 'enqueue', ...j3 }) + '\n' +
      JSON.stringify({ type: 'done', jobId: 'J1', completedAt: 4, outcome: 'completed' }) + '\n' +
      JSON.stringify({ type: 'done', jobId: 'J3', completedAt: 5, outcome: 'delivery_unknown' }) + '\n',
      'utf8');

    const q = loadQueue();
    q.initQueue({ queueFile: qf, noWorkers: true, processor: async () => 'completed' });

    // Only J2 (pending) should occupy a capacity slot
    const stats = q.queueStats();
    assert.strictEqual(stats.totalTracked, 1, 'only J2 (pending) should be tracked');

    // Pending path is a duplicate - it's in _pendingPaths
    const rPending = q.enqueueFile('/pending.pdf');
    assert.strictEqual(rPending.admitted, false);
    assert.strictEqual(rPending.reason, 'duplicate', 'pending path should be duplicate');

    // Completed path is re-admissible (not counted)
    const rCompleted = q.enqueueFile('/completed.pdf');
    assert.strictEqual(rCompleted.admitted, true, 'completed path should be re-admissible');

    // DU path is re-admissible (terminal, not counted)
    const rDU = q.enqueueFile('/du.pdf');
    assert.strictEqual(rDU.admitted, true, 'DU path should be re-admissible');

    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 49: Persist-fail job after restart - capacity consumed + path is duplicate (FIX 1)
// ─────────────────────────────────────────────────────────────────────────────
async function test49_persistFailAfterRestart() {
  const label = 'T49 - persist-fail job after restart: slot still consumed, path is duplicate';
  try {
    const qf = tmpFile('t49.jsonl');

    // Phase 1: process job; done record fails to write (processor succeeded)
    {
      const q = loadQueue();
      q._setTestConfig({ failDoneRecords: true });
      q.initQueue({
        queueFile: qf,
        processor: async () => 'completed',
      });
      q.enqueueFile('/persist-fail.pdf');
      await q.closeQueue();
    }

    // Phase 2: restart - job is still on disk (no done record was written)
    {
      const q2 = loadQueue();
      q2.initQueue({ queueFile: qf, noWorkers: true, processor: async () => 'completed' });

      const stats = q2.queueStats();
      assert.strictEqual(stats.totalTracked, 1,
        'persist-fail job should be tracked after restart (slot consumed)');

      // Same path is a duplicate - it was reconstructed into _pendingPaths
      const rDup = q2.enqueueFile('/persist-fail.pdf');
      assert.strictEqual(rDup.admitted, false);
      assert.strictEqual(rDup.reason, 'duplicate',
        'persist-fail path should be duplicate after restart');

      // A different path is still admissible (capacity not fully consumed)
      const rNew = q2.enqueueFile('/other-file.pdf');
      assert.strictEqual(rNew.admitted, true, 'different path should be admissible');
    }

    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 50: Reset followed by reinitialization on the same module instance (FIX 3)
// ─────────────────────────────────────────────────────────────────────────────
async function test50_resetAndReinitOnSameInstance() {
  const label = 'T50 - _resetForTests() + initQueue() on same module instance works correctly';
  try {
    const q = loadQueue();
    const qf1 = tmpFile('t50a.jsonl');
    const qf2 = tmpFile('t50b.jsonl');

    // First session
    q.initQueue({ queueFile: qf1, noWorkers: true, processor: async () => 'completed' });
    const r1 = q.enqueueFile('/before-reset.pdf');
    assert.strictEqual(r1.admitted, true, 'admission in first session should succeed');
    assert.strictEqual(q.queueStats().totalTracked, 1, 'first session should track 1 job');

    // Reset
    q._resetForTests();
    assert.strictEqual(q.queueStats().totalTracked, 0, 'stats should be cleared after reset');

    // Second init on the same module instance - should not throw
    q.initQueue({ queueFile: qf2, noWorkers: true, processor: async () => 'completed' });

    // State from the first session is gone
    const r2 = q.enqueueFile('/before-reset.pdf');
    assert.strictEqual(r2.admitted, true,
      'path from first session should be admissible again after reset');

    const r3 = q.enqueueFile('/new-after-reset.pdf');
    assert.strictEqual(r3.admitted, true, 'new path should be admissible in second session');

    assert.strictEqual(q.queueStats().totalTracked, 2, 'second session should track 2 jobs');

    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Test 51: _resetForTests() while a real worker's processor is active is
//          safely rejected; old worker cannot mutate the new session (FIX 3)
// ─────────────────────────────────────────────────────────────────────────────
async function test51_resetRejectedWhileProcessorActive() {
  const label = 'T51 - _resetForTests() throws while real processor active; old worker cannot mutate new session';
  try {
    const q   = loadQueue();
    const qf1 = tmpFile('t51a.jsonl');
    const qf2 = tmpFile('t51b.jsonl');

    // Latch blocks the processor until we explicitly release it.
    let processorStarted = false;
    let releaseProcessor;
    const processorLatch = new Promise(resolve => { releaseProcessor = resolve; });

    // Real worker (noWorkers omitted → workers spawned).
    q.initQueue({
      queueFile: qf1,
      processor: async (job, signal) => {
        processorStarted = true;
        await processorLatch;
        return 'completed';
      },
    });

    q.enqueueFile('/blocked-job.pdf');

    // Wait until the processor has actually started executing.
    while (!processorStarted) await sleep(5);

    // Attempt reset while the processor is blocked - must throw.
    let resetThrew = false;
    let resetMsg   = '';
    try { q._resetForTests(); }
    catch (err) { resetThrew = true; resetMsg = err.message; }

    assert.strictEqual(resetThrew, true,
      '_resetForTests should throw while a processor is active');
    assert.ok(resetMsg.includes('active'),
      `error message should mention active processors, got: "${resetMsg}"`);

    // Queue state must be completely unchanged - the job is still processing.
    const statsAfterRejectedReset = q.queueStats();
    assert.ok(statsAfterRejectedReset.activeScanCount >= 1,
      'activeScanCount must still be >= 1 after a rejected reset');

    // Release the processor; await full drain before resetting.
    releaseProcessor();
    const closeResult = await q.closeQueue();
    assert.strictEqual(closeResult.outcome, 'DRAINED');

    // Now _activeScanCount is 0 - reset must succeed.
    q._resetForTests();

    // Start a new session on the same module instance.
    const processed2 = [];
    q.initQueue({
      queueFile: qf2,
      processor: async (job) => { processed2.push(job.filePath); return 'completed'; },
    });
    q.enqueueFile('/new-session-job.pdf');
    await q.closeQueue();

    assert.strictEqual(processed2.length, 1, 'new session should process exactly its own job');
    assert.strictEqual(processed2[0], '/new-session-job.pdf');

    // Old queue file (qf1) must contain the original job's enqueue + done.
    // It must NOT contain anything written by the new session.
    const qf1Records = q._parseAllRecords(qf1);
    assert.ok(qf1Records.find(r => r.filePath === '/blocked-job.pdf' && r.type === 'enqueue'),
      'original job enqueue should be in qf1');
    assert.ok(qf1Records.find(r => r.type === 'done'),
      'original job done record should be in qf1');
    assert.ok(!qf1Records.find(r => r.filePath === '/new-session-job.pdf'),
      'new session job must NOT appear in old queue file');

    // New queue file (qf2) must NOT contain the old session's job.
    const qf2Records = q._parseAllRecords(qf2);
    assert.ok(!qf2Records.find(r => r.filePath === '/blocked-job.pdf'),
      'old session job must NOT appear in new queue file');

    ok(label);
  } catch (e) { fail(label, e.message); }
}

// ─────────────────────────────────────────────────────────────────────────────
// Runner
// ─────────────────────────────────────────────────────────────────────────────
(async () => {
  console.log('\nPERF-03C: Bounded Persistent Scan Queue\n');

  await test01_successfulAdmission();
  await test02_persistenceFailure();
  await test03_duplicatePath();
  await test04_twoWorkerConcurrencyLimit();
  await test05_inMemoryCapacityLimit();
  await test06_persistedOverflowLoading();
  await test07_restartRecovery();
  await test08_truncatedFinalRecord();
  await test09_multibyteUnicode();
  await test10_compactionPreservesUnresolved();
  await test11_workerExceptionCleanup();
  await test12_shutdownWithPendingOverflow();
  await test13_deliveryUnknownNotRetried();
  await test14_closureWakesBlockedWorkers();
  await test15_repeatedRecoveryNoDuplicates();
  await test16_partialNewDiscarded();
  await test17_validNewPromoted();
  await test18_bakRestoredWhenQueueMissing();
  await test19_corruptNewDiscarded();
  await test20_processorSucceedsDoneRecordFails();
  await test21_allDoneRecordsFail();
  await test22_deliveryUnknownAuditPreservedInCompaction();
  await test23_maxTotalJobsBoundEnforced();
  await test24_rejectedAdmissionWritesNoRecord();
  await test25_endToEndRestartRecovery();
  await test26_malformedMiddleRecordPreservesOthers();
  await test27_totalTrackedCoversAllDiskPaths();
  await test28_admissionRejectedWhenAtCapacityAfterRestart();
  await test29_diskOnlyPathRejectedAsDuplicate();
  await test30_completingJobReleasesOneSlot();
  await test31_memQueueBoundedDuringRestartRecovery();
  await test32_strictValidatorAcceptsValidCompactFile();
  await test33_corruptMiddleRecordPassesTolerantFailsStrict();
  await test34_truncatedRecordBeforeSentinelFailsStrict();
  await test35_missingSentinelFailsStrict();
  await test36_duplicateSentinelFailsStrict();
  await test37_recordAfterSentinelFailsStrict();
  await test38_enqueueRecordMissingJobIdFailsStrict();
  await test39_newStrictInvalidTolerntValidDiscardedCanonicalPreserved();
  await test40_newInvalidQueueAbsentBakRestored();
  await test41_doubleInitThrows();
  await test42_unknownRecordTypeFailsStrict();
  await test43_enqueueWithBadFieldFailsStrict();
  await test44_doneWithBadFieldFailsStrict();
  await test45_doneWithoutMatchingEnqueueFailsStrict();
  await test46_duplicateEnqueueFailsStrict();
  await test47_validEnqueueDonePairPassesStrict();
  await test48_mixedJobTypesAfterRestart();
  await test49_persistFailAfterRestart();
  await test50_resetAndReinitOnSameInstance();
  await test51_resetRejectedWhileProcessorActive();

  console.log(`\nResults: ${passed} passed, ${failed} failed, ${skipped} skipped\n`);

  // Clean up temp dir
  try { fs.rmSync(TMP_DIR, { recursive: true, force: true }); } catch (_) {}

  process.exit(failed > 0 ? 1 : 0);
})();
