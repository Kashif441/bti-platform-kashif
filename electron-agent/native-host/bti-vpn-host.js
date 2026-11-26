'use strict';
// BTI VPN Native Messaging Host
//
// Chrome spawns this process when the companion extension calls
// chrome.runtime.connectNative('com.bti.vpn.host').
//
// Protocol: Chrome native messaging — each message is a 4-byte little-endian
// length prefix followed by UTF-8 JSON.
//
// This host receives proxy config change events from the companion extension
// and writes them as JSONL to a shared events file that vpn-extension-scanner.js
// reads on a polling interval.
//
// Shared events file: %TEMP%\bti-vpn-events.jsonl
// The Electron agent (vpn-extension-scanner.js) reads and truncates this file.

const fs   = require('fs');
const path = require('path');
const os   = require('os');

const EVENTS_FILE = path.join(os.tmpdir(), 'bti-vpn-events.jsonl');
const MAX_FILE_BYTES = 64 * 1024; // 64 KB — truncate to prevent unbounded growth

// ── Native messaging framing ──────────────────────────────────────────────────

let _buf = Buffer.alloc(0);

process.stdin.on('data', (chunk) => {
    _buf = Buffer.concat([_buf, chunk]);
    processBuffer();
});

process.stdin.on('end', () => {
    // Chrome closed the connection — exit cleanly
    process.exit(0);
});

process.stdin.resume();

function processBuffer() {
    while (_buf.length >= 4) {
        const msgLen = _buf.readUInt32LE(0);
        if (_buf.length < 4 + msgLen) break; // wait for more data

        const msgBytes = _buf.slice(4, 4 + msgLen);
        _buf = _buf.slice(4 + msgLen);

        let message;
        try {
            message = JSON.parse(msgBytes.toString('utf8'));
        } catch {
            continue; // malformed message — skip
        }

        handleMessage(message);
    }
}

function sendMessage(msg) {
    const json = JSON.stringify(msg);
    const data = Buffer.from(json, 'utf8');
    const hdr  = Buffer.alloc(4);
    hdr.writeUInt32LE(data.length, 0);
    process.stdout.write(Buffer.concat([hdr, data]));
}

// ── Message handler ───────────────────────────────────────────────────────────

function handleMessage(message) {
    // Annotate with receive timestamp and source marker
    const event = {
        ...message,
        received_at:  new Date().toISOString(),
        host_version: '1.0.0',
    };

    try {
        // Rotate if file has grown too large
        let stat;
        try { stat = fs.statSync(EVENTS_FILE); } catch {}
        if (stat && stat.size > MAX_FILE_BYTES) {
            fs.writeFileSync(EVENTS_FILE, '', 'utf8'); // truncate
        }

        fs.appendFileSync(EVENTS_FILE, JSON.stringify(event) + '\n', 'utf8');
    } catch (err) {
        // Cannot write events file — log to stderr (Chrome may capture this)
        process.stderr.write(`[BTI-HOST] Cannot write events file: ${err.message}\n`);
    }

    // Acknowledge the message
    sendMessage({ ack: true, ts: new Date().toISOString() });
}

// ── Error handling ────────────────────────────────────────────────────────────

process.on('uncaughtException', (err) => {
    process.stderr.write(`[BTI-HOST] Uncaught: ${err.message}\n`);
    process.exit(1);
});
