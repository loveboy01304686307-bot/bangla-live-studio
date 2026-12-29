const { app, BrowserWindow, session, shell, dialog } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const net = require('node:net');
const { pathToFileURL } = require('node:url');

let mainWindow = null;
let serverModule = null;

function findFreePort(preferred = 3199) {
  return new Promise((resolve) => {
    const tester = net.createServer();
    tester.once('error', () => {
      const fallback = net.createServer();
      fallback.listen(0, '127.0.0.1', () => {
        const port = fallback.address().port;
        fallback.close(() => resolve(port));
      });
    });
    tester.listen(preferred, '127.0.0.1', () => {
      tester.close(() => resolve(preferred));
    });
  });
}

async function startEmbeddedServer(port) {
  const userDataDir = path.join(app.getPath('userData'), 'bangla-live-studio');
  const workspaceDir = path.join(app.getPath('documents'), 'BanglaLiveStudio-Apps');
  fs.mkdirSync(userDataDir, { recursive: true });
  fs.mkdirSync(workspaceDir, { recursive: true });

  process.env.PORT = String(port);
  process.env.HOST = '127.0.0.1';
  process.env.BANGLA_AGENT_DATA_DIR = userDataDir;
  process.env.BANGLA_AGENT_WORKSPACE = workspaceDir;

  const serverPath = path.join(__dirname, '..', 'server.mjs');
  serverModule = await import(pathToFileURL(serverPath).href);
}

function configurePermissions() {
  session.defaultSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    if (permission === 'media' || permission === 'microphone' || permission === 'audioCapture' || permission === 'notifications') {
      callback(true);
      return;
    }
    callback(false);
  });
}

async function createWindow() {
  const port = await findFreePort(3199);
  await startEmbeddedServer(port);
  configurePermissions();

  mainWindow = new BrowserWindow({
    width: 1220,
    height: 820,
    minWidth: 420,
    minHeight: 620,
    backgroundColor: '#0e1317',
    title: 'Bangla Live Studio — AI Voice & Coding Agent',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  // Open external links in default Windows browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url) && !url.startsWith(`http://127.0.0.1:${port}`)) {
      shell.openExternal(url);
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });

  // Clean download handling for built app .zip files
  mainWindow.webContents.session.on('will-download', (_event, item) => {
    item.once('done', (_e, state) => {
      if (state === 'completed') {
        console.log('Download saved:', item.getSavePath());
      }
    });
  });

  await mainWindow.loadURL(`http://127.0.0.1:${port}`);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(async () => {
  try {
    await createWindow();
  } catch (err) {
    dialog.showErrorBox('Bangla Live Studio Error', String(err.stack || err.message));
    app.quit();
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow().catch(() => {});
    }
  });
});

app.on('window-all-closed', () => {
  if (serverModule?.server) {
    try {
      serverModule.server.close();
    } catch {}
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
