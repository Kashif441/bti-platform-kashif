'use strict';

/*
 * BTI Persistent Scan Queue - Phase 1
 *
 * Delivery guarantee: at-least-once.
 *   • A job is re-processed after a restart whenever its done record was not
 *     durably written before the process ended.
 *   • If the processor succeeds but the done record write fails, the job is kept
 *     unresolved in this process (blocked from re-loading) and will be retried on
 *     the next restart.  _persistErrors is incremented for visibility.
 *   • DELIVERY_UNKNOWN is an explicit terminal outcome returned by the processor.
 *     The done record is written normally; on compaction, the enqueue+done pair is
 *     preserved as an audit record so the history is never silently dropped.
 *
 * Compaction safety (Windows/NTFS):
 *   writeFileSync is NOT crash-atomic on NTFS.  The compact file is therefore
 *   written to a .new sibling and validated (strict sentinel check) before the
 *   canonical file is replaced.  Validation failure discards .new and leaves the
 *   original canonical file intact.  If .new is invalid and _queueFile is also
 *   absent, .bak is restored.
 *
 * File parsers - two distinct policies:
 *
 *   _parseAllRecords (tolerant)
 *     Skips lines that do not parse as JSON.  Used for ordinary JSONL recovery
 *     (_loadFromDisk) where partial records from a mid-write crash are expected
 *     and should be silently dropped.
 *
 *   _isValidCompactFileStrict (strict)
 *     Every non-empty line must parse as valid JSON.  enqueue and done records
 *     must carry a jobId.  The compact_complete sentinel must appear exactly once
 *     and must be the final record; any record after it is rejected.  Used
 *     exclusively when validating .new compact files in _compact and
 *     _repairQueueFile.  A compact file that passes tolerant validation but
 *     contains a corrupt middle record would still fail strict validation and
 *     would not be promoted.
 *
 * Outstanding-job capacity (MAX_TOTAL_JOBS):
 *   _pendingPaths is populated with ALL unresolved file paths from disk at
 *   startup (_loadAllPathsFromDisk), not only the ones promoted into _memQueue.
 *   This ensures the capacity check and duplicate detection in enqueueFile
 *   cover disk-only overflow jobs after a restart.  _memQueue remains bounded
 *   by MAX_MEMORY_QUEUE; the extra paths in _pendingPaths do not cause extra
 *   memory allocations beyond one Set<string>.
 *
 * Initialization guard:
 *   initQueue throws if called a second time on the same module instance.
 *   This prevents a second worker pool from being spawned and the first set of
 *   workers from being permanently orphaned.  Call _resetForTests() first if
 *   re-initialization is required (test use only).
 */

const fs     = require('fs');
const os     = require('os');
const path   = require('path');
const crypto = require('crypto');

// ── Constants (overridable in tests via _setTestConfig) ───────────────────────
let MAX_SCAN_WORKERS = 2;
let MAX_MEMORY_QUEUE = 50;   // in-memory queue capacity
let MAX_TOTAL_JOBS   = 500;  // total outstanding jobs (memory + disk)
let INITIAL_READ     = 65536;
let EXTEND_READ      = 65536;

// Sentinel written as the final record of every compact file.
// Its presence proves the writeFileSync completed.
const COMPACT_SENTINEL = 'compact_complete';

// ── Queue file location ───────────────────────────────────────────────────────
function _queueFilePath() {
  const dataDir = process.env.APPDATA
    || (process.platform === 'darwin'
        ? path.join(os.homedir(), 'Library', 'Application Support')
        : path.join(os.homedir(), '.config'));
  return path.join(dataDir, 'BTIAgent', 'scan-queue.jsonl');
}

// ── State ─────────────────────────────────────────────────────────────────────
let _queueFile        = null;
let _pendingPaths     = null;  // Set<string> - dedup + capacity guard for ALL outstanding jobs
let _activePaths      = null;  // Set<string> - paths a worker is actively processing
let _persistFailPaths = null;  // Set<string> - processor succeeded, done record failed
let _memQueue         = null;  // Array - MEMORY_PENDING jobs (bounded by MAX_MEMORY_QUEUE)
let _activeScanCount  = 0;
let _diskJobCount     = 0;     // bookkeeping only; not authoritative after restart
let _closed           = false;
let _noWorkers        = false;

// Notification system - bounded to MAX_SCAN_WORKERS slots
let _wakeCount      = 0;
let _waiters        = [];
let _drainResolvers = [];
let _processor      = null;

// Error accounting
let _persistErrors  = 0;  // done record writes that failed after processor success

// Fault injection for tests only
let _failDoneRecords = false;  // when true, _appendRecords throws on 'done' records

// Worker generation counter - incremented by _resetForTests so orphaned workers
// can detect they belong to a stale session and exit without touching current state.
let _generation = 0;

// ── Notification helpers ──────────────────────────────────────────────────────
function _notifyWorker() {
  if (_waiters.length > 0) {
    _waiters.shift()();
  } else {
    _wakeCount++;
  }
}

async function _waitForNotification() {
  if (_wakeCount > 0) { _wakeCount--; return; }
  await new Promise(resolve => _waiters.push(resolve));
}

// ── JSONL helpers ─────────────────────────────────────────────────────────────
function _appendRecords(records) {
  for (const rec of records) {
    if (_failDoneRecords && rec.type === 'done') {
      throw new Error('injected done-record failure');
    }
    fs.appendFileSync(_queueFile, JSON.stringify(rec) + '\n', 'utf8');
  }
}

/*
 * Tolerant JSONL parser.
 * Skips lines that cannot be parsed as JSON - intentional behaviour for
 * ordinary queue recovery where the last write may have been truncated.
 * NOT used for compact-file validation; see _isValidCompactFileStrict below.
 */
function _parseAllRecords(filePath) {
  const fp = filePath || _queueFile;
  if (!fp || !fs.existsSync(fp)) return [];

  try { if (fs.statSync(fp).isDirectory()) return []; } catch (_) {}

  const rawBuffers = [];
  let fd;
  try {
    fd = fs.openSync(fp, 'r');
  } catch (_) {
    return [];
  }

  try {
    let buf = Buffer.alloc(INITIAL_READ);
    let bytesRead = fs.readSync(fd, buf, 0, INITIAL_READ, 0);
    if (bytesRead === 0) return [];
    rawBuffers.push(buf.slice(0, bytesRead));
    let offset = bytesRead;

    while (bytesRead === (rawBuffers.length === 1 ? INITIAL_READ : EXTEND_READ)) {
      buf = Buffer.alloc(EXTEND_READ);
      bytesRead = fs.readSync(fd, buf, 0, EXTEND_READ, offset);
      if (bytesRead === 0) break;
      rawBuffers.push(buf.slice(0, bytesRead));
      offset += bytesRead;
    }
  } finally {
    fs.closeSync(fd);
  }

  // Decode once - safe across multibyte boundaries
  const combined = Buffer.concat(rawBuffers).toString('utf8');
  const lines = combined.split('\n').filter(l => l.trim() !== '');

  const records = [];
  for (const line of lines) {
    try { records.push(JSON.parse(line)); } catch (_) { /* skip corrupt line */ }
  }
  return records;
}

// ── Compact-file validation - tolerant (kept for reference) ──────────────────
/*
 * Tolerant check: last parseable record must be the sentinel.
 * Does NOT guarantee that records before the sentinel are well-formed.
 * No longer used for compaction; retained for external callers that need the
 * softer check and to avoid breaking any existing test that calls it directly.
 */
function _isValidCompactFile(filePath) {
  const records = _parseAllRecords(filePath);
  if (records.length === 0) return false;
  const last = records[records.length - 1];
  return last && last.type === COMPACT_SENTINEL;
}

// ── Compact-file validation - strict ─────────────────────────────────────────
/*
 * Strict check used by _repairQueueFile and _compact.
 *
 * Supported record types (allowlist - unknown types are rejected):
 *   enqueue         - one per pending job; fields: jobId, filePath, fileSize,
 *                     fileMtime, enqueuedAt, origin (all required, typed)
 *   done            - only for DELIVERY_UNKNOWN audit pairs; fields: jobId,
 *                     completedAt, outcome (all required, typed); jobId must
 *                     reference a prior enqueue in this file
 *   compact_complete - sentinel; field: timestamp (number, required); exactly
 *                     one, must be the final record
 *
 * Additional rules:
 *   • Every non-empty line must parse as valid JSON.
 *   • Unknown record types are rejected (enforced by switch default).
 *   • Duplicate enqueue for the same jobId is rejected.
 *   • A done record for a jobId that has no preceding enqueue is rejected.
 *   • A done record for a jobId that already has a done is rejected.
 *   • Any record after the sentinel is rejected.
 *   • Duplicate sentinels are rejected.
 *   • A file with no sentinel fails.
 *
 * Uses fs.readFileSync - compact files are bounded in size
 * (MAX_TOTAL_JOBS × ~200 bytes ≈ 100 KB at most) so a single synchronous
 * read is acceptable.
 */
function _isValidCompactFileStrict(filePath) {
  const fp = filePath || _queueFile;
  if (!fp) return false;

  let content;
  try {
    if (!fs.existsSync(fp)) return false;
    if (fs.statSync(fp).isDirectory()) return false;
    content = fs.readFileSync(fp, 'utf8');
  } catch (_) {
    return false;
  }

  const lines = content.split('\n').filter(l => l.trim() !== '');
  if (lines.length === 0) return false;

  let sentinelSeen     = false;
  const seenEnqueueIds = new Set();  // jobIds for which an enqueue was validated
  const seenDoneIds    = new Set();  // jobIds for which a done was validated

  for (const line of lines) {
    let rec;
    try { rec = JSON.parse(line); } catch (_) {
      return false; // non-parseable line
    }

    if (sentinelSeen) return false; // any record after the sentinel

    switch (rec.type) {
      case COMPACT_SENTINEL:
        if (typeof rec.timestamp !== 'number') return false;
        sentinelSeen = true;
        break;

      case 'enqueue':
        if (!rec.jobId        || typeof rec.jobId        !== 'string') return false;
        if (!rec.filePath     || typeof rec.filePath     !== 'string') return false;
        if (typeof rec.fileSize   !== 'number') return false;
        if (typeof rec.fileMtime  !== 'number') return false;
        if (typeof rec.enqueuedAt !== 'number') return false;
        if (!rec.origin       || typeof rec.origin       !== 'string') return false;
        if (seenEnqueueIds.has(rec.jobId)) return false; // duplicate enqueue
        seenEnqueueIds.add(rec.jobId);
        break;

      case 'done':
        if (!rec.jobId        || typeof rec.jobId        !== 'string') return false;
        if (typeof rec.completedAt !== 'number') return false;
        if (!rec.outcome      || typeof rec.outcome      !== 'string') return false;
        if (!seenEnqueueIds.has(rec.jobId)) return false; // done without prior enqueue
        if (seenDoneIds.has(rec.jobId))    return false;  // duplicate done
        seenDoneIds.add(rec.jobId);
        break;

      default:
        return false; // unknown record type
    }
  }

  return sentinelSeen; // must have seen exactly one sentinel
}

// ── Repair helpers (.bak / .new) ──────────────────────────────────────────────
/*
 * Recovery priorities (all validation uses the strict check):
 *   1. .new exists and passes strict validation  → promote .new, discard .bak
 *   2. .new exists but fails strict validation   → discard .new
 *      2a. If _queueFile is now absent, restore .bak (if present)
 *      2b. Otherwise leave _queueFile as-is
 *   3. No .new, .bak present, _queueFile absent  → restore .bak
 *   4. No .new, .bak present, _queueFile present → orphaned .bak; leave it
 *
 * We never delete .bak before confirming the new canonical file is usable.
 */
function _repairQueueFile() {
  const newPath = _queueFile + '.new';
  const bakPath = _queueFile + '.bak';

  if (fs.existsSync(newPath)) {
    if (_isValidCompactFileStrict(newPath)) {
      // .new is complete and strictly valid - promote it
      if (fs.existsSync(_queueFile)) fs.renameSync(_queueFile, bakPath);
      fs.renameSync(newPath, _queueFile);
      // .bak is now the old canonical - only delete after the new one is in place
      if (fs.existsSync(bakPath)) fs.unlinkSync(bakPath);
    } else {
      // .new failed strict validation - discard it; preserve _queueFile
      try { fs.unlinkSync(newPath); } catch (_) {}
      // If _queueFile is absent (crash after rename _queueFile→.bak, before .new→_queueFile),
      // .bak is the last known-good copy - restore it.
      if (fs.existsSync(bakPath) && !fs.existsSync(_queueFile)) {
        fs.renameSync(bakPath, _queueFile);
      }
    }
  } else if (fs.existsSync(bakPath) && !fs.existsSync(_queueFile)) {
    // No .new, only .bak - restore it
    fs.renameSync(bakPath, _queueFile);
  }
  // If both _queueFile and .bak exist with no .new: .bak is an orphan from a
  // previously interrupted compaction; leave it and use _queueFile.
}

// ── Disk load: return all unresolved (pending) jobs ───────────────────────────
function _loadFromDisk() {
  if (!fs.existsSync(_queueFile)) return [];

  const records  = _parseAllRecords();
  const byJobId  = new Map();

  for (const rec of records) {
    if (!rec.jobId) continue;             // compact_complete, unknown → skip
    if (rec.type === 'enqueue') {
      byJobId.set(rec.jobId, rec);
    } else if (rec.type === 'done') {
      byJobId.delete(rec.jobId);          // any done outcome is terminal
    }
  }

  return Array.from(byJobId.values());
}

// ── Seed _pendingPaths with ALL unresolved disk paths (init-only) ─────────────
/*
 * Ensures MAX_TOTAL_JOBS and duplicate detection cover disk-overflow jobs that
 * are not yet promoted into _memQueue.  Called once during initQueue, before
 * _maybeLoadFromDisk.  Does not modify _memQueue or _activePaths.
 *
 * Existing jobs beyond the configured MAX_TOTAL_JOBS are added to _pendingPaths
 * unchanged - no jobs are dropped to satisfy the limit.  New admissions are
 * rejected until the count falls below the limit.
 */
function _loadAllPathsFromDisk() {
  const diskJobs = _loadFromDisk();
  for (const job of diskJobs) {
    _pendingPaths.add(job.filePath);
  }
}

// ── Compaction ────────────────────────────────────────────────────────────────
/*
 * Strategy:
 *   1. Read current records.
 *   2. Build compact content: enqueue records for pending jobs +
 *      enqueue+done pairs for DELIVERY_UNKNOWN jobs (audit preservation) +
 *      sentinel line.
 *   3. Write to .new.
 *   4. Strictly validate .new - if invalid, delete .new and throw.
 *   5. Atomic swap: _queueFile → .bak, .new → _queueFile, delete .bak.
 *
 * A crash at step 3 (partial .new) leaves .new invalid; _repairQueueFile
 * discards it on next startup and the original _queueFile is preserved.
 * A crash at step 5 after the first rename leaves _queueFile missing;
 * _repairQueueFile promotes the valid .new.
 */
function _compact() {
  const records       = _parseAllRecords();
  const pendingMap    = new Map();   // jobId → enqueue record (no done)
  const enqueueMap    = new Map();   // jobId → enqueue record (all)
  const duDoneMap     = new Map();   // jobId → done record (delivery_unknown)

  for (const rec of records) {
    if (!rec.jobId) continue;
    if (rec.type === 'enqueue') {
      enqueueMap.set(rec.jobId, rec);
      pendingMap.set(rec.jobId, rec);
    } else if (rec.type === 'done') {
      pendingMap.delete(rec.jobId);
      if (rec.outcome === 'delivery_unknown') {
        duDoneMap.set(rec.jobId, rec);
      }
    }
  }

  let content = '';

  // Pending jobs: enqueue record only
  for (const job of pendingMap.values()) {
    const { type: _t, ...fields } = job;
    content += JSON.stringify({ type: 'enqueue', ...fields }) + '\n';
  }

  // DELIVERY_UNKNOWN audit: enqueue + done pair so history is never silently lost
  for (const [jobId, done] of duDoneMap) {
    const enq = enqueueMap.get(jobId);
    if (enq) {
      const { type: _t, ...fields } = enq;
      content += JSON.stringify({ type: 'enqueue', ...fields }) + '\n';
    }
    content += JSON.stringify(done) + '\n';
  }

  // Sentinel - proves this file was fully written
  content += JSON.stringify({ type: COMPACT_SENTINEL, timestamp: Date.now() }) + '\n';

  const newPath = _queueFile + '.new';
  const bakPath = _queueFile + '.bak';

  fs.writeFileSync(newPath, content, 'utf8');

  // Strictly validate before promoting - guards against truncated writeFileSync
  if (!_isValidCompactFileStrict(newPath)) {
    try { fs.unlinkSync(newPath); } catch (_) {}
    throw new Error('compact: .new failed strict validation - original preserved');
  }

  // Atomic swap: original → .bak, .new → canonical, then remove .bak
  if (fs.existsSync(_queueFile)) fs.renameSync(_queueFile, bakPath);
  fs.renameSync(newPath, _queueFile);
  if (fs.existsSync(bakPath)) fs.unlinkSync(bakPath);
}

// ── Promote PERSISTED_PENDING jobs to in-memory queue ─────────────────────────
function _maybeLoadFromDisk() {
  if (_closed) return;
  if (_memQueue.length >= MAX_MEMORY_QUEUE) return;

  const diskJobs = _loadFromDisk();
  for (const job of diskJobs) {
    const inMemory = _memQueue.some(j => j.filePath === job.filePath);
    if (inMemory
        || _activePaths.has(job.filePath)
        || _persistFailPaths.has(job.filePath)) continue;
    if (_memQueue.length >= MAX_MEMORY_QUEUE) break;
    _pendingPaths.add(job.filePath);  // no-op for paths already tracked by _loadAllPathsFromDisk
    _memQueue.push(job);
    _notifyWorker();
  }
}

// ── Worker loop ───────────────────────────────────────────────────────────────
async function _workerLoop() {
  const myGeneration = _generation;
  while (true) {
    await _waitForNotification();

    // If _resetForTests() incremented _generation, this worker belongs to a
    // stale session - exit without accessing any (now-reset) state.
    if (_generation !== myGeneration) break;
    if (_closed && _memQueue.length === 0) break;

    const job = _memQueue.shift();
    if (!job) continue;

    _activeScanCount++;
    _activePaths.add(job.filePath);
    const ctrl = new AbortController();

    // --- Processor ---
    let processorOutcome = null;
    let processorError   = null;
    let doneWritten      = false;
    let persistFailed    = false;

    try {
      processorOutcome = await _processor(job, ctrl.signal);
    } catch (err) {
      processorError = err;
    }

    // --- Write completion record ---
    if (processorError === null) {
      // Processor succeeded - attempt to write done record.
      // If this fails: job outcome is NOT recorded as error; job stays unresolved
      // so at-least-once processing is preserved on restart.
      try {
        _appendRecords([{
          type:        'done',
          jobId:       job.jobId,
          completedAt: Date.now(),
          outcome:     processorOutcome || 'completed',
        }]);
        doneWritten = true;
      } catch (_) {
        // Persistence failed after processor succeeded.
        persistFailed = true;
        _persistErrors++;
        // Job has no done record - it will be reprocessed on next restart.
        // In this process lifetime it is blocked from re-loading (see below).
      }
    } else {
      // Processor failed - write done record with error/aborted outcome.
      const outcome = (processorError.name === 'AbortError') ? 'aborted' : 'error';
      try {
        _appendRecords([{
          type:        'done',
          jobId:       job.jobId,
          completedAt: Date.now(),
          outcome,
          error:       processorError.message || 'unknown',
        }]);
        doneWritten = true;
      } catch (_) {
        // Both processor and done record failed.
        // Job remains on disk unresolved; at-least-once: retried on restart.
      }
    }

    // --- Ownership cleanup (always runs) ---
    _activeScanCount--;
    _activePaths.delete(job.filePath);

    if (persistFailed) {
      // Processor succeeded but done record could not be written.
      // Block re-loading in this process to prevent duplicate processing.
      // _pendingPaths is NOT cleared - dedup guard stays active.
      // Job will be recovered and retried on next process start.
      _persistFailPaths.add(job.filePath);
      // Do NOT decrement _diskJobCount - job is still on disk without a done record.
      // Do NOT call _maybeLoadFromDisk - no capacity freed.
    } else {
      _pendingPaths.delete(job.filePath);
      _diskJobCount = Math.max(0, _diskJobCount - 1);
      _maybeLoadFromDisk();
    }

    // Fire drain gate if all in-memory work is done
    if (_activeScanCount === 0 && _memQueue.length === 0) {
      for (const resolve of _drainResolvers) resolve();
      _drainResolvers = [];
    }
  }
}

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Initialize the queue. Must be called once before enqueueFile().
 * Throws if called a second time on the same module instance - call
 * _resetForTests() first if re-initialization is required (test use only).
 *
 * @param {object}   opts
 * @param {function} opts.processor  async (job, signal) => outcome string
 * @param {string}   [opts.queueFile]  override file path (for tests)
 * @param {boolean}  [opts.noWorkers]  skip spawning workers (for tests)
 */
function initQueue(opts) {
  if (_pendingPaths !== null) {
    throw new Error(
      'initQueue: already initialized; call _resetForTests() to reinitialize'
    );
  }

  if (!opts || typeof opts.processor !== 'function') {
    throw new Error('initQueue: opts.processor must be a function');
  }

  _processor        = opts.processor;
  _queueFile        = opts.queueFile || _queueFilePath();
  _noWorkers        = !!opts.noWorkers;
  _pendingPaths     = new Set();
  _activePaths      = new Set();
  _persistFailPaths = new Set();
  _memQueue         = [];
  _activeScanCount  = 0;
  _diskJobCount     = 0;
  _closed           = false;
  _wakeCount        = 0;
  _waiters          = [];
  _drainResolvers   = [];
  _persistErrors    = 0;

  const dir = path.dirname(_queueFile);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

  _repairQueueFile();

  // Populate _pendingPaths with ALL unresolved disk paths before promoting any
  // to _memQueue.  This ensures MAX_TOTAL_JOBS and duplicate detection cover
  // disk-only overflow jobs that would otherwise be invisible to enqueueFile.
  _loadAllPathsFromDisk();

  // Promote up to MAX_MEMORY_QUEUE of those paths into the in-memory queue.
  _maybeLoadFromDisk();

  if (!_noWorkers) {
    for (let i = 0; i < MAX_SCAN_WORKERS; i++) {
      _workerLoop().catch(() => {});
    }
  }
}

/**
 * Admit a file for scanning.
 * Returns { admitted: boolean, reason?: string, state?: string }.
 *
 * Memory bounds:
 *   _pendingPaths.size ≤ MAX_TOTAL_JOBS (500 paths, ~130 KB worst case).
 *   _memQueue.length   ≤ MAX_MEMORY_QUEUE (50 job objects, ~25 KB typical).
 *   Jobs beyond MAX_MEMORY_QUEUE are PERSISTED_PENDING (disk only).
 *   Jobs beyond MAX_TOTAL_JOBS are rejected (new jobs only - existing jobs
 *   that survive a restart are never dropped to satisfy the limit).
 */
function enqueueFile(filePath, meta) {
  if (_closed)        return { admitted: false, reason: 'queue_closed' };
  if (!_pendingPaths) return { admitted: false, reason: 'not_initialized' };

  if (_pendingPaths.has(filePath)) {
    return { admitted: false, reason: 'duplicate' };
  }

  // Enforce total outstanding-job bound BEFORE writing the enqueue record.
  // _pendingPaths includes memory-pending, active, persist-fail, and all
  // disk-pending paths (populated at startup by _loadAllPathsFromDisk).
  if (_pendingPaths.size >= MAX_TOTAL_JOBS) {
    return { admitted: false, reason: 'capacity_exceeded' };
  }

  const jobId = crypto.randomUUID();
  const job = {
    jobId,
    filePath,
    fileSize:   meta && meta.fileSize  != null ? meta.fileSize  : 0,
    fileMtime:  meta && meta.fileMtime != null ? meta.fileMtime : 0,
    enqueuedAt: Date.now(),
    origin:     (meta && meta.origin)  || 'watcher',
  };

  try {
    _appendRecords([{ type: 'enqueue', ...job }]);
    _diskJobCount++;
  } catch (err) {
    return { admitted: false, reason: 'persist_failed', error: err.message };
  }

  _pendingPaths.add(filePath);

  if (_memQueue.length < MAX_MEMORY_QUEUE) {
    _memQueue.push(job);
    _notifyWorker();
    return { admitted: true, state: 'MEMORY_PENDING' };
  }

  return { admitted: true, state: 'PERSISTED_PENDING' };
}

/**
 * Close the queue.
 * Workers drain current in-memory work, then stop.
 * Disk-only overflow is NOT drained - it is returned as PERSISTED_FOR_RESTART.
 * Returns { outcome: 'DRAINED' | 'PERSISTED_FOR_RESTART' }.
 */
async function closeQueue() {
  _closed = true;

  for (let i = 0; i < MAX_SCAN_WORKERS; i++) {
    _notifyWorker();
  }

  if (_activeScanCount > 0 || _memQueue.length > 0) {
    await new Promise(resolve => _drainResolvers.push(resolve));
  }

  const diskPending = _loadFromDisk().length;
  if (diskPending > 0) {
    return { outcome: 'PERSISTED_FOR_RESTART' };
  }
  return { outcome: 'DRAINED' };
}

/** Returns current queue statistics. */
function queueStats() {
  return {
    memoryPending:    _memQueue         ? _memQueue.length         : 0,
    activeScanCount:  _activeScanCount,
    diskJobCount:     _diskJobCount,
    totalTracked:     _pendingPaths     ? _pendingPaths.size     : 0,
    persistErrors:    _persistErrors,
    persistFailPaths: _persistFailPaths ? _persistFailPaths.size : 0,
    closed:           _closed,
  };
}

// ── Test helpers (never call in production) ───────────────────────────────────
function _resetForTests() {
  // Reject reset while any worker is mid-processor.
  // A worker between _activeScanCount++ and _activeScanCount-- will resume
  // from its `await _processor(...)` and touch module-level state (_queueFile,
  // _pendingPaths, _memQueue, _activeScanCount) after the reset has nulled it,
  // corrupting both the old and any newly initialised session.
  // The generation check cannot help here - it only fires at the top of the
  // NEXT loop iteration, after the worker has already done its damage.
  // Callers must closeQueue() and await it before calling _resetForTests().
  if (_activeScanCount > 0) {
    throw new Error(
      '_resetForTests: ' + _activeScanCount + ' processor(s) still active; ' +
      'call closeQueue() and await it before resetting'
    );
  }

  // Invalidate any workers from the previous session by advancing the generation
  // counter.  Collect stale waiters first so they can be released AFTER the
  // state reset, ensuring they observe _generation !== myGeneration and break
  // without touching the freshly-reset state.
  _generation++;
  const staleWaiters = _waiters ? [..._waiters] : [];

  _queueFile        = null;
  _pendingPaths     = null;
  _activePaths      = null;
  _persistFailPaths = null;
  _memQueue         = null;
  _activeScanCount  = 0;
  _diskJobCount     = 0;
  _closed           = false;
  _wakeCount        = 0;
  _waiters          = [];
  _drainResolvers   = [];
  _processor        = null;
  _noWorkers        = false;
  _persistErrors    = 0;
  _failDoneRecords  = false;
  MAX_SCAN_WORKERS  = 2;
  MAX_MEMORY_QUEUE  = 50;
  MAX_TOTAL_JOBS    = 500;
  INITIAL_READ      = 65536;
  EXTEND_READ       = 65536;

  // Wake stale workers after the full state reset so they execute the generation
  // check against already-updated _generation and exit cleanly.
  for (const resolve of staleWaiters) resolve();
}

function _setTestConfig(cfg) {
  if (cfg.MAX_SCAN_WORKERS  != null) MAX_SCAN_WORKERS  = cfg.MAX_SCAN_WORKERS;
  if (cfg.MAX_MEMORY_QUEUE  != null) MAX_MEMORY_QUEUE  = cfg.MAX_MEMORY_QUEUE;
  if (cfg.MAX_TOTAL_JOBS    != null) MAX_TOTAL_JOBS    = cfg.MAX_TOTAL_JOBS;
  if (cfg.INITIAL_READ      != null) INITIAL_READ      = cfg.INITIAL_READ;
  if (cfg.EXTEND_READ       != null) EXTEND_READ       = cfg.EXTEND_READ;
  if (cfg.failDoneRecords   != null) _failDoneRecords  = cfg.failDoneRecords;
}

module.exports = {
  initQueue,
  enqueueFile,
  closeQueue,
  queueStats,
  _resetForTests,
  _setTestConfig,
  _parseAllRecords,
  _loadFromDisk,
  _loadAllPathsFromDisk,
  _compact,
  _isValidCompactFile,
  _isValidCompactFileStrict,
  _repairQueueFile,
};
