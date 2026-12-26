// Runs the hidden page that takes pictures from videos and rates them (eyes.html). It is there only while it has work, because it needs a lot of memory.
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { BrowserWindow } from 'electron';
import { sendFile } from './videos.js';

const TYPES = { '.html': 'text/html; charset=utf-8', '.mjs': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json', '.jpg': 'image/jpeg' };
const IDLE = 60e3;

/** parts: the folder with clip.onnx and ort/. */
export async function openEyes(parts) {
  const secret = randomBytes(32).toString('hex'), lent = new Map();
  let win = null, opening = null, idle, at = 0;
  const own = { '/eyes.html': path.join(import.meta.dirname, 'eyes.html'), '/model.json': path.join(import.meta.dirname, 'model.json'), '/clip.onnx': path.join(parts, 'clip.onnx') };
  const server = http.createServer(async (q, s) => {
    const p = new URL(q.url, 'http://x').pathname, name = p.slice(secret.length + 1), ort = /^\/ort\/([\w.-]+)$/.exec(name)?.[1];
    const file = p.startsWith('/' + secret + '/') && (own[name] ?? lent.get(name) ?? (ort && path.join(parts, 'ort', ort)));
    if (!file || !fs.existsSync(file)) { s.writeHead(404); return s.end(); }
    // The first two let the page use several threads.
    const extra = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp', 'Cross-Origin-Resource-Policy': 'same-origin', 'Cache-Control': 'no-store' };
    try { await sendFile(q, s, file, TYPES[path.extname(file)] ?? 'video/mp4', extra); } catch { s.destroy(); }
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}/${secret}`;

  function page() {
    clearTimeout(idle);
    return (opening ??= (async () => {
      win = new BrowserWindow({ show: false, width: 640, height: 640, webPreferences: { backgroundThrottling: false, sandbox: true, partition: 'eyes' } });
      win.webContents.setAudioMuted(true);
      win.webContents.on('render-process-gone', shut);
      await win.loadURL(base + '/eyes.html');
      return win.webContents;
    })());
  }
  function shut() { win?.destroy(); win = opening = null; }
  /** Lends the page a few files for one question. Only so many questions at a time, so the PC stays usable. */
  let busy = 0; const line = [];
  async function ask(files, code) {
    while (busy >= 3) await new Promise((r) => line.push(r));
    busy++;
    const names = files.map(() => '/lent/' + at++);
    names.forEach((n, i) => lent.set(n, files[i]));
    try { return await Promise.race([(await page()).executeJavaScript(code(names.map((n) => base + n))), new Promise((_, no) => setTimeout(no, 5 * 60e3, new Error('too slow')).unref())]); } finally {
      for (const n of names) lent.delete(n);
      busy--; line.shift()?.();
      if (!busy) { clearTimeout(idle); idle = setTimeout(() => { if (!busy) shut(); }, IDLE); }
    }
  }
  return {
    picture: async (file, side) => Buffer.from(await ask([file], ([u]) => `picture(${JSON.stringify(u)}, ${Number(side)})`)),
    rate: (files) => ask(files, (u) => `rate(${JSON.stringify(u)})`),
    close() { clearTimeout(idle); shut(); server.closeAllConnections(); server.close(); },
  };
}
