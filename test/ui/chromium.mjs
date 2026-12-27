// Drives Edge, or Chrome on a Mac, the same way web.swift drives WebKit: the engine inside the Windows app. Takes the same orders: {"js": …}, {"url": …}, {"width": points}, {"keys": text}, {"mouse": …} or {"shot": file}.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const usual = process.platform === 'win32' ? ['C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'] : ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];

export async function openChromium(dir) {
  const exe = usual.find((f) => fs.existsSync(f)), own = path.join(dir, 'browser');
  if (!exe) throw new Error('Edge or Chrome is needed for this.');
  const p = spawn(exe, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${own}`, '--no-first-run', '--no-default-browser-check', '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--lang=en-US', 'about:blank'], { stdio: 'ignore' });
  const gone = new Promise((r) => p.on('exit', r));
  let page;
  for (let n = 0; n < 120 && !page; n++) {
    await wait(250);
    try { page = (await (await fetch(`http://127.0.0.1:${fs.readFileSync(path.join(own, 'DevToolsActivePort'), 'utf8').split('\n')[0]}/json`)).json()).find((x) => x.type === 'page'); } catch { /* Not open yet. */ }
  }
  if (!page) throw new Error('the browser never opened');
  const ws = new WebSocket(page.webSocketDebuggerUrl), waiting = new Map();
  await new Promise((r, no) => { ws.onopen = r; ws.onerror = no; });
  let id = 0;
  ws.onmessage = (m) => { const o = JSON.parse(m.data); waiting.get(o.id)?.(o); waiting.delete(o.id); };
  const call = (method, params = {}) => new Promise((r) => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  const size = (width) => call('Emulation.setDeviceMetricsOverride', { width, height: 820, deviceScaleFactor: 1, mobile: false });
  await call('Page.enable'); await size(1160);

  async function send(o) {
    if (o.url) await call('Page.navigate', { url: o.url });
    if (o.width) await size(Number(o.width));
    if (o.js) {
      const { result: r, error } = await call('Runtime.evaluate', { expression: `(async () => { ${o.js} })()`, awaitPromise: true, returnByValue: true });
      if (error || r.exceptionDetails) return { error: error?.message ?? r.exceptionDetails.exception?.description ?? r.exceptionDetails.text };
      return { value: r.result.value };
    }
    if (o.mouse) await call('Input.dispatchMouseEvent', { type: { down: 'mousePressed', up: 'mouseReleased', drag: 'mouseMoved' }[o.mouse], x: Number(o.x), y: Number(o.y), button: 'left', buttons: o.mouse === 'up' ? 0 : 1, clickCount: 1 });
    for (const k of o.keys ?? '') {
      const key = { '\t': 'Tab', '\r': 'Enter' }[k] ?? k, windowsVirtualKeyCode = k.charCodeAt(0);
      await call('Input.dispatchKeyEvent', { type: 'keyDown', key, windowsVirtualKeyCode, ...(k >= ' ' && { text: k }) });
      await call('Input.dispatchKeyEvent', { type: 'keyUp', key, windowsVirtualKeyCode });
    }
    if (o.shot) fs.writeFileSync(o.shot, Buffer.from((await call('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'));
    return { ok: true };
  }
  return { send, close: async () => { await Promise.race([call('Browser.close'), wait(3000)]); await Promise.race([gone, wait(5000)]); p.kill(); } };
}
