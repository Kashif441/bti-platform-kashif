/**
 * file-scanner.js
 * Two-layer file threat scanner:
 *   Layer 1 - Extension-based risk classification
 *   Layer 2 - Magic bytes real type detection (file-type)
 *   Layer 3 - VirusTotal SHA256 hash lookup (known malware DB)
 */

const crypto = require('crypto');
const fs     = require('fs');
const path   = require('path');
const axios  = require('axios');

// ── VirusTotal free API key ───────────────────────────────────────────────────
// Get free key from: https://www.virustotal.com/gui/sign-in
// Set via BTI_VT_API_KEY env var or agent-config.json
const VT_API_KEY = process.env.BTI_VT_API_KEY || '';
const VT_ENABLED = VT_API_KEY.length > 0;

// ── Extension risk tiers ──────────────────────────────────────────────────────
const EXT_CRITICAL = new Set([
    '.exe', '.msi', '.msp', '.msix',           // Executables
    '.bat', '.cmd', '.ps1', '.ps2',            // Windows scripts
    '.vbs', '.vbe', '.wsf', '.wsh',            // VBScript / WScript
    '.dll', '.sys', '.ocx', '.cpl',            // System / drivers
    '.scr', '.pif',                            // Screen savers / old DOS
    '.lnk',                                    // Shortcuts (LNK attacks)
]);

const EXT_HIGH = new Set([
    '.docm', '.dotm', '.xlsm', '.xltm',        // Office macros
    '.pptm', '.potm', '.sldm',
    '.jar', '.jnlp',                           // Java
    '.hta', '.htm', '.html',                   // HTA / web exec
    '.iso', '.img', '.vhd', '.vhdx',           // Disk images (bypass AV)
    '.zip', '.rar', '.7z', '.cab',             // Archives (delivery vector)
    '.reg',                                    // Registry import
]);

const EXT_MEDIUM = new Set([
    '.pdf', '.docx', '.doc', '.xlsx',
    '.xls', '.pptx', '.ppt', '.rtf',
    '.js', '.ts', '.py', '.rb', '.php',        // Script files
]);

function getExtRisk(ext) {
    if (EXT_CRITICAL.has(ext)) return { tier: 'CRITICAL', score: 95 };
    if (EXT_HIGH.has(ext))     return { tier: 'HIGH',     score: 70 };
    if (EXT_MEDIUM.has(ext))   return { tier: 'MEDIUM',   score: 40 };
    return                            { tier: 'LOW',      score: 10 };
}

// ── Layer 2: Magic bytes real type detection ──────────────────────────────────
async function detectRealType(filePath) {
    try {
        const fileType = require('file-type');
        const result   = await fileType.fromFile(filePath);
        return result || null; // { ext: 'exe', mime: 'application/x-msdownload' }
    } catch (err) {
        console.warn(`[SCANNER] file-type error: ${err.message}`);
        return null;
    }
}

// ── Layer 3: VirusTotal SHA256 hash lookup ────────────────────────────────────
async function computeSHA256(filePath) {
    try {
        const hash   = crypto.createHash('sha256');
        const stream = fs.createReadStream(filePath, { highWaterMark: 64 * 1024 });
        for await (const chunk of stream) {
            hash.update(chunk);
        }
        return hash.digest('hex');
    } catch (err) {
        console.warn(`[SCANNER] SHA256 error: ${err.message}`);
        return null;
    }
}

async function checkVirusTotal(hash) {
    if (!VT_ENABLED || !hash) {
        return { checked: false, reason: VT_ENABLED ? 'no_hash' : 'no_api_key' };
    }

    try {
        const resp = await axios.get(
            `https://www.virustotal.com/api/v3/files/${hash}`,
            {
                headers: { 'x-apikey': VT_API_KEY },
                timeout: 10000,
            }
        );

        const attrs  = resp.data?.data?.attributes || {};
        const stats  = attrs.last_analysis_stats   || {};
        const threat = attrs.popular_threat_classification?.suggested_threat_label
                    || attrs.meaningful_name
                    || null;

        return {
            checked:        true,
            malicious:      stats.malicious      || 0,
            suspicious:     stats.suspicious     || 0,
            undetected:     stats.undetected     || 0,
            harmless:       stats.harmless       || 0,
            threat_name:    threat,
            total_engines:  (stats.malicious || 0) + (stats.suspicious || 0)
                          + (stats.undetected || 0) + (stats.harmless || 0),
        };

    } catch (err) {
        if (err.response?.status === 404) {
            // Hash not in VT database - unknown file, not confirmed clean
            return { checked: true, malicious: 0, suspicious: 0, unknown: true };
        }
        if (err.response?.status === 429) {
            console.warn('[SCANNER] VirusTotal rate limit hit - skipping VT check');
            return { checked: false, reason: 'rate_limited' };
        }
        console.warn(`[SCANNER] VirusTotal error: ${err.message}`);
        return { checked: false, reason: err.message };
    }
}

// ── Main scan function ────────────────────────────────────────────────────────
/**
 * Scans a file through all three layers.
 * Returns a scan_result object to attach to the BTI event payload.
 */
async function scanFile(filePath) {
    const filename    = path.basename(filePath);
    const ext         = path.extname(filename).toLowerCase();
    const extRisk     = getExtRisk(ext);

    console.log(`[SCANNER] Scanning: ${filename}`);

    // Layer 2 - real type detection
    const realType    = await detectRealType(filePath);
    const realExt     = realType ? `.${realType.ext}` : ext;
    const isDisguised = realType && realExt !== ext && EXT_CRITICAL.has(realExt);

    if (isDisguised) {
        console.warn(`[SCANNER] ⚠️  DISGUISED FILE: ${filename} claims ${ext} but is actually ${realExt}`);
    }

    // Layer 3 - VirusTotal
    const sha256   = await computeSHA256(filePath);
    const vtResult = await checkVirusTotal(sha256);

    // Final verdict
    const isMalicious  = vtResult.malicious > 0 || (vtResult.threat_name && vtResult.malicious === 0 && vtResult.suspicious > 0);
    const isSuspicious = vtResult.suspicious > 0 && !isMalicious;

    let finalTier  = extRisk.tier;
    let finalScore = extRisk.score;

    if (isDisguised) {
        finalTier  = 'CRITICAL';
        finalScore = 98;
    }
    if (isMalicious) {
        finalTier  = 'CRITICAL';
        finalScore = 99;
    } else if (isSuspicious && finalTier !== 'CRITICAL') {
        finalTier  = 'HIGH';
        finalScore = Math.max(finalScore, 75);
    }

    const result = {
        filename,
        extension:        ext,
        real_extension:   realType ? realExt : null,
        real_mime:        realType?.mime || null,
        is_disguised:     isDisguised,
        ext_risk_tier:    extRisk.tier,
        sha256,
        vt_checked:       vtResult.checked,
        vt_malicious:     vtResult.malicious     || 0,
        vt_suspicious:    vtResult.suspicious    || 0,
        vt_unknown:       vtResult.unknown       || false,
        vt_threat_name:   vtResult.threat_name   || null,
        vt_engines_total: vtResult.total_engines || 0,
        is_malicious:     isMalicious,
        is_suspicious:    isSuspicious,
        final_risk_tier:  finalTier,
        final_risk_score: finalScore,
        scanned_at:       new Date().toISOString(),
    };

    // Console summary
    if (isMalicious) {
        console.error(`[SCANNER] 🔴 MALICIOUS: ${filename} - ${vtResult.malicious} engines - ${vtResult.threat_name || 'unknown threat'}`);
    } else if (isDisguised) {
        console.error(`[SCANNER] 🟠 DISGUISED: ${filename} pretends to be ${ext} but is ${realExt}`);
    } else if (isSuspicious) {
        console.warn(`[SCANNER] 🟡 SUSPICIOUS: ${filename} - ${vtResult.suspicious} engines flagged it`);
    } else {
        console.log(`[SCANNER] ✅ ${filename} - tier=${finalTier} vt=${vtResult.checked ? 'clean' : 'skipped'}`);
    }

    return result;
}

module.exports = { scanFile, getExtRisk, VT_ENABLED };
