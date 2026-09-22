const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');

let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 480,
    height: 380,
    resizable: false,
    title: 'BTI Campus Endpoint Protection',
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false
    }
  });

  mainWindow.loadFile('consent.html');
}

app.whenReady().then(() => {
  createWindow();
});

ipcMain.on('user-consented', () => {
  console.log('[AGENT] ✅ User agreed to policy. Starting background watcher on Downloads...');
  require('./watcher');
  if (mainWindow) {
    mainWindow.hide(); // Runs silently in background
  }
});
