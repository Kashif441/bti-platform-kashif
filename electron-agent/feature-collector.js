/**
 * feature-collector.js
 * Collects real Windows behavioral features from Event Logs via PowerShell.
 * Reads 13 CERT v4.2 features for the current Windows user.
 *
 * Requires Windows Security Audit Logging enabled for full accuracy.
 * Falls back gracefully if permissions are insufficient.
 *
 * Enable auditing (run as admin once):
 *   auditpol /set /subcategory:"Logon" /success:enable
 *   auditpol /set /subcategory:"Logoff" /success:enable
 *   auditpol /set /subcategory:"File System" /success:enable
 *   auditpol /set /subcategory:"Process Creation" /success:enable
 *   auditpol /set /subcategory:"Removable Storage" /success:enable
 */

const { execFile } = require('child_process');
const os = require('os');
const { collectBrowserHistory } = require('./browser-history');

const USERNAME = os.userInfo().username;

// BTI platform email for this endpoint user - used as user_id in storage backups
// so files appear under the correct account in the Storage Vault.
// Set via BTI_USER_EMAIL env var or falls back to machine username.
const USER_EMAIL = process.env.BTI_USER_EMAIL || USERNAME;

// Cache: avoid re-running expensive PowerShell queries within same minute
let _cache = null;
let _cacheTime = 0;
const CACHE_TTL_MS = 60 * 1000; // 1 minute

// In-flight deduplication: simultaneous collectFeatures() calls share one
// PowerShell execution instead of spawning multiple processes.
let _inFlight = null;

/**
 * Runs a PowerShell command string and returns a Promise resolving to trimmed stdout.
 * Uses execFile (non-blocking) with windowsHide:true so no console window appears.
 * Resolves to '' on any error (permission denied, timeout, non-zero exit, etc.).
 * Timed-out processes are automatically killed by execFile's timeout option.
 */
function runPS(script) {
    return new Promise((resolve) => {
        execFile(
            'powershell',
            ['-NoProfile', '-NonInteractive', '-Command', script],
            { timeout: 10000, encoding: 'utf8', windowsHide: true, maxBuffer: 512 * 1024 },
            (err, stdout) => resolve(err ? '' : stdout.trim())
        );
    });
}

/**
 * Runs a multi-line PowerShell script via a temp file.
 * More reliable for complex queries with special characters.
 * Returns a Promise resolving to trimmed stdout, or '' on any error.
 * Timed-out processes are automatically killed by execFile's timeout option.
 */
function runPSScript(lines) {
    return new Promise((resolve) => {
        const script = lines.join('\n');
        const tmpPath = os.tmpdir() + '\\bti_feat.ps1';
        try {
            require('fs').writeFileSync(tmpPath, script, 'utf8');
        } catch {
            resolve('');
            return;
        }
        execFile(
            'powershell',
            ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', tmpPath],
            { timeout: 15000, encoding: 'utf8', windowsHide: true, maxBuffer: 512 * 1024 },
            (err, stdout) => {
                try { require('fs').unlinkSync(tmpPath); } catch {}
                resolve(err ? '' : stdout.trim());
            }
        );
    });
}

/**
 * Parse a numeric PowerShell output line, return 0 if NaN/empty.
 */
function parseNum(s) {
    const n = parseInt(s, 10);
    return isNaN(n) ? 0 : n;
}

/**
 * Non-admin fallback: collects partial features without Security Event Log access.
 * Uses process list, uptime, and driver log (all readable by standard users).
 */
async function collectFallbackFeatures() {
    const fallback = {};

    try {
        // Count running EXE processes for this user - readable by all users
        const procOut = await runPS(
            `(Get-Process | Where-Object {$_.SessionId -eq (Get-Process -PID $PID).SessionId}).Count`
        );
        const procCount = parseNum(procOut);
        fallback.exe_file_count = procCount > 0 ? procCount : 0;

        // System uptime in hours → rough proxy for session length
        // At minimum 1 login for the current session
        fallback.login_count  = 1;
        fallback.logoff_count = 0;
        fallback.session_ratio = 0.0;

        // After-hours flag based on current time
        const h = new Date().getHours();
        const afterHours = h < 8 || h >= 18;
        fallback.after_hours_logins = afterHours ? 1 : 0;
        fallback.after_hrs_ratio    = afterHours ? 1.0 : 0.0;

        // Device events from DriverFrameworks log - readable without admin
        const devOut = await runPS(
            `try { @(Get-WinEvent -FilterHashtable @{LogName='Microsoft-Windows-DriverFrameworks-UserMode/Operational'; StartTime=(Get-Date).Date} -ErrorAction SilentlyContinue).Count } catch { 0 }`
        );
        fallback.device_events = parseNum(devOut);

        // logoff_count: Event 1534 (profile unloaded) + 1530 (unload started) - no admin needed
        const logoffOut = await runPSScript([
            `$today = (Get-Date).Date`,
            `$count = 0`,
            `try {`,
            `  $evts = Get-WinEvent -FilterHashtable @{LogName='Microsoft-Windows-User Profile Service/Operational'; Id=1534; StartTime=$today} -ErrorAction SilentlyContinue`,
            `  $count = if ($evts) { @($evts).Count } else { 0 }`,
            `} catch {}`,
            `Write-Output $count`,
        ]);
        fallback.logoff_count = parseNum(logoffOut);

        console.log('[FEATURES] Using fallback (no Security log access) - logoff from UserProfileService log');
    } catch {
        fallback.login_count = 1;
    }

    return fallback;
}

/**
 * Collect real Windows behavioral features for today.
 * Returns a Promise resolving to an object with all 13 CERT features.
 *
 * Concurrent callers share one in-flight PowerShell execution:
 * if a collection is already running, subsequent calls return the same Promise
 * rather than spawning additional PowerShell processes.
 */
async function collectFeatures() {
    const now = Date.now();
    if (_cache && (now - _cacheTime) < CACHE_TTL_MS) {
        return _cache;
    }

    // Return the existing Promise if a collection is already in progress.
    if (_inFlight) return _inFlight;

    _inFlight = (async () => {
        console.log('[FEATURES] Collecting real Windows behavioral features...');

        // Single PS script - all queries in one call to reduce overhead
        const raw = await runPSScript([
            `$user = '${USERNAME}'`,
            `$today = (Get-Date).Date`,
            `$tomorrow = $today.AddDays(1)`,
            `$afterHoursStart = 18`,
            `$afterHoursEnd   = 8`,
            ``,
            `# Security log queries - may return 0 if audit policy not enabled`,
            `$secEvents = @()`,
            `try {`,
            `    $secEvents = Get-WinEvent -FilterHashtable @{`,
            `        LogName='Security'; StartTime=$today; EndTime=$tomorrow`,
            `    } -ErrorAction SilentlyContinue`,
            `} catch {}`,
            ``,
            `# Event ID 4624 = Logon`,
            `$logons = @($secEvents | Where-Object {`,
            `    $_.Id -eq 4624 -and $_.Properties[5].Value -like "*$user*"`,
            `})`,
            `$loginCount = $logons.Count`,
            ``,
            `# After-hours logons (before 08:00 or after 18:00)`,
            `$afterHrsLogins = @($logons | Where-Object {`,
            `    $_.TimeCreated.Hour -lt $afterHoursEnd -or $_.TimeCreated.Hour -ge $afterHoursStart`,
            `}).Count`,
            ``,
            `# Event ID 4634 = Logoff`,
            `$logoffCount = @($secEvents | Where-Object {`,
            `    $_.Id -eq 4634 -and $_.Properties[1].Value -like "*$user*"`,
            `}).Count`,
            ``,
            `# Event ID 4663 = File System Object Access (needs audit policy)`,
            `$fileOpsCount = @($secEvents | Where-Object {`,
            `    $_.Id -eq 4663`,
            `}).Count`,
            ``,
            `# Event ID 4688 = Process Creation (needs audit policy)`,
            `$allProcs = @($secEvents | Where-Object {`,
            `    $_.Id -eq 4688`,
            `})`,
            `$exeFileCount = @($allProcs | Where-Object {`,
            `    $_.Message -like '*.exe*'`,
            `}).Count`,
            ``,
            `# Removable storage events (Event ID 6416 = PnP device, or 4663 on removable)`,
            `$deviceEvents = 0`,
            `try {`,
            `    $deviceEvents = @(Get-WinEvent -FilterHashtable @{`,
            `        LogName='Microsoft-Windows-DriverFrameworks-UserMode/Operational'`,
            `        StartTime=$today`,
            `    } -ErrorAction SilentlyContinue).Count`,
            `} catch {}`,
            ``,
            `# Derive ratios`,
            `$sessionRatio   = if ($loginCount -gt 0) { [math]::Round($logoffCount / [math]::Max($loginCount,1), 4) } else { 0 }`,
            `$afterHrsRatio  = if ($loginCount -gt 0) { [math]::Round($afterHrsLogins / [math]::Max($loginCount,1), 4) } else { 0 }`,
            ``,
            `# Output CSV line for easy parsing`,
            `Write-Output "$loginCount,$afterHrsLogins,$logoffCount,$fileOpsCount,$exeFileCount,$deviceEvents,$sessionRatio,$afterHrsRatio"`,
        ]);

        let features = {
            login_count: 0,
            after_hours_logins: 0,
            logoff_count: 0,
            file_ops_count: 0,
            exe_file_count: 0,
            device_events: 0,
            session_ratio: 0,
            after_hrs_ratio: 0,
            // These require external connectors (email/proxy) - reported as 0 until wired
            http_count: 0,
            unique_urls: 0,
            emails_sent: 0,
            emails_after_hours: 0,
            avg_attachments: 0
        };

        if (raw) {
            const parts = raw.split(',');
            if (parts.length >= 8) {
                features.login_count        = parseNum(parts[0]);
                features.after_hours_logins = parseNum(parts[1]);
                features.logoff_count       = parseNum(parts[2]);
                features.file_ops_count     = parseNum(parts[3]);
                features.exe_file_count     = parseNum(parts[4]);
                features.device_events      = parseNum(parts[5]);
                features.session_ratio      = parseFloat(parts[6]) || 0;
                features.after_hrs_ratio    = parseFloat(parts[7]) || 0;
            }
        }

        // Fallback: if Security log returned zeros (no read permission yet),
        // use non-admin sources to populate what we can
        if (features.login_count === 0) {
            features = { ...features, ...await collectFallbackFeatures() };
        }

        // Browser history - fills http_count and unique_urls (always 0 from Event Log)
        try {
            const browser = await collectBrowserHistory();
            features.http_count  = browser.http_count;
            features.unique_urls = browser.unique_urls;
        } catch {}

        console.log(`[FEATURES] login=${features.login_count} after_hrs=${features.after_hours_logins} ` +
                    `logoff=${features.logoff_count} file_ops=${features.file_ops_count} ` +
                    `exe=${features.exe_file_count} devices=${features.device_events} ` +
                    `http=${features.http_count} urls=${features.unique_urls}`);

        _cache = features;
        _cacheTime = Date.now();
        return features;
    })();

    try {
        return await _inFlight;
    } finally {
        _inFlight = null;
    }
}

/**
 * Returns true if current time is outside 08:00–18:00.
 */
function isAfterHours() {
    const h = new Date().getHours();
    return h < 8 || h >= 18;
}

/**
 * Returns context indicators based on current OS state.
 * Privileged/termination status requires AD integration (Phase 4).
 */
function getContextIndicators(extraFlags = {}) {
    return {
        is_after_hours_access: isAfterHours(),
        has_recent_data_exfil_alert: extraFlags.exfil || false,
        is_privileged_user: extraFlags.privileged || false,
        is_termination_period: extraFlags.termination || false,
        has_policy_violation_flag: extraFlags.violation || false
    };
}

module.exports = { collectFeatures, isAfterHours, getContextIndicators, USERNAME, USER_EMAIL };
