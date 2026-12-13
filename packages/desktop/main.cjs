const { app, BrowserWindow, Menu, dialog, shell } = require('electron');
const { autoUpdater } = require('electron-updater');
const path = require('path');
const fs = require('fs');

let mainWindow;
let server; // { app, ws, port }

// --- vault ------------------------------------------------------------------
// Default vault: <Documents>/GNote Vault — created and seeded with the bundled
// example vault on first run. userData/gnote-desktop.json can override
// {"vault": "D:\\path\\to\\vault"} for a different location.
function resolveVault() {
    const cfgFile = path.join(app.getPath('userData'), 'gnote-desktop.json');
    let dir = path.join(app.getPath('documents'), 'GNote Vault');
    try {
        const cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
        if (cfg.vault) dir = cfg.vault;
    } catch { /* no config yet — default */ }
    fs.mkdirSync(dir, { recursive: true });
    if (fs.readdirSync(dir).length === 0) {
        const tmpl = app.isPackaged
            ? path.join(process.resourcesPath, 'vault-template')
            : path.join(__dirname, '..', '..', 'examples', 'vault');
        try {
            fs.cpSync(tmpl, dir, { recursive: true, force: false });
        } catch (error) {
            console.warn('[gnote-desktop] Could not copy the starter vault:', error);
        }
    }
    return dir;
}

function webRoot() {
    return app.isPackaged
        ? path.join(process.resourcesPath, 'web')
        : path.join(__dirname, '..', 'web', 'dist');
}

// --- server -----------------------------------------------------------------
async function startServer() {
    const { startServer } = require('./server-bundle.cjs');
    server = await startServer({ vault: resolveVault(), webRoot: webRoot(), port: 0 });
    return server.port;
}

// --- updates -----------------------------------------------------------------
// Packaged builds check GitHub Releases via electron-updater: downloads in the
// background, then a single click restarts into the new version.
let checking = false;
function checkUpdates(manual = false) {
    if (!app.isPackaged) {
        if (manual) dialog.showMessageBox(mainWindow, { message: 'Update checks only run in the packaged build.' });
        return;
    }
    if (checking) return;
    checking = true;
    autoUpdater.checkForUpdates()
        .catch((e) => { if (manual) dialog.showErrorBox('Update check failed', String(e && e.message || e)); })
        .finally(() => { checking = false; });
}

autoUpdater.on('update-available', () => {
    if (mainWindow) mainWindow.setTitle('GNote — downloading update…');
});

autoUpdater.on('update-not-available', () => {
    if (checking && mainWindow) {
        dialog.showMessageBox(mainWindow, { type: 'info', message: `GNote ${app.getVersion()} is up to date.` });
    }
});

autoUpdater.on('update-downloaded', (info) => {
    if (mainWindow) mainWindow.setTitle('GNote');
    const pick = dialog.showMessageBoxSync(mainWindow, {
        type: 'info',
        title: 'Update ready',
        message: `GNote ${info.version} is ready to install.`,
        detail: 'Restart now to update — the current vault stays untouched.',
        buttons: ['Restart && Update', 'Later'],
        defaultId: 0,
        cancelId: 1,
    });
    if (pick === 0) autoUpdater.quitAndInstall();
});

autoUpdater.on('error', (e) => {
    if (mainWindow) mainWindow.setTitle('GNote');
    console.error('[gnote-desktop] updater error:', e);
});

// --- open-with -----------------------------------------------------------------
// `GNote file.md` / OS "Open with" imports the file into the vault and opens its
// note. Files pushed at a running instance get fresh tabs; a cold-start open
// reuses the front tab so the note is on screen immediately.
function markdownArgs(argv, cwd) {
    return argv
        .slice(app.isPackaged ? 1 : 2)
        .filter((a) => /\.(md|markdown)$/i.test(a))
        .map((a) => path.resolve(cwd, a))
        .filter((a) => {
            try { return fs.statSync(a).isFile(); } catch { return false; }
        });
}

const launchPaths = markdownArgs(process.argv, process.cwd());

// The web app registers __gnoteOpenExternal when React mounts (after
// did-finish-load), so poll briefly instead of racing it.
function deliver(paths, where) {
    if (!paths.length || !mainWindow) return;
    const js = `(function go(n){if(window.__gnoteOpenExternal){window.__gnoteOpenExternal(${JSON.stringify(paths)},${JSON.stringify(where)});}else if(n<40){setTimeout(function(){go(n+1);},150);}})(0);`;
    const send = () => { if (mainWindow) mainWindow.webContents.executeJavaScript(js).catch(() => undefined); };
    if (mainWindow.webContents.isLoadingMainFrame()) mainWindow.webContents.once('did-finish-load', send);
    else send();
}

// macOS routes "Open with" through open-file instead of argv.
app.on('open-file', (e, file) => {
    e.preventDefault();
    if (!/\.(md|markdown)$/i.test(file)) return;
    if (mainWindow) deliver([file], 'tab');
    else launchPaths.push(file);
});

// --- window ------------------------------------------------------------------
function createWindow(port) {
    mainWindow = new BrowserWindow({
        title: 'GNote',
        width: 1400,
        height: 900,
        backgroundColor: '#161920',
        webPreferences: { contextIsolation: true, nodeIntegration: false },
    });
    mainWindow.maximize();
    mainWindow.loadURL(`http://127.0.0.1:${port}`);
    mainWindow.webContents.setWindowOpenHandler(({ url }) => {
        if (/^https?:/.test(url)) shell.openExternal(url);
        return { action: 'deny' };
    });
    mainWindow.on('closed', () => (mainWindow = null));
}

function buildMenu() {
    Menu.setApplicationMenu(Menu.buildFromTemplate([
        {
            label: 'GNote',
            submenu: [
                { label: 'Check for Updates…', click: () => checkUpdates(true) },
                { type: 'separator' },
                { role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' },
                { role: 'quit' },
            ],
        },
        { label: 'View', submenu: [{ role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' }] },
    ]));
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
else {
    app.on('second-instance', (_e, argv, cwd) => {
        if (mainWindow) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.focus(); }
        deliver(markdownArgs(argv, cwd), 'tab');
    });
    app.whenReady().then(async () => {
        const port = await startServer();
        buildMenu();
        createWindow(port);
        deliver(launchPaths, 'current');
        checkUpdates();
        setInterval(() => checkUpdates(), 4 * 60 * 60 * 1000);
        app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(port); });
    });
}

app.on('window-all-closed', async () => {
    if (server) await server.app.close().catch(() => undefined);
    if (process.platform !== 'darwin') app.quit();
});
