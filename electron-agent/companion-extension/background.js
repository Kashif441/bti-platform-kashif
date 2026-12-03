'use strict';
// BTI Proxy Monitor - Chrome MV3 Service Worker
//
// Observes Chrome proxy configuration changes and reports them to the
// BTI Endpoint Agent via Native Messaging.
//
// What this DOES observe:
//   - chrome.proxy.settings changes (mode, PAC script, fixed_servers)
//   - levelOfControl: which entity controls the proxy
//
// What this does NOT do:
//   - Collect browsing history, cookies, page content or passwords
//   - Claim a VPN is connected solely because an extension is installed
//   - Report user identity beyond the extension ID
//
// Communication: Native Messaging host "com.bti.vpn.host"
// The host must be registered via native-host/register-host.ps1

const NATIVE_HOST_ID = 'com.bti.vpn.host';
const RECONNECT_DELAY_MS = 30000;

let port = null;
let reconnectTimer = null;

// ── Connection management ─────────────────────────────────────────────────────

function connect() {
    if (port) return;
    if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
    }

    try {
        port = chrome.runtime.connectNative(NATIVE_HOST_ID);

        port.onMessage.addListener((msg) => {
            // Acknowledgment or ping from host - no action needed
            console.log('[BTI] Host ack:', msg.ack, msg.ts);
        });

        port.onDisconnect.addListener(() => {
            const err = chrome.runtime.lastError?.message || 'unknown';
            console.warn('[BTI] Native host disconnected:', err);
            port = null;
            // Schedule reconnect - host may restart with the agent
            if (!reconnectTimer) {
                reconnectTimer = setTimeout(() => {
                    reconnectTimer = null;
                    connect();
                }, RECONNECT_DELAY_MS);
            }
        });

        // Report current proxy state immediately after connecting
        reportProxyConfig('extension_connected');

    } catch (e) {
        console.error('[BTI] connectNative failed:', e.message);
        port = null;
        // Native host not installed - give up silently until next service worker restart
    }
}

function sendToHost(message) {
    if (!port) return false;
    try {
        port.postMessage(message);
        return true;
    } catch (e) {
        console.warn('[BTI] postMessage failed:', e.message);
        port = null;
        setTimeout(connect, 5000);
        return false;
    }
}

// ── Proxy observation ─────────────────────────────────────────────────────────

function reportProxyConfig(trigger) {
    chrome.proxy.settings.get({ incognito: false }, (config) => {
        if (chrome.runtime.lastError) {
            console.warn('[BTI] proxy.settings.get error:', chrome.runtime.lastError.message);
            return;
        }

        const val  = config.value  || {};
        const mode = val.mode      || 'direct';
        const loc  = config.levelOfControl || 'not_controllable';

        // Classify the proxy state
        let classification;
        if (mode === 'direct' || mode === 'system') {
            classification = 'proxy_direct';
        } else if (loc === 'controlled_by_extension') {
            // Another extension (the VPN) controls the proxy
            classification = 'vpn_connection_reported';
        } else if (mode === 'pac_script' || mode === 'fixed_servers') {
            classification = 'browser_proxy_configured';
        } else {
            classification = 'vpn_connection_unverified';
        }

        const message = {
            trigger,
            timestamp:         new Date().toISOString(),
            level_of_control:  loc,
            mode,
            classification,
            has_pac_script:    !!(val.pacScript?.url),
            pac_url:           val.pacScript?.url            || null,
            proxy_server:      val.rules?.singleProxy?.host  || null,
            proxy_port_num:    val.rules?.singleProxy?.port  || null,
            extension_id:      chrome.runtime.id,
        };

        sendToHost(message);
        console.log(`[BTI] Reported proxy config: mode=${mode} level=${loc} class=${classification}`);
    });
}

// ── Event listeners ───────────────────────────────────────────────────────────

// Proxy change - the main real-time signal
chrome.proxy.settings.onChange.addListener((details) => {
    console.log('[BTI] Proxy settings changed, level:', details.levelOfControl);
    reportProxyConfig('proxy_change');
});

// Service worker startup / install
chrome.runtime.onInstalled.addListener(() => {
    console.log('[BTI] BTI Proxy Monitor installed - connecting to native host');
    connect();
});

// Connect on every service worker startup (service workers can be killed and
// restarted by Chrome at any time)
connect();
