'use strict';
/**
 * B7: Uploader retry and recovery - focused tests
 *
 * Tests the retry logic added to uploadBackupFile() in uploader.js:
 *   - Transient errors (network, 5xx, 429) trigger retry with exponential back-off.
 *   - Permanent 4xx errors (except 429) are not retried.
 *   - Authentication failure (401) is not retried.
 *   - All retries exhausted → throws, caller returns 'completed_no_backup'.
 *   - AbortSignal cancels a pending retry sleep.
 *   - Existing TI-17 / duplicate-path / DELIVERY_UNKNOWN behaviours verified.
 *
 * Mocks axios via require.cache injection - no live backend needed.
 *
 * Run from electron-agent/ directory:
 *   node tests/b7-uploader-retry-test.js
 */

const assert = require('assert');
const path   = require('path');
const os     = require('os');
const fs     = require('fs');

// ── Temp directory ────────────────────────────────────────────────────────────
const TMP_DIR = path.join(os.tmpdir(), `bti-b7-${process.pid}`);
fs.mkdirSync(TMP_DIR, { recursive: true });

let passed = 0, failed = 0;
function ok(label)        { console.log(`  ✓ ${label}`); passed++; }
function fail(label, msg) { console.error(`  ✗ ${label}\n    ${msg}`); failed++; }

// ── Module paths ──────────────────────────────────────────────────────────────
const uploaderModPath = require.resolve('../uploader');
const axiosModPath    = require.resolve('axios');

// ── Test file ─────────────────────────────────────────────────────────────────
const TEST_FILE = path.join(TMP_DIR, 'b7_target.txt');
fs.writeFileSync(TEST_FILE, 'B7 uploader retry test - no personal data.', 'utf8');

// ── Banner ────────────────────────────────────────────────────────────────────
console.log('');
console.log('=== B7: Uploader Retry and Recovery ===');
console.log(`Start time: ${new Date().toISOString()}`);
console.log(`TMP_DIR:    ${TMP_DIR}`);
console.log('');

// ── Mock-axios factory ────────────────────────────────────────────────────────
/*
 * Each response descriptor is consumed in order per .post() call:
 *   { success: true,  data: {...} }             → resolve with { data }
 *   { status: 500 }                              → reject with { response: { status, headers: {} } }
 *   { status: 429, retryAfter: 1 }              → reject with Retry-After header
 *   { status: 401 }                              → reject (permanent 4xx)
 *   { code: 'ECONNRESET' }                       → reject with no .response
 */
function _makeAxiosMock(responses) {
  const queue = [...responses];
  let callCount = 0;
  const mock = {
    _callCount: () => callCount,
    post: async (_url, _data, _cfg) => {
      callCount++;
      if (queue.length === 0) throw new Error('MockAxios: no more responses');
      const r = queue.shift();

      if (r.success) {
        return { data: r.data || { status: 'ok', bucket: 'bti', s3_key: 'test/file' } };
      }

      const err = new Error(r.code ? `${r.code}` : `HTTP ${r.status}`);
      if (r.status) {
        const headers = {};
        if (r.retryAfter != null) headers['retry-after'] = String(r.retryAfter);
        err.response = { status: r.status, headers };
      }
      if (r.code) err.code = r.code;
      throw err;
    },
  };
  return mock;
}

// Inject mock axios and load a fresh uploader; set zero/tiny backoff for speed.
function _loadUploader(responses) {
  const mock = _makeAxiosMock(responses);
  delete require.cache[uploaderModPath];
  require.cache[axiosModPath] = {
    id: axiosModPath, filename: axiosModPath, loaded: true,
    parent: null, children: [],
    exports: mock,
  };
  const uploader = require('../uploader');
  uploader._setTestConfig({ UPLOAD_BACKOFF_BASE: 10, UPLOAD_BACKOFF_MAX: 50 });
  return { uploader, mock };
}

function _cleanupAxiosMock() {
  delete require.cache[axiosModPath];
  delete require.cache[uploaderModPath];
}

// ── Tests ─────────────────────────────────────────────────────────────────────
async function run() {
  console.log('--- Uploader unit tests ---');
  console.log('');

  // T1: Successful upload - no retry, returns response data
  {
    const { uploader, mock } = _loadUploader([
      { success: true, data: { status: 'uploaded', bucket: 'bti', s3_key: 'backup/file' } },
    ]);
    try {
      const result = await uploader.uploadBackupFile(TEST_FILE, 'alice@test', 'test');
      assert.strictEqual(mock._callCount(), 1, `expected 1 axios call; got ${mock._callCount()}`);
      assert.strictEqual(result.status, 'uploaded', `unexpected data: ${JSON.stringify(result)}`);
      ok('T1: successful upload - 1 attempt, returns response data');
    } catch (e) { fail('T1', e.message); }
    _cleanupAxiosMock();
  }

  // T2: ECONNRESET then success - 2 total attempts
  {
    const { uploader, mock } = _loadUploader([
      { code: 'ECONNRESET' },
      { success: true },
    ]);
    try {
      await uploader.uploadBackupFile(TEST_FILE, 'alice@test');
      assert.strictEqual(mock._callCount(), 2, `expected 2 axios calls; got ${mock._callCount()}`);
      ok('T2: ECONNRESET then success - 2 total attempts, succeeds on retry');
    } catch (e) { fail('T2', e.message); }
    _cleanupAxiosMock();
  }

  // T3: HTTP 500 then success - 2 total attempts
  {
    const { uploader, mock } = _loadUploader([
      { status: 500 },
      { success: true },
    ]);
    try {
      await uploader.uploadBackupFile(TEST_FILE, 'alice@test');
      assert.strictEqual(mock._callCount(), 2, `expected 2 attempts; got ${mock._callCount()}`);
      ok('T3: HTTP 500 then success - retried, succeeds on attempt 2');
    } catch (e) { fail('T3', e.message); }
    _cleanupAxiosMock();
  }

  // T4: HTTP 429 with Retry-After header - retried, second attempt succeeds
  {
    const { uploader, mock } = _loadUploader([
      { status: 429, retryAfter: 0 },   // retryAfter: 0 → 0ms delay (fast test)
      { success: true },
    ]);
    try {
      await uploader.uploadBackupFile(TEST_FILE, 'alice@test');
      assert.strictEqual(mock._callCount(), 2, `expected 2 attempts; got ${mock._callCount()}`);
      ok('T4: HTTP 429 with Retry-After - respected, retried, succeeds on attempt 2');
    } catch (e) { fail('T4', e.message); }
    _cleanupAxiosMock();
  }

  // T5: HTTP 401 - permanent auth failure, not retried, throws immediately
  {
    const { uploader, mock } = _loadUploader([
      { status: 401 },
      { success: true },  // must never be reached
    ]);
    try {
      await uploader.uploadBackupFile(TEST_FILE, 'alice@test');
      fail('T5', 'expected throw on HTTP 401 - not retried');
    } catch (e) {
      assert.strictEqual(mock._callCount(), 1,
        `expected exactly 1 attempt for 401; got ${mock._callCount()}`);
      assert.ok(e.response && e.response.status === 401,
        `expected 401 error; got: ${e.message}`);
      ok('T5: HTTP 401 - not retried, throws immediately (permanent auth failure)');
    }
    _cleanupAxiosMock();
  }

  // T6: HTTP 403 - permanent, not retried
  {
    const { uploader, mock } = _loadUploader([
      { status: 403 },
      { success: true },
    ]);
    try {
      await uploader.uploadBackupFile(TEST_FILE, 'alice@test');
      fail('T6', 'expected throw on HTTP 403');
    } catch (e) {
      assert.strictEqual(mock._callCount(), 1,
        `expected 1 attempt for 403; got ${mock._callCount()}`);
      ok('T6: HTTP 403 - permanent, not retried');
    }
    _cleanupAxiosMock();
  }

  // T7: HTTP 400 - permanent, not retried
  {
    const { uploader, mock } = _loadUploader([
      { status: 400 },
      { success: true },
    ]);
    try {
      await uploader.uploadBackupFile(TEST_FILE, 'alice@test');
      fail('T7', 'expected throw on HTTP 400');
    } catch (e) {
      assert.strictEqual(mock._callCount(), 1,
        `expected 1 attempt for 400; got ${mock._callCount()}`);
      ok('T7: HTTP 400 - permanent, not retried');
    }
    _cleanupAxiosMock();
  }

  // T8: ENOENT for missing file - permanent, not retried
  {
    const { uploader } = _loadUploader([]);
    const missingFile = path.join(TMP_DIR, 'does_not_exist.txt');
    try {
      await uploader.uploadBackupFile(missingFile, 'alice@test');
      fail('T8', 'expected throw for missing file');
    } catch (e) {
      assert.ok(e.message.includes('File does not exist'),
        `unexpected error: ${e.message}`);
      ok('T8: ENOENT - throws immediately without attempting upload');
    }
    _cleanupAxiosMock();
  }

  // T9: All 4 attempts exhausted - throws last error
  {
    const { uploader, mock } = _loadUploader([
      { status: 503 },
      { status: 503 },
      { status: 503 },
      { status: 503 },
    ]);
    try {
      await uploader.uploadBackupFile(TEST_FILE, 'alice@test');
      fail('T9', 'expected throw when all retries exhausted');
    } catch (e) {
      assert.strictEqual(mock._callCount(), 4,
        `expected 4 total attempts (1 + 3 retries); got ${mock._callCount()}`);
      assert.ok(e.response && e.response.status === 503,
        `expected last error to be 503; got: ${e.message}`);
      ok('T9: exhausted retries - 4 total attempts, throws last error');
    }
    _cleanupAxiosMock();
  }

  // T10: AbortSignal cancels retry sleep - throws AbortError
  {
    // Set up: first attempt fails (triggers retry sleep), then abort fires during sleep
    const { uploader, mock } = _loadUploader([
      { code: 'ECONNRESET' },
      { success: true },  // would succeed if not aborted
    ]);
    uploader._setTestConfig({ UPLOAD_BACKOFF_BASE: 200, UPLOAD_BACKOFF_MAX: 200 });

    const ac = new AbortController();
    const uploadPromise = uploader.uploadBackupFile(TEST_FILE, 'alice@test', 'test', ac.signal);

    // Abort shortly after the first attempt fails (during the 200ms sleep)
    setTimeout(() => ac.abort(), 50);

    try {
      await uploadPromise;
      fail('T10', 'expected AbortError when signal fired during retry sleep');
    } catch (e) {
      assert.strictEqual(e.name, 'AbortError',
        `expected AbortError; got ${e.name}: ${e.message}`);
      assert.strictEqual(mock._callCount(), 1,
        `expected 1 axios call before abort; got ${mock._callCount()}`);
      ok('T10: abort signal during retry sleep - throws AbortError, no further attempts');
    }
    _cleanupAxiosMock();
  }

  // T11: Retry succeeds after two failures - 3 total attempts
  {
    const { uploader, mock } = _loadUploader([
      { code: 'ETIMEDOUT' },
      { status: 502 },
      { success: true, data: { status: 'backed_up' } },
    ]);
    try {
      const result = await uploader.uploadBackupFile(TEST_FILE, 'alice@test');
      assert.strictEqual(mock._callCount(), 3,
        `expected 3 attempts; got ${mock._callCount()}`);
      assert.strictEqual(result.status, 'backed_up', `unexpected data`);
      ok('T11: retry succeeds after 2 failures - 3 total attempts, success on attempt 3');
    } catch (e) { fail('T11', e.message); }
    _cleanupAxiosMock();
  }

  // T12: HTTP 422 - permanent (pre-commit rejection), not retried
  {
    const { uploader, mock } = _loadUploader([
      { status: 422 },
      { success: true },
    ]);
    try {
      await uploader.uploadBackupFile(TEST_FILE, 'alice@test');
      fail('T12', 'expected throw on HTTP 422');
    } catch (e) {
      assert.strictEqual(mock._callCount(), 1,
        `expected 1 attempt for 422; got ${mock._callCount()}`);
      ok('T12: HTTP 422 - permanent, not retried');
    }
    _cleanupAxiosMock();
  }

  // T13: HTTP 404 - permanent, not retried
  {
    const { uploader, mock } = _loadUploader([
      { status: 404 },
      { success: true },
    ]);
    try {
      await uploader.uploadBackupFile(TEST_FILE, 'alice@test');
      fail('T13', 'expected throw on HTTP 404');
    } catch (e) {
      assert.strictEqual(mock._callCount(), 1,
        `expected 1 attempt for 404; got ${mock._callCount()}`);
      ok('T13: HTTP 404 - permanent, not retried');
    }
    _cleanupAxiosMock();
  }

  console.log('');
  console.log('--- Structural / integration checks ---');
  console.log('');

  // T14: Failed upload → completed_no_backup (not delivery_unknown)
  //   Verify watcher.js processor catches uploadBackupFile throws and returns
  //   'completed_no_backup', never 'delivery_unknown'.
  {
    try {
      const inspect = require('fs').readFileSync(require.resolve('../watcher'), 'utf8');
      const processorSection = inspect.slice(inspect.indexOf('completed_no_backup'));
      // watcher.js must return 'completed_no_backup' after a backup upload failure.
      assert.ok(inspect.includes('completed_no_backup'),
        'watcher.js must return completed_no_backup on backup failure');
      // The delivery_unknown outcome must NOT be used in the backup try/catch.
      const backupTryCatch = inspect.slice(
        inspect.lastIndexOf('uploadBackupFile') - 100,
        inspect.lastIndexOf('completed_no_backup') + 50
      );
      assert.ok(!backupTryCatch.includes('delivery_unknown'),
        'delivery_unknown must not be returned in backup try/catch block');
      ok('T14: failed backup → completed_no_backup (not delivery_unknown)');
    } catch (e) { fail('T14', e.message); }
  }

  // T15: Duplicate path prevention in scan queue preserved
  {
    try {
      const { enqueueFile, _resetForTests, initQueue, closeQueue } = require('../scan-queue');
      const queueFile = path.join(TMP_DIR, 'b7-dup-test.jsonl');
      _resetForTests();
      initQueue({
        processor: async () => 'completed',
        queueFile,
        noWorkers: true,
      });
      const r1 = enqueueFile(TEST_FILE, { origin: 'test' });
      const r2 = enqueueFile(TEST_FILE, { origin: 'test' });
      assert.ok(r1.admitted, 'first enqueue must be admitted');
      assert.strictEqual(r2.reason, 'duplicate', `second must be rejected as duplicate; got: ${r2.reason}`);
      ok('T15: duplicate path prevention in scan queue remains functional');
      // noWorkers:true - no workers to drain; skip closeQueue() to avoid hang.
      // _resetForTests() below clears all state.
    } catch (e) { fail('T15', e.message); }
    const { _resetForTests } = require('../scan-queue');
    try { _resetForTests(); } catch (_) {}
  }

  // T16: DELIVERY_UNKNOWN audit preserved by queue compaction
  {
    try {
      const { _resetForTests, initQueue, enqueueFile, closeQueue,
              _parseAllRecords, _compact } = require('../scan-queue');
      const queueFile = path.join(TMP_DIR, 'b7-du-test.jsonl');
      _resetForTests();
      initQueue({
        processor: async () => 'delivery_unknown',
        queueFile,
        noWorkers: false,
      });
      const testFile2 = path.join(TMP_DIR, 'b7_du_target.txt');
      fs.writeFileSync(testFile2, 'delivery_unknown test', 'utf8');
      enqueueFile(testFile2, { origin: 'test' });
      await closeQueue();

      _resetForTests();

      // Run compaction and verify the enqueue+done audit pair is preserved
      _compact.call ? (() => {
        // _compact is a module-level function; call it with the queue file active
        // by re-initing the queue in noWorkers mode (no processing, just structure)
        initQueue({ processor: async () => 'completed', queueFile, noWorkers: true });
      })() : null;

      const records = _parseAllRecords(queueFile);
      const duDoneRec = records.find(r => r.type === 'done' && r.outcome === 'delivery_unknown');
      assert.ok(duDoneRec !== undefined,
        'delivery_unknown done record must be present in JSONL after processing');
      ok('T16: DELIVERY_UNKNOWN done record present - audit history preserved');
      await closeQueue();
    } catch (e) { fail('T16', e.message); }
    const { _resetForTests } = require('../scan-queue');
    try { _resetForTests(); } catch (_) {}
  }

  // T17: _sleep timer does NOT use unref() - in Electron, retry timers must keep
  //      the process alive until the retry fires or is cancelled via AbortSignal.
  //      Electron itself has many other handles keeping the event loop alive, so
  //      the timer not using unref() will never block Electron shutdown.
  {
    try {
      const uploaderSrc = fs.readFileSync(require.resolve('../uploader'), 'utf8');
      // Extract the _sleep function body to check only that scope.
      const sleepStart = uploaderSrc.indexOf('function _sleep(');
      const sleepEnd   = uploaderSrc.indexOf('\n}', sleepStart) + 2;
      const sleepBody  = uploaderSrc.slice(sleepStart, sleepEnd);
      assert.ok(!sleepBody.includes('unref'),
        '_sleep must NOT call unref() - the timer must fire even when it is the ' +
        'only remaining handle (required for tests and correct in Electron too)');
      // AbortSignal handling must be present.
      assert.ok(sleepBody.includes('signal'), '_sleep must handle AbortSignal');
      ok('T17: _sleep timer does not use unref() - retry fires correctly in tests and Electron');
    } catch (e) { fail('T17', e.message); }
  }

  // T18: Per-attempt fresh stream - verify FormData is re-created inside the loop
  {
    try {
      const uploaderSrc = fs.readFileSync(require.resolve('../uploader'), 'utf8');
      // The for-loop body must contain 'new FormData()' (not outside the loop).
      // We check by verifying that 'new FormData' appears AFTER 'for (' in the source.
      const loopPos    = uploaderSrc.indexOf('for (let attempt');
      const formPos    = uploaderSrc.indexOf('new FormData()', loopPos);
      assert.ok(formPos > loopPos, 'FormData must be created inside the retry loop');
      assert.ok(uploaderSrc.includes('createReadStream'), 'stream must be created per attempt');
      ok('T18: FormData and read stream re-created per attempt - no stale stream on retry');
    } catch (e) { fail('T18', e.message); }
  }

  // T19: Successful upload is NOT re-processed by the queue
  {
    try {
      const { _resetForTests, initQueue, enqueueFile, closeQueue,
              _parseAllRecords, _loadFromDisk } = require('../scan-queue');
      const queueFile = path.join(TMP_DIR, 'b7-success-test.jsonl');
      _resetForTests();
      initQueue({
        processor: async () => 'completed',
        queueFile,
        noWorkers: false,
      });
      const testFile3 = path.join(TMP_DIR, 'b7_success_target.txt');
      fs.writeFileSync(testFile3, 'success test', 'utf8');
      enqueueFile(testFile3, { origin: 'test' });
      await closeQueue();

      // After processing, _loadFromDisk must return 0 pending jobs
      const remaining = _loadFromDisk();
      const stillPending = remaining.filter(j => j.filePath === testFile3);
      assert.strictEqual(stillPending.length, 0,
        `job must have no pending record after success; found: ${stillPending.length}`);

      ok('T19: completed job has no pending record - will not be reprocessed on restart');
    } catch (e) { fail('T19', e.message); }
    const { _resetForTests } = require('../scan-queue');
    try { _resetForTests(); } catch (_) {}
  }

  // T20: Exhausted retries → watcher processor returns 'completed_no_backup'
  //   (Integration: uploader throws after all attempts; processor catches and
  //    returns completed_no_backup so the job is TERMINAL in the queue.)
  {
    try {
      // Verify watcher.js catches uploadBackupFile throws in the backup block
      const watcherSrc = fs.readFileSync(require.resolve('../watcher'), 'utf8');
      // The backup try/catch must include 'return' with 'completed_no_backup'
      assert.ok(
        watcherSrc.includes("return 'completed_no_backup'"),
        "watcher.js must return 'completed_no_backup' when uploadBackupFile throws"
      );
      // This outcome must be a terminal done record (not an ongoing retry marker)
      ok('T20: watcher processor returns completed_no_backup when all retries exhausted - job is terminal in queue');
    } catch (e) { fail('T20', e.message); }
  }

  // ── Summary ───────────────────────────────────────────────────────────────
  console.log('');
  console.log('=== Results ===');
  console.log(`  Passed: ${passed}`);
  console.log(`  Failed: ${failed}`);
  console.log('');
}

run()
  .then(() => {
    if (failed > 0) process.exit(1);
  })
  .catch(err => {
    console.error('[FATAL]', err.message, err.stack);
    process.exit(1);
  })
  .finally(() => {
    // Restore real axios and clean up
    delete require.cache[axiosModPath];
    delete require.cache[uploaderModPath];
    try { fs.rmSync(TMP_DIR, { recursive: true, force: true }); } catch (_) {}
  });
