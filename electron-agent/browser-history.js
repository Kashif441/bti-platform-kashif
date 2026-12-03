/**
 * browser-history.js
 * Reads Chrome/Edge/Brave browsing history for today using sql.js (pure JS SQLite).
 * Copies the locked History file to temp before reading - safe while browser is open.
 *
 * Returns: { http_count, unique_urls }
 */

const fs   = require('fs');
const path = require('path');
const os   = require('os');

// Chrome epoch starts Jan 1 1601; JS epoch starts Jan 1 1970
// Difference in microseconds: 11644473600 seconds × 1e6
const CHROME_EPOCH_OFFSET_US = BigInt('11644473600000000');

function todayStartChromeTime() {
    const now = new Date();
    const todayMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    return BigInt(todayMs) * BigInt(1000) + CHROME_EPOCH_OFFSET_US;
}

const HISTORY_PATHS = [
    path.join(os.homedir(), 'AppData', 'Local', 'Google', 'Chrome', 'User Data', 'Default', 'History'),
    path.join(os.homedir(), 'AppData', 'Local', 'Microsoft', 'Edge',   'User Data', 'Default', 'History'),
    path.join(os.homedir(), 'AppData', 'Local', 'BraveSoftware', 'Brave-Browser', 'User Data', 'Default', 'History'),
    // macOS
    path.join(os.homedir(), 'Library', 'Application Support', 'Google', 'Chrome', 'Default', 'History'),
    path.join(os.homedir(), 'Library', 'Application Support', 'Microsoft Edge', 'Default', 'History'),
];

let _cache = null;
let _cacheTime = 0;
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

async function collectBrowserHistory() {
    const now = Date.now();
    if (_cache && (now - _cacheTime) < CACHE_TTL_MS) {
        return _cache;
    }

    const result = { http_count: 0, unique_urls: 0 };

    // Find first existing History file
    const historyPath = HISTORY_PATHS.find(p => {
        try { return fs.existsSync(p); } catch { return false; }
    });

    if (!historyPath) {
        console.log('[BROWSER] No browser History file found - http_count/unique_urls will be 0');
        return result;
    }

    const tmpPath = path.join(os.tmpdir(), `bti_history_${Date.now()}.db`);

    try {
        // Copy locked file to temp (safe read while browser is open)
        fs.copyFileSync(historyPath, tmpPath);

        const initSqlJs = require('sql.js');
        const SQL = await initSqlJs();

        const fileBuffer = fs.readFileSync(tmpPath);
        const db = new SQL.Database(fileBuffer);

        const todayStart = todayStartChromeTime();

        const stmt = db.prepare(`
            SELECT COUNT(*) as cnt, COUNT(DISTINCT u.url) as uniq
            FROM visits v
            JOIN urls u ON v.url = u.id
            WHERE v.visit_time >= ?
        `);

        // sql.js doesn't support BigInt binding - convert to number (safe: < 2^53 for near-future dates)
        stmt.bind([Number(todayStart)]);
        if (stmt.step()) {
            const row = stmt.getAsObject();
            result.http_count  = Number(row.cnt  || 0);
            result.unique_urls = Number(row.uniq || 0);
        }
        stmt.free();
        db.close();

        console.log(`[BROWSER] History read: http_count=${result.http_count} unique_urls=${result.unique_urls}`);
    } catch (err) {
        console.log(`[BROWSER] Could not read history: ${err.message}`);
    } finally {
        try { fs.unlinkSync(tmpPath); } catch {}
    }

    _cache = result;
    _cacheTime = now;
    return result;
}

module.exports = { collectBrowserHistory };
