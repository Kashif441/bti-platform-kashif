const fs = require('fs');
const path = require('path');
const axios = require('axios');
const FormData = require('form-data');
const { agentHeaders } = require('./auth-headers');

// Explicit IPv4 127.0.0.1 prevents Windows Node.js ::1 IPv6 ECONNREFUSED
const BTI_API_BASE = process.env.BTI_API_URL || 'http://127.0.0.1:8000/api/v1';
const BACKUP_ENDPOINT = `${BTI_API_BASE}/storage/backup`;

// ── Retry configuration ───────────────────────────────────────────────────────
// Mutable so _setTestConfig can override them without reloading the module.
let MAX_UPLOAD_RETRIES  = 3;    // additional attempts after the first (total = 1 + 3 = 4)
let UPLOAD_BACKOFF_BASE = 1000; // ms — first retry delay
let UPLOAD_BACKOFF_MAX  = 15000; // ms — maximum retry delay (cap on exponential growth)

// HTTP status codes that signal a permanent client error — do not retry.
// 429 is intentionally excluded and handled separately (Retry-After support).
function _isPermanentClientError(status) {
  return status >= 400 && status < 500 && status !== 429;
}

// Cancellable sleep.  Rejects with an AbortError when signal fires.
function _sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);

    if (signal) {
      if (signal.aborted) {
        clearTimeout(timer);
        const e = new Error('Upload retry cancelled: abort signal already fired');
        e.name = 'AbortError';
        return reject(e);
      }
      signal.addEventListener('abort', () => {
        clearTimeout(timer);
        const e = new Error('Upload retry cancelled: abort signal fired');
        e.name = 'AbortError';
        reject(e);
      }, { once: true });
    }
  });
}

/**
 * Upload a file to the BTI backup endpoint.
 *
 * Retries transient failures (network errors, HTTP 5xx, HTTP 429) up to
 * MAX_UPLOAD_RETRIES times with exponential back-off.  HTTP 429 Retry-After
 * headers are respected.  Permanent 4xx errors (except 429) are not retried.
 *
 * @param {string}      filePath  Absolute path to the file to upload.
 * @param {string}      userId    User identifier forwarded to the backend.
 * @param {string}      [reason]  Reason string stored with the backup record.
 * @param {AbortSignal} [signal]  Optional abort signal; cancels a pending retry sleep.
 * @returns {Promise<object>}  Response data from the backend on success.
 * @throws  When all attempts are exhausted or on a permanent error.
 */
async function uploadBackupFile(filePath, userId, reason = 'Real-time endpoint download detection', signal) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`File does not exist: ${filePath}`);
  }

  let lastError = null;

  for (let attempt = 0; attempt <= MAX_UPLOAD_RETRIES; attempt++) {
    // Honour an abort signal between attempts (e.g. graceful shutdown).
    if (signal && signal.aborted) {
      const e = new Error('Upload cancelled: abort signal');
      e.name = 'AbortError';
      throw e;
    }

    // Back-off before every retry attempt (not before the first).
    if (attempt > 0) {
      let delayMs;
      const retryAfterHeader = lastError && lastError.response &&
        lastError.response.headers && lastError.response.headers['retry-after'];
      if (retryAfterHeader) {
        // Respect the server's Retry-After guidance, capped at the configured maximum.
        delayMs = Math.min(parseInt(retryAfterHeader, 10) * 1000, UPLOAD_BACKOFF_MAX);
      } else {
        delayMs = Math.min(UPLOAD_BACKOFF_BASE * Math.pow(2, attempt - 1), UPLOAD_BACKOFF_MAX);
      }

      const statusOrCode = (lastError && (
        (lastError.response && lastError.response.status) ||
        lastError.code ||
        lastError.message
      )) || 'unknown';
      console.warn(
        `[UPLOADER] Retry ${attempt}/${MAX_UPLOAD_RETRIES} in ${delayMs}ms ` +
        `(last error: ${statusOrCode}) for '${path.basename(filePath)}'`
      );

      try {
        await _sleep(delayMs, signal);
      } catch (sleepErr) {
        // AbortError from signal — stop retrying immediately.
        throw sleepErr;
      }
    }

    // A failed or partially-consumed stream cannot be rewound; create a fresh
    // FormData and read stream for every attempt.
    const form = new FormData();
    form.append('file', fs.createReadStream(filePath), path.basename(filePath));
    form.append('user_id', String(userId));
    form.append('reason', String(reason));

    if (attempt === 0) {
      console.log(`[UPLOADER] Streaming '${path.basename(filePath)}' to ${BACKUP_ENDPOINT} for user '${userId}'...`);
    } else {
      console.log(`[UPLOADER] Attempt ${attempt + 1}: streaming '${path.basename(filePath)}'...`);
    }

    try {
      const response = await axios.post(BACKUP_ENDPOINT, form, {
        headers: agentHeaders(form.getHeaders()),
        maxContentLength: Infinity,
        maxBodyLength: Infinity,
        timeout: 30000,
      });
      return response.data;

    } catch (err) {
      lastError = err;
      const status = err.response && err.response.status;
      const code   = err.code;

      // Permanent client error — do not retry regardless of remaining attempts.
      if (_isPermanentClientError(status)) {
        console.error(
          `[UPLOADER] Permanent failure (HTTP ${status}) for ` +
          `'${path.basename(filePath)}' — not retrying`
        );
        throw err;
      }

      // File gone between attempts — no point retrying.
      if (code === 'ENOENT') {
        console.error(
          `[UPLOADER] File not found (ENOENT) during upload of ` +
          `'${path.basename(filePath)}' — not retrying`
        );
        throw err;
      }

      if (attempt < MAX_UPLOAD_RETRIES) {
        console.warn(
          `[UPLOADER] Attempt ${attempt + 1} failed ` +
          `(${status || code || err.message}) for '${path.basename(filePath)}'`
        );
      }
    }
  }

  // All attempts exhausted.
  const status = lastError && lastError.response && lastError.response.status;
  const code   = lastError && lastError.code;
  console.error(
    `[UPLOADER] All ${MAX_UPLOAD_RETRIES + 1} attempt(s) failed ` +
    `(last: ${status || code || (lastError && lastError.message)}) ` +
    `for '${path.basename(filePath)}'`
  );
  throw lastError;
}

// ── Test helpers (never call in production) ───────────────────────────────────
function _setTestConfig(cfg) {
  if (cfg.MAX_UPLOAD_RETRIES  != null) MAX_UPLOAD_RETRIES  = cfg.MAX_UPLOAD_RETRIES;
  if (cfg.UPLOAD_BACKOFF_BASE != null) UPLOAD_BACKOFF_BASE = cfg.UPLOAD_BACKOFF_BASE;
  if (cfg.UPLOAD_BACKOFF_MAX  != null) UPLOAD_BACKOFF_MAX  = cfg.UPLOAD_BACKOFF_MAX;
}

function _resetTestConfig() {
  MAX_UPLOAD_RETRIES  = 3;
  UPLOAD_BACKOFF_BASE = 1000;
  UPLOAD_BACKOFF_MAX  = 15000;
}

module.exports = {
  uploadBackupFile,
  BACKUP_ENDPOINT,
  _setTestConfig,
  _resetTestConfig,
};
