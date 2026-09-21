const { app, BrowserWindow, dialog, ipcMain } = require('electron');
const path = require('path');
const { initWatcher } = require('./watcher');

let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 600,
    height: 400,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true
    }
  });

  // Mock consent screen HTML
  mainWindow.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(`
    <!DOCTYPE html>
    <html>
      <head>
        <title>BTI Secure Storage</title>
        <style>
          body { font-family: sans-serif; padding: 20px; line-height: 1.5; }
          .btn { padding: 10px 15px; margin-top: 20px; cursor: pointer; }
          .accept { background: #4f46e5; color: white; border: none; }
          .reject { background: #e5e7eb; border: none; margin-left: 10px; }
        </style>
      </head>
      <body>
        <h2>Corporate Monitoring Consent</h2>
        <p>This workstation is actively monitored by the Behavioral Threat Intelligence (BTI) agent.</p>
        <p>By proceeding, you consent to the secure backup and analysis of files in your standard working directories.</p>
        <button class="btn accept" id="acceptBtn">I Consent</button>
        <button class="btn reject" id="rejectBtn">Decline</button>
        <script>
          document.getElementById('acceptBtn').onclick = () => window.api.sendConsent(true);
          document.getElementById('rejectBtn').onclick = () => window.api.sendConsent(false);
        </script>
      </body>
    </html>
  `));
}

app.whenReady().then(() => {
  createWindow();
  
  ipcMain.on('user-consent', (event, agreed) => {
    if (agreed) {
      console.log('User consented. Starting watcher...');
      const employeeInfo = {
        name: 'Local User',
        department: 'Development'
      };
      initWatcher(employeeInfo);
      mainWindow.hide(); // Run quietly in background
    } else {
      console.log('User rejected consent. Exiting.');
      app.quit();
    }
  });

  app.on('activate', function () {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', function () {
  if (process.platform !== 'darwin') app.quit();
});
