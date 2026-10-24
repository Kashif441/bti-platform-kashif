// vpn-monitor.js
// Generic VPN detector using public IP polling.
// Works with any VPN — ProtonVPN, NordVPN, WireGuard, OpenVPN, etc.
// No PowerShell, no Task Scheduler, no adapter name matching.

const axios = require('axios');
const os    = require('os');
const { agentHeaders } = require('./auth-headers');

const BTI_API_BASE = process.env.BTI_API_URL || 'http://127.0.0.1:8000/api/v1';
const USERNAME     = process.env.BTI_USERNAME || os.userInfo().username;
const POLL_MS      = 5000;   // check every 5 seconds
const IP_API       = 'https://api.ipify.org?format=json';

async function getPublicIP() {
    try {
        const res = await axios.get(IP_API, { timeout: 4000 });
        return res.data.ip;
    } catch {
        return null;  // network blip — caller skips this tick
    }
}

async function reportVpnEvent(action, fromIp, toIp) {
    try {
        const res = await axios.post(`${BTI_API_BASE}/connectors/vpn`, {
            user_id:     USERNAME,
            action:      action,
            client_ip:   action === 'connect' ? toIp : fromIp,
            vpn_gateway: 'Generic VPN (IP change detected)',
            location:    'PK',
        }, { timeout: 8000, headers: agentHeaders() });
        console.log(`[BTI VPN] ${action} reported (${fromIp} → ${toIp}) event_id=${res.data.event_id}`);
    } catch (err) {
        console.error(`[BTI VPN] Failed to report ${action}:`, err.message);
    }
}

async function startVpnMonitor() {
    // Get baseline IP (retry until network is up)
    let baselineIP = null;
    while (!baselineIP) {
        baselineIP = await getPublicIP();
        if (!baselineIP) await new Promise(r => setTimeout(r, 3000));
    }

    let currentIP    = baselineIP;
    let vpnConnected = false;

    console.log(`[BTI VPN] Baseline IP: ${baselineIP} — watching for changes every ${POLL_MS / 1000}s`);

    setInterval(async () => {
        const newIP = await getPublicIP();
        if (!newIP || newIP === currentIP) return;   // no change or blip

        const prevIP = currentIP;
        currentIP    = newIP;

        if (!vpnConnected && newIP !== baselineIP) {
            vpnConnected = true;
            console.log(`[BTI VPN] CONNECTED  (${prevIP} → ${newIP})`);
            await reportVpnEvent('connect', prevIP, newIP);

        } else if (vpnConnected && newIP === baselineIP) {
            vpnConnected = false;
            console.log(`[BTI VPN] DISCONNECTED  (${prevIP} → ${newIP})`);
            await reportVpnEvent('disconnect', prevIP, newIP);

        } else {
            // IP changed but no clear connect/disconnect state transition
            console.log(`[BTI VPN] IP changed (${prevIP} → ${newIP}) — no state change`);
        }
    }, POLL_MS);
}

module.exports = { startVpnMonitor };
