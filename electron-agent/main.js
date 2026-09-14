// electron-agent/main.js
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');

let mainWindow;
app.whenReady().then(() => {
    mainWindow = new BrowserWindow({
        width: 400, height: 300,
        webPreferences: { nodeIntegration: true, contextIsolation: false }
    });
    mainWindow.loadFile('consent.html');
    mainWindow.setTitle('BTI Agent — Consent');
});

ipcMain.on('user-consented', () => {
    console.log('User consented — starting file watcher');
    require('./watcher');
});
