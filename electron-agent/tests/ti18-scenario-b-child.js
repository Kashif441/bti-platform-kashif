'use strict';
/**
 * Child process for TI-18 Scenario B — 5-second shutdown timeout.
 *
 * Usage: node ti18-scenario-b-child.js <queueFilePath> <testFilePath>
 *
 * Sets up an isolated Electron mock, loads the real main.js, initialises the
 * real scan-queue with a slow processor (15 s — outlasts the 5 s timeout),
 * enqueues the test file, then fires the before-quit handler.  The before-quit
 * handler's Promise.race times out after 5 s and calls app.quit(), which
 * this mock wires to process.exit(0).  The parent inspects the JSONL file
 * after exit to verify: enqueue record present, no done record.
 */

const path = require('path');
const os   = require('os');
const fs   = require('fs');

const queueFilePath = process.argv[2];
const testFilePath  = process.argv[3];

if (!queueFilePath || !testFilePath) {
    console.error('[CHILD] Usage: node ti18-scenario-b-child.js <queueFile> <testFile>');
    process.exit(2);
}

// ── Module paths (relative to electron-agent/) ────────────────────────────────
const queueModPath  = require.resolve('../scan-queue');
const fcModPath     = require.resolve('../feature-collector');
const watcherPath   = require.resolve('../watcher');
const usbModPath    = require.resolve('../usb-monitor');
const vpnModPath    = require.resolve('../vpn-monitor');
const vpnExtPath    = require.resolve('../vpn-extension-scanner');
const mainModPath   = require.resolve('../main');
const electronPath  = require.resolve('electron');

// ── Real scan-queue (not mocked) ──────────────────────────────────────────────
const realQueue = require('../scan-queue');

// ── Slow processor: outlasts the 5 s shutdown timeout ────────────────────────
const slowProcessor = async (job) => {
    await new Promise(r => setTimeout(r, 15000));
    return 'completed'; // never reached before process exits
};

// ── Event handler captures ────────────────────────────────────────────────────
const appHandlers = {};
const ipcHandlers = {};

// ── Mock: electron ────────────────────────────────────────────────────────────
require.cache[electronPath] = {
    id: electronPath, filename: electronPath, loaded: true,
    parent: null, children: [],
    exports: {
        app: {
            whenReady:  () => new Promise(() => {}), // never resolves
            on:         (event, handler) => { appHandlers[event] = handler; },
            isPackaged: false,
            isQuitting: false,
            quit: () => {
                // This is what the before-quit handler calls after the 5 s timeout.
                // Print a marker so the parent can confirm, then exit.
                process.stdout.write('[CHILD] app.quit() invoked — process.exit(0)\n');
                process.exit(0);
            },
        },
        BrowserWindow: class { constructor() {} loadFile() {} on() {} },
        ipcMain: {
            handle: () => {},
            on: (event, handler) => { ipcHandlers[event] = handler; },
        },
        Tray:        class { setToolTip() {} setContextMenu() {} on() {} },
        Menu:        { buildFromTemplate: () => ({}) },
        nativeImage: { createFromDataURL: () => ({}) },
        dialog:      { showOpenDialog: async () => ({ canceled: true }) },
    },
};

// ── Mock: watcher.js — initialises real scan-queue as side effect ─────────────
require.cache[watcherPath] = {
    id: watcherPath, filename: watcherPath, loaded: true,
    parent: null, children: [],
    exports: {
        startWatcher: (scanDirs, backupDirs) => {
            realQueue.initQueue({ processor: slowProcessor, queueFile: queueFilePath });
            return {
                scanWatcher:   { close: async () => {} },
                backupWatcher: null,
            };
        },
        getSessionFileOps: () => 0,
    },
};

// ── Mock: feature-collector ───────────────────────────────────────────────────
require.cache[fcModPath] = {
    id: fcModPath, filename: fcModPath, loaded: true,
    parent: null, children: [],
    exports: {
        collectFeatures:    async () => ({
            login_count: 0, after_hours_logins: 0, logoff_count: 0,
            file_ops_count: 0, exe_file_count: 0, device_events: 0,
            session_ratio: 0, after_hrs_ratio: 0, http_count: 0,
            unique_urls: 0, emails_sent: 0, emails_after_hours: 0, avg_attachments: 0,
        }),
        getContextIndicators: () => ({}),
        USERNAME:   os.userInfo().username || 'TEST_USER',
        USER_EMAIL: 'test@ti18b.local',
    },
};

// ── Mock: usb-monitor, vpn-monitor, vpn-extension-scanner ────────────────────
require.cache[usbModPath] = {
    id: usbModPath, filename: usbModPath, loaded: true, parent: null, children: [],
    exports: { startUsbMonitor: async () => {} },
};
require.cache[vpnModPath] = {
    id: vpnModPath, filename: vpnModPath, loaded: true, parent: null, children: [],
    exports: { startVpnMonitor: () => {} },
};
require.cache[vpnExtPath] = {
    id: vpnExtPath, filename: vpnExtPath, loaded: true, parent: null, children: [],
    exports: { startVpnExtensionScanner: () => {} },
};

// ── Load main.js fresh ────────────────────────────────────────────────────────
delete require.cache[mainModPath];
require('../main');

process.stdout.write('[CHILD] main.js loaded; before-quit handler registered\n');

// ── Trigger user-consented ────────────────────────────────────────────────────
// This sets _watcherStarted = true in main.js (required for queue drain in before-quit)
// and initialises the real scan-queue via the mock startWatcher side effect.
if (!ipcHandlers['user-consented']) {
    process.stderr.write('[CHILD] FATAL: user-consented handler not registered\n');
    process.exit(2);
}
ipcHandlers['user-consented']({}, { scanDirs: [], backupDirs: [] });
process.stdout.write('[CHILD] user-consented triggered; queue initialised\n');

// ── Enqueue test file ─────────────────────────────────────────────────────────
const admit = realQueue.enqueueFile(testFilePath, { origin: 'test' });
if (!admit.admitted) {
    process.stderr.write(`[CHILD] FATAL: enqueue failed: ${JSON.stringify(admit)}\n`);
    process.exit(2);
}
process.stdout.write(`[CHILD] file enqueued (jobId will be in JSONL)\n`);

// ── Trigger before-quit handler ───────────────────────────────────────────────
// The real handler: closes watchers, then starts Promise.race(closeQueue(), 5s timeout).
// Since slowProcessor takes 15 s, the 5 s timer wins, sendShutdownEvent runs,
// then app.quit() → process.exit(0).
if (!appHandlers['before-quit']) {
    process.stderr.write('[CHILD] FATAL: before-quit handler not registered\n');
    process.exit(2);
}

process.stdout.write('[CHILD] triggering before-quit handler\n');
appHandlers['before-quit']({ preventDefault: () => {} });

// Control returns here and the event loop continues.
// After ~5 s the before-quit IIFE calls app.quit() → process.exit(0).
// Nothing else to do — the process will exit from inside app.quit().
