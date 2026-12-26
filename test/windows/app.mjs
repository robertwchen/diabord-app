// Clicks through the real Windows app with drawn videos and throwaway folders: node test/windows/app.mjs <Diabord.exe> [folder for screenshots]. setup.mjs runs it.
// On a Mac it can try the same code in Electron: DIABORD_ON=windows DIABORD_PARTS=<folder> node test/windows/app.mjs <Electron> [folder] windows/main.js
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';

const [exe, shots, ...more] = process.argv.slice(2);
if (!exe) throw new Error('Which Diabord.exe?');
if (shots) fs.mkdirSync(shots, { recursive: true });
const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'diabord-app-'))), at = (...p) => path.join(dir, ...p), wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (const d of ['Pictures/iCloud Photos/Photos', 'Videos', 'From my phone']) fs.mkdirSync(at(d), { recursive: true });
const sample = (name) => path.join(import.meta.dirname, name), filmed = new Date(Date.now() - 10 * 864e5).toLocaleDateString('sv');
fs.copyFileSync(sample('player.mp4'), at('Videos', `VID_${filmed.replaceAll("-", "")}_183000.mp4`)); // Someone playing.
fs.copyFileSync(sample('wide.mp4'), at('Videos', 'VID_20240509_120000.mp4')); // Nothing worth finding.
fs.copyFileSync(sample('upright.mov'), at('Pictures/iCloud Photos/Photos', 'IMG_0001.MOV'));
fs.writeFileSync(at('From my phone', 'more.mp4'), Buffer.concat([fs.readFileSync(sample('wide.mp4')), Buffer.from('\0\0\0\x0cfreemore', 'latin1')])); // Another video that looks the same.
const env = { ...process.env, DIABORD_DATA: at('data'), DIABORD_HERE: at('here'), DIABORD_PORT: '0', DIABORD_FOLDERS: JSON.stringify([at('Pictures'), at('Videos')]), DIABORD_CHOOSE: at('From my phone') };
delete env.ELECTRON_RUN_AS_NODE;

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
async function open() {
  const note = at('here', 'window', 'DevToolsActivePort'); fs.rmSync(note, { force: true });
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
/** Closing the window the way the ✕ does. */
const close = async (d) => { if (process.platform === 'win32') execFileSync('taskkill', ['/pid', String(d.p.pid)]); else d.p.kill('SIGTERM'); const code = await Promise.race([d.gone, wait(20e3).then(() => 'still open')]); assert.equal(code, 0); };
const serverGone = async (port) => { for (let n = 0; n < 60; n++) { try { await fetch(`http://127.0.0.1:${port}/`); } catch { return true; } await wait(250); } return false; };

let failed = 0, d;
async function step(what, f) {
  const t = Date.now();
  try { await f(); assert.deepEqual(d?.errors.splice(0) ?? [], [], 'errors on the page'); console.log(`✔ ${what} (${((Date.now() - t) / 1000).toFixed(1)} s)`); } catch (e) { failed++; console.log(`✖ ${what}\n    ${e.message.replaceAll('\n', '\n    ')}`); await d?.shot(`failed-${failed}`).catch(() => {}); }
}
// What a page says, with the texts a screen reader gets. Nothing on Windows may talk about a Mac.
const SAYS = `[document.body.innerText, ...$$('[aria-label], [placeholder], [title]').flatMap((e) => [e.ariaLabel, e.placeholder, e.title])].join(' ')`;
const MAC = /\bMac\b|macOS|Finder|⌘|System Settings|\bin Photos\b(?! in it)|Photos access|from iCloud/;
const mac = async () => assert.doesNotMatch((await d.js(`return ${SAYS}`)).replaceAll(dir, ''), MAC);

try {
  await step('opens with a first screen that says where it will look', async () => {
    d = await open();
    const s = await d.js(`await until(() => $('.hello')); return text('.hello')`);
    assert.match(s, /Keep every trick you’re taught/); assert.match(s, /It looks in Pictures and Videos/);
    assert.equal(await d.js(`return document.documentElement.dataset.on`), 'windows');
    await mac(); await d.shot('1-first');
    assert.equal((await d.js(`return (await saved()).videos.length`)), 0, 'nothing is looked at before the click');
  });
  const hevc = await d.js(`return !!document.createElement('video').canPlayType('video/mp4; codecs="hvc1.1.6.L93.B0"')`);
  console.log(`  This PC ${hevc ? 'can' : 'can’t'} play HEVC, what iPhones film in.`);

  await step('looks through the folders, takes pictures and rates them', async () => {
    assert.match(await d.js(`await click('[data-a=allow]'); return text('main')`), /Looking through your videos/, 'says at once that it is looking'); await d.shot('2-looking');
    await d.js(`await until(() => !$('#far') && !$('.hello'), 'done looking', 120)`);
    assert.equal(await d.js('return await total()'), 3);
    await d.js(`await until(() => $('#results .grid img')?.naturalWidth > 0, 'its picture')`); await d.shot('3-found'); await mac();
    const errors = fs.readFileSync(at('here', 'errors.txt'), 'utf8'); assert.equal(errors, '');
    const pictures = fs.readdirSync(at('here', 'pictures')); assert.equal(pictures.length, hevc ? 3 : 2);
    if (!hevc) assert.match(await d.js(`return text('main')`), /1 video has a format this PC can’t show/);
  });

  await step('the recognizer finds the player, and leaves the roughest drawing', async () => {
    const l = await d.js(`return (await saved()).videos.map((v) => [v.width, v.height, v.sure, v.day])`);
    assert.deepEqual(l[0], [270, 480, 1, filmed]);
    assert.deepEqual(l.slice(1), hevc ? [[270, 480, 1, '2025-10-24']] : [], 'the iPhone one shows diabolo too, on a PC that can open it');
  });

  await step('plays a video, and naming it keeps it', async () => {
    await d.js(`await click('#results .grid button'); await until(() => { const v = $('.player video'); return v?.currentTime > 0.3 && !v.paused; }, 'playing')`);
    assert.deepEqual(await d.js(`const v = $('.player video'); return [v.videoWidth, v.videoHeight, v.error]`), [270, 480, null]);
    await d.js(`await type('#tn', 'Sun'); await type('#by', 'Ann')`); await d.shot('4-name'); await mac();
    await d.js(`$('#by').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); await wait(400)`);
    const v = await d.js(`return (await saved()).videos[0]`);
    assert.deepEqual([v.kind, v.by, v.sure], ['how', 'Ann', 1]);
  });

  await step('a video from an iPhone plays, or it says why not and opens in the PC’s own player', async () => {
    await d.js(`await screen('videos'); await click('[data-a=library]'); await until(() => $$('#library .wall button').length === 3, 'every video')`); await wait(500); await d.shot('5-every-video'); await mac();
    await d.js(`$('#library [aria-label*="Oct 24"]').click(); await until(() => $('.player'), 'the video')`);
    if (hevc) assert.deepEqual(await d.js(`await until(() => $('.player video')?.currentTime > 0.3, 'playing'); const v = $('.player video'); return [v.videoWidth, v.videoHeight]`), [270, 480]);
    else assert.match(await d.js(`await until(() => $('.player .start'), 'the button'); return text('.player .start')`), /can’t play this video here/);
    await d.shot('6-iphone-video'); await mac();
  });

  await step('Settings lists the folders, adds one and takes it out again', async () => {
    await d.js(`await screen('settings')`);
    assert.equal(await d.js(`return $$('.folder').length`), 2); await mac();
    await d.js(`await click('[data-a=addFolder]'); await until(() => $$('.folder').length === 3, 'a third folder')`);
    assert.equal(await d.js('await wait(500); return await total()'), 4);
    await d.shot('7-settings');
    await d.js(`$$('.folder button').at(-1).click(); await until(() => $$('.folder').length === 2, 'two again')`);
    assert.equal(await d.js('await wait(500); return await total()'), 3);
    assert.ok(fs.existsSync(at('From my phone', 'more.mp4')));
  });

  await step('dark, light, and the same as the PC', async () => {
    const back = `getComputedStyle(document.body).backgroundColor`;
    await d.js(`await click('[data-a=theme][data-v=dark]')`); await wait(300); const dark = await d.js(`return ${back}`); await d.js(`await screen('videos')`); await d.shot('8-dark'); await d.js(`await screen('settings')`);
    await d.js(`await click('[data-a=theme][data-v=light]')`); await wait(300); const light = await d.js(`return ${back}`);
    assert.notEqual(dark, light); assert.equal(JSON.parse(fs.readFileSync(at('here', 'window.json'))).theme, 'light');
    await d.js(`await click('[data-a=theme][data-v=dark]')`);
  });

  await step('no screen talks about a Mac, and all of them fit a small window', async () => {
    for (const v of ['practice', 'videos', 'tricks', 'learned', 'settings']) { await d.js(`await screen('${v}')`); await mac(); if (v === 'tricks') await d.shot('9-tricks'); }
    await d.js(`await screen('tricks'); $('#results .lib button[data-a=trick]').click(); await wait(200)`); await mac();
    await d.send('Emulation.setDeviceMetricsOverride', { width: 440, height: 640, deviceScaleFactor: 1, mobile: false });
    for (const v of ['practice', 'videos', 'tricks', 'learned', 'settings']) assert.ok(await d.js(`await screen('${v}'); return document.documentElement.scrollWidth <= innerWidth`), v);
    await d.shot('10-small'); await d.send('Emulation.clearDeviceMetricsOverride');
  });

  await step('a second Diabord shows the first one instead', async () => {
    const p = spawn(exe, more, { env, stdio: 'ignore' }), code = await Promise.race([new Promise((r) => p.on('exit', r)), wait(20e3).then(() => 'still open')]);
    assert.equal(code, 0); assert.equal(await d.js('return 1 + 1'), 2);
  });

  await step('closing saves what was typed a moment ago, and stops everything', async () => {
    await d.js(`await screen('tricks'); $('#results .lib button[data-a=trick]').click(); await wait(200); await type('#xnote', 'typed right before closing')`);
    await close(d); assert.ok(await serverGone(d.port), 'the server stopped');
    const db = new DatabaseSync(at('data', 'diabord.db'), { readOnly: true });
    assert.equal(db.prepare("SELECT count(*) AS n FROM trick WHERE note = 'typed right before closing'").get().n, 1); db.close();
    assert.ok(fs.readdirSync(at('data', 'backups')).length > 0);
  });

  await step('opens again with everything there, in the same colors, without asking again', async () => {
    d = await open();
    assert.equal(await d.js(`return document.documentElement.dataset.theme`), 'dark');
    const v = await d.js(`await screen('videos'); return (await saved()).videos.find((v) => v.by === 'Ann')?.kind`); assert.equal(v, 'how');
    assert.equal(await d.js(`return !!$('.hello')`), false); await wait(500); await d.shot('11-again');
  });

  await step('after a crash the server stops by itself and nothing is lost', async () => {
    d.p.kill('SIGKILL'); await d.gone; assert.ok(await serverGone(d.port), 'the server stopped');
    d = await open(); assert.equal(await d.js(`return (await saved()).videos.filter((v) => v.by === 'Ann').length`), 1);
    await close(d);
  });

  await step('opens where you can see it when the screen it was on is gone', async () => {
    const looks = JSON.parse(fs.readFileSync(at('here', 'window.json'), 'utf8')); assert.ok(looks.at.width > 400, 'it remembers its place');
    fs.writeFileSync(at('here', 'window.json'), JSON.stringify({ ...looks, big: false, at: { x: 9000, y: 5000, width: 900, height: 600 } }));
    d = await open(); await wait(500);
    const [x, y, wide, high, right, bottom] = await d.js(`const s = window.screen; return [screenX, screenY, outerWidth, outerHeight, s.availLeft + s.availWidth, s.availTop + s.availHeight]`);
    assert.ok(x > -20 && y > -20 && x + wide <= right + 20 && y + high <= bottom + 20, `it is at ${x}, ${y}, ${wide} by ${high}, on a screen that ends at ${right}, ${bottom}`);
    await close(d);
  });

  const left = [at('Pictures/iCloud Photos/Photos', 'IMG_0001.MOV'), at('Videos', `VID_${filmed.replaceAll("-", "")}_183000.mp4`)].map((p) => fs.readFileSync(p));
  await step('the videos are exactly as before', async () => { d = null; assert.ok(left[0].equals(fs.readFileSync(sample('upright.mov'))) && left[1].equals(fs.readFileSync(sample('player.mp4')))); });
} finally {
  if (d?.p.exitCode === null) d.p.kill('SIGKILL');
  await wait(1000);
  try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch (e) { console.log('  Left behind: ' + e.message); }
}
console.log(failed ? `${failed} failed` : 'All good');
process.exit(failed ? 1 : 0);
