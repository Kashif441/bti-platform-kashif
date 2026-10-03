// vpn-extension-scanner.js
// Detects browser VPN extensions that are ACTIVELY CONNECTED (not just installed).
//
// Detection logic (3 tiers):
//   1. Installed   — extension folder exists in browser profile
//   2. Enabled     — Chrome Preferences marks it state=1 (not disabled by user)
//   3. Connected   — a local proxy port the extension opens is actually listening
//
// Only tier-3 (proxy port active) triggers a vpn_connection event.
// Tier-1/2 alone just logs a warning — installed doesn't mean in-use.

const fs     = require('fs')
const path   = require('path')
const os     = require('os')
const net    = require('net')
const axios  = require('axios')

const BTI_API_BASE     = process.env.BTI_API_URL || 'http://127.0.0.1:8000/api/v1'
const USERNAME         = process.env.BTI_USERNAME || os.userInfo().username
const SCAN_INTERVAL_MS = 5 * 60 * 1000   // every 5 minutes

// Known VPN extension IDs → name + proxy ports they open when connected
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
}

// ── helpers ──────────────────────────────────────────────────────────────────

function getExtensionDirs() {
    const home = os.homedir()
    if (process.platform === 'win32') return [
        { browser: 'Chrome', ext: path.join(home, 'AppData', 'Local', 'Google', 'Chrome', 'User Data', 'Default', 'Extensions'),
                              prefs: path.join(home, 'AppData', 'Local', 'Google', 'Chrome', 'User Data', 'Default', 'Preferences') },
        { browser: 'Edge',   ext: path.join(home, 'AppData', 'Local', 'Microsoft', 'Edge', 'User Data', 'Default', 'Extensions'),
                              prefs: path.join(home, 'AppData', 'Local', 'Microsoft', 'Edge', 'User Data', 'Default', 'Preferences') },
        { browser: 'Brave',  ext: path.join(home, 'AppData', 'Local', 'BraveSoftware', 'Brave-Browser', 'User Data', 'Default', 'Extensions'),
                              prefs: path.join(home, 'AppData', 'Local', 'BraveSoftware', 'Brave-Browser', 'User Data', 'Default', 'Preferences') },
    ]
    if (process.platform === 'darwin') return [
        { browser: 'Chrome', ext: path.join(home, 'Library', 'Application Support', 'Google', 'Chrome', 'Default', 'Extensions'),
                              prefs: path.join(home, 'Library', 'Application Support', 'Google', 'Chrome', 'Default', 'Preferences') },
        { browser: 'Edge',   ext: path.join(home, 'Library', 'Application Support', 'Microsoft Edge', 'Default', 'Extensions'),
                              prefs: path.join(home, 'Library', 'Application Support', 'Microsoft Edge', 'Default', 'Preferences') },
    ]
    return [
        { browser: 'Chrome', ext: path.join(home, '.config', 'google-chrome', 'Default', 'Extensions'),
                              prefs: path.join(home, '.config', 'google-chrome', 'Default', 'Preferences') },
    ]
}

function getEnabledExtensions(prefsPath) {
    // Returns Set of extension IDs that are enabled (state=1) in Chrome Preferences
    const enabled = new Set()
    try {
        const raw = fs.readFileSync(prefsPath, 'utf8')
        const prefs = JSON.parse(raw)
        const settings = prefs?.extensions?.settings || {}
        for (const [id, info] of Object.entries(settings)) {
            if (info.state === 1) enabled.add(id)
        }
    } catch { /* file locked by browser or parse error */ }
    return enabled
}

function isPortListening(port) {
    return new Promise(resolve => {
        const sock = new net.Socket()
        sock.setTimeout(300)
        sock.once('connect', () => { sock.destroy(); resolve(true) })
        sock.once('timeout', () => { sock.destroy(); resolve(false) })
        sock.once('error',   () => { sock.destroy(); resolve(false) })
        sock.connect(port, '127.0.0.1')
    })
}

async function isExtensionConnected(extInfo) {
    for (const port of extInfo.ports) {
        if (await isPortListening(port)) return port
    }
    return null
}

// ── main scan ────────────────────────────────────────────────────────────────

let _lastConnected = new Map()  // extensionId → { name, port }

async function scanAndReport() {
    const nowConnected = new Map()

    for (const { browser, ext: extDir, prefs: prefsPath } of getExtensionDirs()) {
        if (!fs.existsSync(extDir)) continue

        let installedIds
        try { installedIds = fs.readdirSync(extDir) } catch { continue }

        const enabledIds = getEnabledExtensions(prefsPath)

        for (const id of installedIds) {
            const extInfo = VPN_EXTENSIONS[id]
            if (!extInfo) continue

            const isInstalled = true
            const isEnabled   = enabledIds.has(id)

            if (!isInstalled) continue

            if (!isEnabled) {
                console.log(`[BTI VPN-EXT] ${extInfo.name} installed but DISABLED — no event`)
                continue
            }

            // Enabled — now check if actually connected via proxy port
            const activePort = await isExtensionConnected(extInfo)

            if (activePort) {
                nowConnected.set(id, { name: extInfo.name, port: activePort, browser })
            } else {
                console.log(`[BTI VPN-EXT] ${extInfo.name} installed & enabled but NOT connected (no proxy port active)`)
            }
        }
    }

    // Report newly connected extensions
    for (const [id, info] of nowConnected) {
        if (!_lastConnected.has(id)) {
            console.log(`[BTI VPN-EXT] CONNECTED: ${info.name} (port ${info.port}) on ${info.browser}`)
            await reportEvent('connect', info)
        }
    }

    // Report disconnected extensions (were connected, proxy port gone)
    for (const [id, info] of _lastConnected) {
        if (!nowConnected.has(id)) {
            console.log(`[BTI VPN-EXT] DISCONNECTED: ${info.name} on ${info.browser}`)
            await reportEvent('disconnect', info)
        }
    }

    _lastConnected = nowConnected
}

async function reportEvent(action, info) {
    try {
        const res = await axios.post(`${BTI_API_BASE}/connectors/vpn`, {
            user_id:     USERNAME,
            action,
            client_ip:   `localhost:${info.port}`,
            vpn_gateway: `Browser Extension: ${info.name} (${info.browser})`,
            location:    '',
        }, { timeout: 8000 })
        console.log(`[BTI VPN-EXT] ${action} reported → event_id=${res.data.event_id}`)
    } catch (err) {
        console.error(`[BTI VPN-EXT] Failed to report ${action}:`, err.message)
    }
}

function startVpnExtensionScanner() {
    console.log('[BTI VPN-EXT] Starting browser VPN extension scanner (checks enabled + proxy port)...')
    scanAndReport()
    setInterval(scanAndReport, SCAN_INTERVAL_MS)
}

module.exports = { startVpnExtensionScanner }
