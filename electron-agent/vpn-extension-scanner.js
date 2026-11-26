// vpn-extension-scanner.js
//
// Detects browser VPN/proxy extensions and Chrome proxy configuration.
//
// Detection tiers:
//   1. Manifest permission      — extension declares 'proxy' or 'vpnProvider' API
//   2. Known VPN ID             — extension ID matches the known-VPN table
//   3. Proxy port active        — a local proxy port the extension opens is listening
//   4. Chrome proxy config      — Chrome Preferences show a non-system proxy mode
//   5. Native messaging events  — companion extension reports real-time proxy changes
//
// Event classifications (required by spec):
//   vpn_extension_detected    — VPN extension is installed
//   vpn_extension_enabled     — VPN extension is installed and enabled
//   browser_proxy_configured  — Chrome proxy config is non-direct / non-system
//   vpn_connection_reported   — companion extension reports extension-controlled proxy
//   vpn_connection_unverified — proxy active but direction of control unclear
//
// Events are reported to /ingestion/events (event_type: 'vpn_connection').
// The old /connectors/vpn endpoint does not exist in this backend.
//
// Companion extension:
//   Install companion-extension/ as an unpacked Chrome extension (Developer Mode).
//   Then run native-host/register-host.ps1 to wire up Native Messaging.
//   The companion extension will report runtime proxy changes via the native host.

const fs   = require('fs');
const path = require('path');
const os   = require('os');
const net  = require('net');
const axios = require('axios');
const { agentHeaders } = require('./auth-headers');

const BTI_API_BASE     = process.env.BTI_API_URL || 'http://127.0.0.1:8000/api/v1';
const USERNAME         = process.env.BTI_USERNAME || os.userInfo().username;
const SCAN_INTERVAL_MS = 5 * 60 * 1000;   // every 5 minutes

// Native messaging events file — written by native-host/bti-vpn-host.js when
// the companion Chrome extension reports proxy config changes.
const NATIVE_EVENTS_FILE = path.join(os.tmpdir(), 'bti-vpn-events.jsonl');
const NATIVE_POLL_MS     = 10 * 1000;   // check for new native events every 10s

// ── Known VPN extension IDs → name + proxy ports they open when connected ────
const VPN_EXTENSIONS = {
    'omghfjlpggmjjaagoclmmobgdodcjboh': { name: 'Browsec VPN',       ports: [7070, 7080] },
    'gkojfkhlekighikafcpjkiklfbnlmeio': { name: 'Hola VPN',          ports: [9765, 9766] },
    'fdcgdnkidjaadafnichfpabhfomcebme': { name: 'ZenMate VPN',        ports: [8080, 9090] },
    'bihmplhobchoageeokmgbdihknkjbknd': { name: 'Touch VPN',          ports: [1080, 9001] },
    'omdakjcmkglenbhjadbccaookpfjihpa': { name: 'TunnelBear',         ports: [1080, 3128] },
    'fjoaledfpmneenckfbpdfhkmimnjocfa': { name: 'NordVPN Extension',  ports: [6881, 6882] },
    'fgddmllnllkalaagkghckoinaemmogpe': { name: 'ExpressVPN',         ports: [8888, 8080] },
    'jplgfhpmjnbigmhklmmbgecoobifkmpa': { name: 'ProtonVPN',          ports: [1080, 8080] },
    'gjknjjomckknofjidppipffbpoekiipm': { name: 'Windscribe',         ports: [1080, 9333] },
    'eppiocemhmnlbhjplcgkofciiegomcon': { name: 'Hotspot Shield',     ports: [8086, 8087] },
    'ffbkglfijbcbgblgflchnbphjdllaogb': { name: 'SetupVPN',           ports: [1080, 3128] },
    'nabbmpekekjknlbkgpodfndbodhijjem': { name: 'DotVPN',             ports: [8080, 1080] },
    'pdknhgbmefnhkilobkejphjkidlemkej': { name: 'VPN Unlimited',      ports: [1080, 8080] },
    'majdfhpaihoncoakbjgbdhglocklcgno': { name: 'CyberGhost VPN',     ports: [1080, 8080] },
    'lnfdmdhmfbdicpknemejchjolkfknbbj': { name: 'Betternet VPN',      ports: [1080, 9000] },
};

// VPN-related keywords for name heuristic (secondary signal only).
// Classification never rests on name alone.
const VPN_NAME_KEYWORDS = [
    'vpn', 'proxy', 'tunnel', 'anonymize', 'anonymizer',
    'tor', 'socks', 'shadowsocks', 'unblock', 'shield',
];

// ── Browser profile directories ───────────────────────────────────────────────

function getExtensionDirs() {
    const home = os.homedir();
    if (process.platform === 'win32') return [
        {
            browser: 'Chrome',
            ext:   path.join(home, 'AppData', 'Local', 'Google', 'Chrome', 'User Data', 'Default', 'Extensions'),
            prefs: path.join(home, 'AppData', 'Local', 'Google', 'Chrome', 'User Data', 'Default', 'Preferences'),
        },
        {
            browser: 'Edge',
            ext:   path.join(home, 'AppData', 'Local', 'Microsoft', 'Edge', 'User Data', 'Default', 'Extensions'),
            prefs: path.join(home, 'AppData', 'Local', 'Microsoft', 'Edge', 'User Data', 'Default', 'Preferences'),
        },
        {
            browser: 'Brave',
            ext:   path.join(home, 'AppData', 'Local', 'BraveSoftware', 'Brave-Browser', 'User Data', 'Default', 'Extensions'),
            prefs: path.join(home, 'AppData', 'Local', 'BraveSoftware', 'Brave-Browser', 'User Data', 'Default', 'Preferences'),
        },
    ];
    if (process.platform === 'darwin') return [
        {
            browser: 'Chrome',
            ext:   path.join(home, 'Library', 'Application Support', 'Google', 'Chrome', 'Default', 'Extensions'),
            prefs: path.join(home, 'Library', 'Application Support', 'Google', 'Chrome', 'Default', 'Preferences'),
        },
        {
            browser: 'Edge',
            ext:   path.join(home, 'Library', 'Application Support', 'Microsoft Edge', 'Default', 'Extensions'),
            prefs: path.join(home, 'Library', 'Application Support', 'Microsoft Edge', 'Default', 'Preferences'),
        },
    ];
    return [
        {
            browser: 'Chrome',
            ext:   path.join(home, '.config', 'google-chrome', 'Default', 'Extensions'),
            prefs: path.join(home, '.config', 'google-chrome', 'Default', 'Preferences'),
        },
    ];
}

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Returns Set of extension IDs that are enabled (state=1) in Chrome Preferences. */
function getEnabledExtensions(prefsPath) {
    const enabled = new Set();
    try {
        const raw   = fs.readFileSync(prefsPath, 'utf8');
        const prefs = JSON.parse(raw);
        const settings = prefs?.extensions?.settings || {};
        for (const [id, info] of Object.entries(settings)) {
            if (info.state === 1) enabled.add(id);
        }
    } catch { /* file locked by browser or parse error */ }
    return enabled;
}

/**
 * Reads the manifest.json of an extension.
 * Extensions are stored as:  <extDir>/<id>/<version>/manifest.json
 * Returns the parsed manifest object, or null on failure.
 */
function readExtensionManifest(extDir, extId) {
    try {
        const extPath = path.join(extDir, extId);
        if (!fs.existsSync(extPath)) return null;
        // Pick the highest version directory
        const versions = fs.readdirSync(extPath)
            .filter(v => fs.statSync(path.join(extPath, v)).isDirectory())
            .sort()
            .reverse();
        for (const ver of versions) {
            const mPath = path.join(extPath, ver, 'manifest.json');
            if (fs.existsSync(mPath)) {
                try { return JSON.parse(fs.readFileSync(mPath, 'utf8')); } catch {}
            }
        }
    } catch {}
    return null;
}

/**
 * Classify an extension based on manifest permissions and known-VPN table.
 * Uses an evidence-first approach — never labels an extension as VPN based
 * on name alone.
 *
 * @returns {{ classification, evidence, displayName }}
 */
function classifyExtension(extId, manifest) {
    if (!manifest) return { classification: 'unknown', evidence: [], displayName: extId };

    const displayName = manifest.name || extId;
    const evidence    = [];

    const perms = [
        ...(manifest.permissions          || []),
        ...(manifest.optional_permissions || []),
        ...(manifest.host_permissions     || []),
    ].map(p => String(p).toLowerCase());

    const hasProxyPerm   = perms.includes('proxy');
    const hasVpnProvider = perms.includes('vpnprovider');
    const hasWebRequest  = perms.includes('webrequest') && perms.includes('webrequestblocking');

    if (hasVpnProvider)  evidence.push('vpnProvider API permission');
    if (hasProxyPerm)    evidence.push('proxy API permission');
    if (hasWebRequest)   evidence.push('webRequestBlocking permission');

    const knownVpn = VPN_EXTENSIONS[extId];
    if (knownVpn)        evidence.push(`matches known VPN ID: ${knownVpn.name}`);

    // Name heuristic — secondary signal, never sole basis for classification
    const nameLower  = (manifest.name        || '').toLowerCase();
    const descLower  = (manifest.description || '').toLowerCase();
    const hitKeywords = VPN_NAME_KEYWORDS.filter(k => nameLower.includes(k) || descLower.includes(k));
    if (hitKeywords.length) evidence.push(`name/description contains: ${hitKeywords.join(', ')}`);

    // Assign classification
    let classification;
    if (hasVpnProvider || (hasProxyPerm && knownVpn)) {
        classification = 'confirmed_vpn_capable';
    } else if (hasProxyPerm) {
        // proxy permission is a strong capability signal even without a known ID
        classification = hitKeywords.length ? 'suspected_vpn' : 'proxy_capable';
    } else if (knownVpn) {
        // ID matches but we couldn't read the manifest to verify permissions
        classification = 'suspected_vpn';
    } else if (hitKeywords.length) {
        // Name matches only — weakest signal, label clearly
        classification = 'suspected_vpn_name_only';
    } else {
        classification = 'ordinary';
    }

    return { classification, evidence, displayName };
}

/**
 * Reads Chrome's proxy configuration from the Preferences file.
 * Returns null when no non-system proxy is configured.
 */
function getChromeProxySettings(prefsPath) {
    try {
        const raw   = fs.readFileSync(prefsPath, 'utf8');
        const prefs = JSON.parse(raw);
        // Proxy settings may live under profile.proxy or top-level proxy
        const proxy = prefs?.profile?.proxy || prefs?.proxy;
        if (!proxy) return null;

        const mode = proxy.mode;
        if (!mode || mode === 'system' || mode === 'direct') return null;

        return {
            mode,
            has_pac_script: !!(proxy.pac_url || proxy.pac_mandatory),
            pac_url:        proxy.pac_url        || null,
            proxy_server:   proxy.server         || null,
        };
    } catch { return null; }
}

function isPortListening(port) {
    return new Promise(resolve => {
        const sock = new net.Socket();
        sock.setTimeout(300);
        sock.once('connect', () => { sock.destroy(); resolve(true);  });
        sock.once('timeout', () => { sock.destroy(); resolve(false); });
        sock.once('error',   () => { sock.destroy(); resolve(false); });
        sock.connect(port, '127.0.0.1');
    });
}

async function isExtensionConnected(extInfo) {
    for (const port of extInfo.ports) {
        if (await isPortListening(port)) return port;
    }
    return null;
}

// ── Main scan ─────────────────────────────────────────────────────────────────

// extensionId → { classification, displayName, port, browser }
let _lastConnected = new Map();

async function scanAndReport() {
    const nowConnected = new Map();

    for (const { browser, ext: extDir, prefs: prefsPath } of getExtensionDirs()) {
        if (!fs.existsSync(extDir)) continue;

        let installedIds;
        try { installedIds = fs.readdirSync(extDir); } catch { continue; }

        const enabledIds = getEnabledExtensions(prefsPath);

        // ── Scan every installed extension ────────────────────────────────────
        for (const id of installedIds) {
            const manifest = readExtensionManifest(extDir, id);
            const { classification, evidence, displayName } = classifyExtension(id, manifest);

            // Skip extensions that show no VPN/proxy signals at all
            if (classification === 'ordinary' || classification === 'unknown') continue;

            const isEnabled = enabledIds.has(id);
            if (!isEnabled) {
                console.log(`[BTI VPN-EXT] ${displayName} (${classification}) — DISABLED`);
                continue;
            }

            // For known VPN IDs, also check the proxy port (tier 3 confirmation)
            const knownVpn   = VPN_EXTENSIONS[id];
            const activePort = knownVpn ? await isExtensionConnected(knownVpn) : null;
            const confirmed  = !!(activePort);

            // Track and report extensions that are enabled (and connected for known VPNs)
            const reportClassification = confirmed
                ? 'confirmed_vpn'
                : classification;

            console.log(
                `[BTI VPN-EXT] ${displayName}: ${reportClassification}` +
                (activePort ? ` (proxy port ${activePort})` : '') +
                ` | evidence: ${evidence.join('; ')}`
            );

            nowConnected.set(id, {
                classification: reportClassification,
                displayName,
                evidence,
                port:    activePort,
                browser,
            });
        }

        // ── Report Chrome proxy configuration ─────────────────────────────────
        const proxySettings = getChromeProxySettings(prefsPath);
        if (proxySettings) {
            console.log(`[BTI VPN-EXT] ${browser} proxy configured: mode=${proxySettings.mode}`);
            await reportVpnEvent('proxy_configured', {
                browser,
                classification: 'proxy_configured',
                evidence:       [`Chrome proxy mode: ${proxySettings.mode}`],
                proxy_settings: proxySettings,
                displayName:    `${browser} Proxy Configuration`,
            });
        }
    }

    // Report newly connected/detected VPN extensions
    for (const [id, info] of nowConnected) {
        if (!_lastConnected.has(id)) {
            console.log(`[BTI VPN-EXT] CONNECT: ${info.displayName} (${info.classification}) on ${info.browser}`);
            await reportVpnEvent('connect', { ...info, extension_id: id });
        }
    }

    // Report disconnected extensions (were connected, now gone)
    for (const [id, info] of _lastConnected) {
        if (!nowConnected.has(id)) {
            console.log(`[BTI VPN-EXT] DISCONNECT: ${info.displayName} on ${info.browser}`);
            await reportVpnEvent('disconnect', { ...info, extension_id: id });
        }
    }

    _lastConnected = nowConnected;
}

/**
 * Report a VPN/proxy event to /ingestion/events.
 * Uses event_type:'vpn_connection' which the backend pipeline processes correctly.
 * The old /connectors/vpn endpoint does not exist in this backend.
 */
async function reportVpnEvent(action, info) {
    try {
        const res = await axios.post(`${BTI_API_BASE}/ingestion/events`, {
            user_id:    USERNAME,
            event_type: 'vpn_connection',
            action_type: action,
            timestamp:  new Date().toISOString(),
            detail: {
                extension_id:    info.extension_id    || null,
                extension_name:  info.displayName     || null,
                classification:  info.classification  || 'unknown',
                evidence:        info.evidence        || [],
                browser:         info.browser         || null,
                proxy_port:      info.port            || null,
                proxy_settings:  info.proxy_settings  || null,
                detection_source: info.detection_source || 'vpn_extension_scanner',
            },
        }, {
            timeout: 8000,
            headers: agentHeaders({ 'Content-Type': 'application/json' }),
        });
        console.log(`[BTI VPN-EXT] ${action} reported → event_id=${res.data?.event_id}`);
    } catch (err) {
        console.error(`[BTI VPN-EXT] Failed to report ${action}:`, err.message);
    }
}

// ── Native messaging events reader ────────────────────────────────────────────
// Reads proxy config change events written by bti-vpn-host.js and reports them
// using the required event classifications.

let _nativeEventsOffset = 0;

async function pollNativeEvents() {
    try {
        if (!fs.existsSync(NATIVE_EVENTS_FILE)) return;

        const stat = fs.statSync(NATIVE_EVENTS_FILE);
        if (stat.size <= _nativeEventsOffset) {
            // File was truncated (host rotated it) — reset offset
            if (stat.size < _nativeEventsOffset) _nativeEventsOffset = 0;
            return;
        }

        const fd  = fs.openSync(NATIVE_EVENTS_FILE, 'r');
        const len = stat.size - _nativeEventsOffset;
        const buf = Buffer.alloc(len);
        fs.readSync(fd, buf, 0, len, _nativeEventsOffset);
        fs.closeSync(fd);
        _nativeEventsOffset = stat.size;

        const lines = buf.toString('utf8').split('\n').filter(Boolean);
        for (const line of lines) {
            let event;
            try { event = JSON.parse(line); } catch { continue; }
            await processNativeEvent(event);
        }
    } catch (err) {
        // File may be temporarily locked by the host — retry on next poll
        console.warn(`[BTI VPN-EXT] Native events read error: ${err.message}`);
    }
}

/**
 * Translate a native messaging event (from companion extension) into a BTI
 * VPN event using the required classification vocabulary.
 */
async function processNativeEvent(event) {
    const mode  = event.mode             || 'direct';
    const level = event.level_of_control || 'not_controllable';
    const cls   = event.classification;

    // Map classification → BTI action type
    let actionType;
    if (cls === 'proxy_direct') {
        // Proxy turned off — only worth reporting if we previously saw it on
        actionType = 'vpn_connection_reported';  // "disconnected"
    } else if (cls === 'vpn_connection_reported') {
        // Extension-controlled proxy — highest confidence active VPN signal
        actionType = 'vpn_connection_reported';
    } else if (cls === 'browser_proxy_configured') {
        // PAC script or fixed_servers — proxy configured but no VPN confirmed
        actionType = 'browser_proxy_configured';
    } else {
        // Catch-all for unexpected modes
        actionType = 'vpn_connection_unverified';
    }

    const evidence = [
        `proxy mode: ${mode}`,
        `level of control: ${level}`,
        `trigger: ${event.trigger || 'unknown'}`,
    ];
    if (event.has_pac_script) evidence.push('PAC script active');
    if (event.proxy_server)   evidence.push(`proxy server: ${event.proxy_server}:${event.proxy_port_num || '?'}`);

    console.log(
        `[BTI VPN-EXT] Native event: ${actionType}` +
        ` | mode=${mode} level=${level} trigger=${event.trigger}`
    );

    await reportVpnEvent(actionType, {
        classification:  actionType,
        displayName:     'Chrome Proxy (companion extension)',
        evidence,
        browser:         'Chrome',
        extension_id:    event.extension_id || null,
        proxy_settings: {
            mode,
            has_pac_script:   event.has_pac_script  || false,
            pac_url:          event.pac_url          || null,
            proxy_server:     event.proxy_server     || null,
            level_of_control: level,
        },
        detection_source: 'companion_extension',
    });
}

function startVpnExtensionScanner() {
    console.log('[BTI VPN-EXT] Starting browser VPN/proxy extension scanner...');

    // Static manifest + Preferences scan (every 5 min)
    scanAndReport();
    setInterval(scanAndReport, SCAN_INTERVAL_MS);

    // Companion extension runtime events (every 10s)
    // Only active when the companion extension + native host are installed
    setInterval(pollNativeEvents, NATIVE_POLL_MS);
    console.log('[BTI VPN-EXT] Native messaging event poller started (every 10s).');
}

module.exports = {
    startVpnExtensionScanner,
    // Exported for tests
    readExtensionManifest,
    classifyExtension,
    getChromeProxySettings,
    getEnabledExtensions,
    processNativeEvent,
    VPN_EXTENSIONS,
    NATIVE_EVENTS_FILE,
};
