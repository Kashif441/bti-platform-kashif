const chokidar = require('chokidar');
const path = require('path');
const os = require('os');
const { uploadFile } = require('./uploader');

const WATCH_DIRS = [
  path.join(os.homedir(), 'Downloads'),
  path.join(os.homedir(), 'Desktop'),
  path.join(os.homedir(), 'SharedDept')
];

function initWatcher(employeeInfo) {
  const watcher = chokidar.watch(WATCH_DIRS, {
    ignored: /(^|[\/\\])\../, // ignore dotfiles
    persistent: true,
    ignoreInitial: true,
    awaitWriteFinish: {
      stabilityThreshold: 1500,
      pollInterval: 100
    }
  });

  watcher.on('add', filePath => {
    uploadFile(filePath, employeeInfo, 'file_created');
  });

  watcher.on('change', filePath => {
    uploadFile(filePath, employeeInfo, 'file_modified');
  });
}

module.exports = { initWatcher };
