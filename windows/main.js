// Diabord for Windows: a window around Diabord's local server. It starts the server, lets it read your folders (videos.js), and stops it when you close the window.
import { app, BrowserWindow, dialog, ipcMain, nativeTheme, screen, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { openVideos } from './videos.js';
import { openEyes } from './eyes.js';

const root = path.resolve(import.meta.dirname, '..'), env = process.env, WIN = process.platform === 'win32';
// What was typed goes with you to another PC (Roaming). Pictures and the window's own files can be made again (Local). Tests give both a folder of their own.
const data = env.DIABORD_DATA ?? path.join(app.getPath('appData'), 'Diabord', 'data');
const here = env.DIABORD_HERE ?? path.join(env.LOCALAPPDATA ?? app.getPath('temp'), 'Diabord');
fs.mkdirSync(here, { recursive: true });
app.setPath('userData', path.join(here, 'window'));
if (!app.requestSingleInstanceLock()) app.exit(); // One Diabord at a time, so two never write to the same data.

const LOOKS = path.join(here, 'window.json'), looks = (() => { try { return JSON.parse(fs.readFileSync(LOOKS, 'utf8')); } catch { return {}; } })();
const keep = (o) => { try { fs.writeFileSync(LOOKS, JSON.stringify(Object.assign(looks, o))); } catch { /* Only where the window was. */ } };
let win, server, eyes, videos, closing = false;

app.on('second-instance', () => { if (win?.isMinimized()) win.restore(); win?.focus(); });
app.on('window-all-closed', () => {}); // Quitting is done below, after everything is saved.

function stop(why) {
  dialog.showErrorBox('Diabord can’t open', why);
  app.exit(1);
}

/** The folders where videos usually are. The one iCloud for Windows makes is inside Pictures, or next to it when OneDrive looks after Pictures. */
function usual() {
  if (env.DIABORD_FOLDERS) return JSON.parse(env.DIABORD_FOLDERS);
  const cloud = path.join(app.getPath('home'), 'iCloud Photos', 'Photos');
  return [app.getPath('pictures'), app.getPath('videos'), ...(fs.existsSync(cloud) ? [cloud] : [])];
}

/** Where the window was the last time, or only its size when that screen isn't connected any more. */
function place() {
  const at = looks.at;
  if (!at) return {};
  if (screen.getAllDisplays().some(({ workArea: a }) => at.x + at.width > a.x + 100 && at.x < a.x + a.width - 100 && at.y >= a.y - 20 && at.y < a.y + a.height - 60)) return at;
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  return { width: Math.min(at.width, width), height: Math.min(at.height, height) };
}

async function start() {
  await app.whenReady();
  nativeTheme.themeSource = { light: 'light', dark: 'dark' }[looks.theme] ?? 'system'; // Kept here too, so the window opens in the right color.
  const back = () => (nativeTheme.shouldUseDarkColors ? '#1f2023' : '#ffffff');
  win = new BrowserWindow({ width: 1160, height: 820, ...place(), minWidth: 440, minHeight: 520, title: 'Diabord', backgroundColor: back(), icon: path.join(root, 'windows', 'icon.ico'),
    webPreferences: { preload: path.join(import.meta.dirname, 'preload.cjs'), sandbox: true, contextIsolation: true, autoplayPolicy: 'no-user-gesture-required', spellcheck: false } });
  win.removeMenu();
  if (looks.big) win.maximize();
  win.on('close', (e) => { e.preventDefault(); finish(); });
  ipcMain.on('theme', (_, theme) => {
    if (!['auto', 'light', 'dark'].includes(theme) || theme === looks.theme) return;
    nativeTheme.themeSource = theme === 'auto' ? 'system' : theme; keep({ theme }); win.setBackgroundColor(back());
  });

  eyes = await openEyes(env.DIABORD_PARTS ?? path.join(root, 'parts'));
  videos = await openVideos({ dir: here, usual: usual(), picture: eyes.picture, rate: eyes.rate, show: (p) => shell.openPath(p), locate: (p) => shell.showItemInFolder(p),
    choose: async () => env.DIABORD_CHOOSE ?? (await dialog.showOpenDialog(win, { title: 'Where are your videos?', properties: ['openDirectory'] })).filePaths[0] });

  // The page's key and the way to your videos go through a pipe, so no other program can read them. The server answers with its port.
  // It quits by itself when the pipe closes, even if this window crashes.
  const key = randomBytes(32).toString('hex'), log = fs.openSync(path.join(here, 'errors.txt'), 'w');
  server = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(root, 'server', 'index.js')], { env: { ...env, ELECTRON_RUN_AS_NODE: '1', DIABORD_DATA: data }, stdio: ['pipe', 'pipe', log], windowsHide: true });
  server.on('error', (e) => stop(e.message));
  server.stdin.on('error', () => {});
  server.stdin.write(JSON.stringify({ key, photos: videos.link }) + '\n');
  const lines = createInterface({ input: server.stdout }), [line] = await Promise.race([once(lines, 'line'), once(server, 'exit').then(() => ['{}'])]), { port, error } = JSON.parse(line);
  if (!port) return stop(error ?? 'Its server stopped right away.');
  const base = `http://127.0.0.1:${port}`, page = win.webContents;

  // Tutorial links open in the normal browser; everything else stays on this PC.
  page.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  page.on('will-navigate', (e) => { if (!e.url.startsWith(base + '/')) e.preventDefault(); });
  page.session.setPermissionRequestHandler((_, what, answer) => answer(what === 'fullscreen'));
  page.on('before-input-event', (e, k) => {
    if (k.type !== 'keyDown') return;
    const does = { F11: () => win.setFullScreen(!win.isFullScreen()), F5: () => page.reload(), ...(k.control && { r: () => page.reload(), ',': () => page.executeJavaScript('openSettings()') }) }[k.key];
    if (does) { e.preventDefault(); does(); }
  });
  await win.loadURL(`${base}/open?key=${key}`);
}

/** Saves anything typed in the last moment, stops the server, and quits. */
async function finish() {
  if (closing) return;
  closing = true;
  const late = (ms) => new Promise((r) => setTimeout(r, ms));
  keep({ at: win.getNormalBounds(), big: win.isMaximized() });
  await Promise.race([win.webContents.executeJavaScript('window.finish?.()').catch(() => {}), late(3000)]);
  if (server?.exitCode === null) { const gone = once(server, 'exit'); server.stdin.end(); await Promise.race([gone, late(8000)]); server.kill(); }
  eyes?.close(); videos?.close();
  app.exit();
}
start().catch((e) => stop(e.message));
app.on('before-quit', (e) => { if (!closing && win) { e.preventDefault(); finish(); } });
if (!WIN) app.on('activate', () => win?.focus()); // Only when trying it on a Mac.
