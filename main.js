'use strict';

const { app, BrowserWindow, Menu, clipboard, ipcMain, protocol, session } = require('electron');
const { readFile } = require('node:fs/promises');
const path = require('node:path');

const home = 'app://decoder/popup.html';
const assets = new Map([
  ['/popup.html', 'text/html; charset=utf-8'],
  ['/css/style.css', 'text/css; charset=utf-8'],
  ['/js/magnet.js', 'text/javascript; charset=utf-8'],
  ['/js/popup.js', 'text/javascript; charset=utf-8'],
  ['/icons/icon128.png', 'image/png'],
]);
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true } }]);
let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    title: '磁力链接解码器', width: 1000, height: 780, minWidth: 540, minHeight: 490,
    backgroundColor: '#f4f6fb', show: false, icon: path.join(__dirname, 'app/icons/icon128.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false, contextIsolation: true, sandbox: true,
    },
  });
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event, url) => { if (url !== home) event.preventDefault(); });
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('closed', () => { mainWindow = null; });
  mainWindow.loadURL(home);
}

function isAppFrame(event) {
  return !!mainWindow && event.sender === mainWindow.webContents &&
    event.senderFrame === mainWindow.webContents.mainFrame && event.senderFrame.url === home;
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });
  app.whenReady().then(() => {
    protocol.handle('app', async request => {
      const url = new URL(request.url);
      const type = assets.get(url.pathname);
      if (url.hostname !== 'decoder' || !type) return new Response(null, { status: 404 });
      const body = await readFile(path.join(__dirname, 'app', url.pathname.slice(1)));
      return new Response(body, { headers: {
        'Content-Type': type,
        'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'",
      } });
    });
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, done) => done(false));
    ipcMain.handle('clipboard:read', event => {
      if (!isAppFrame(event)) throw new Error('无法读取剪贴板');
      return clipboard.readText();
    });
    ipcMain.handle('clipboard:write', (event, value) => {
      if (!isAppFrame(event) || typeof value !== 'string') throw new Error('无法复制文本');
      clipboard.writeText(value);
    });
    if (process.platform !== 'darwin') Menu.setApplicationMenu(null);
    createWindow();
    app.on('activate', () => { if (!mainWindow) createWindow(); });
  });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
}
