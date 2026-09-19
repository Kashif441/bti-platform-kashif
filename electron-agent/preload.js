const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  sendConsent: (agreed) => ipcRenderer.send('user-consent', agreed)
});
