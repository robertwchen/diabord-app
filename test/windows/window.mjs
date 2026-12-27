// Opens the real Windows app and clicks in it. Used by app.mjs and many.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const TOOLS = `
  const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)], wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (f, what, s = 20) => { for (let n = 0; n < s * 20; n++) { const v = f(); if (v) return v; await wait(50); } throw new Error('never happened: ' + (what ?? f)); };
  const click = async (s) => { (await until(() => $(s), s)).click(); await wait(150); };
  const type = async (s, text) => { const e = await until(() => $(s), s); e.focus(); e.value = text; e.dispatchEvent(new InputEvent('input', { bubbles: true })); await wait(60); };
  const text = (s) => $(s)?.textContent.replace(/\\s+/g, ' ').trim() ?? '', saved = async () => (await fetch('/api/state')).json();
  /** How many videos there are in the folders, once the look through them is over. */
  const total = async () => { let r; do { r = await (await fetch('/api/look', { method: 'POST', headers: { 'X-Diabord': '1' }, body: '{"more":true}' })).json(); } while (r.looking); return r.total; };
  const screen = (v) => click('nav [data-v=' + v + ']');
`;
/** Opens Diabord and gives a way to click in it, as a person would. */
export async function openApp({ exe, more = [], env, shots }) {
  const note = path.join(env.DIABORD_HERE, 'window', 'DevToolsActivePort'); fs.rmSync(note, { force: true });
  const p = spawn(exe, [...more, '--remote-debugging-port=0'], { env, stdio: ['ignore', 'ignore', 'pipe'] }), said = [], waiting = new Map(), errors = [];
  p.stderr.on('data', (d) => said.push(String(d)));
  const gone = new Promise((r) => p.on('exit', r));
  let page;
  for (let n = 0; n < 240 && !page; n++) {
    await wait(250); if (p.exitCode !== null) throw new Error('closed by itself: ' + said.join(''));
    try { page = (await (await fetch(`http://127.0.0.1:${fs.readFileSync(note, 'utf8').split('\n')[0]}/json`)).json()).find((x) => x.type === 'page' && /^http:\/\/127\.0\.0\.1:\d+\/$/.test(x.url)); } catch { /* Not open yet. */ }
  }
  if (!page) throw new Error('the window never opened: ' + said.join(''));
  const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r, no) => { ws.onopen = r; ws.onerror = no; });
  let id = 0;
  ws.onmessage = (m) => { const o = JSON.parse(m.data); if (o.id) waiting.get(o.id)?.(o); else if (o.method === 'Runtime.exceptionThrown') errors.push(o.params.exceptionDetails.exception?.description ?? o.params.exceptionDetails.text); };
  const send = (method, params = {}) => new Promise((r) => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  await send('Runtime.enable'); await send('Page.enable');
  const js = async (code) => {
    const { result: r } = await send('Runtime.evaluate', { expression: `(async () => { ${TOOLS}\n${code} })()`, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  await js(`await until(() => $('nav button'), 'the page')`);
  return { p, js, send, errors, gone, port: Number(new URL(page.url).port), shot: async (name) => { if (shots) { await wait(400); fs.writeFileSync(path.join(shots, name + '.png'), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')); } } };
}
