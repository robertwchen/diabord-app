// Someone with years of videos: how long Diabord takes, and whether it stays usable meanwhile: node test/windows/many.mjs <Diabord.exe> [how many videos] [folder for screenshots]
// It leaves its folder with made-up videos behind (about 150 MB) and says where. Meant for GitHub's computers, which are thrown away afterwards.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { openVideos } from '../../windows/videos.js';
import { openApp } from './window.mjs';

const [exe, count = '400', shots] = process.argv.slice(2), N = Number(count), wait = (ms) => new Promise((r) => setTimeout(r, ms));
if (shots) fs.mkdirSync(shots, { recursive: true });
const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'diabord-many-'))), at = (...p) => path.join(dir, ...p), sample = (n) => fs.readFileSync(path.join(import.meta.dirname, n));
console.log('  In ' + dir);
const playing = sample('player.mp4'), other = sample('wide.mp4');
/** The same video as another file: a few spare bytes at the end, which players skip. */
const copy = (b, n) => { const x = Buffer.alloc(12); x.writeUInt32BE(12); x.write('free', 4, 'latin1'); x.writeUInt32BE(n, 8); return Buffer.concat([b, x]); };
const name = (n) => { const d = new Date(Date.now() - (n * 2 + 1) * 864e5); return `VID_${d.toLocaleDateString('sv').replaceAll('-', '')}_1830${String(n % 60).padStart(2, '0')}.mp4`; };
const secs = (t) => ((performance.now() - t) / 1000).toFixed(1) + ' s';
let failed = 0;
async function step(what, f) { try { const said = await f(); console.log(`✔ ${what}${said ? ': ' + said : ''}`); } catch (e) { failed++; console.log(`✖ ${what}\n    ${e.message.replaceAll('\n', '\n    ')}`); } }

await step('5,000 videos in folders are listed', async () => {
  fs.mkdirSync(at('lots', 'notes'), { recursive: true });
  for (let n = 0; n < 5000; n++) { if (n % 250 === 0) fs.mkdirSync(at('lots', `album ${n / 250}`)); fs.writeFileSync(at('lots', `album ${Math.floor(n / 250)}`, name(n)), copy(other, n)); }
  const v = await openVideos({ dir: at('lots', 'notes'), usual: [at('lots')], picture: async () => { throw new Error('not now'); }, rate: async (f) => f.map(() => 0) });
  const get = (u, method = 'GET') => fetch(`http://127.0.0.1:${v.link.port}${u}`, { method, headers: { 'X-Diabord-Token': v.link.token } }).then((r) => r.json());
  await get('/ask', 'POST');
  let t = performance.now(); assert.equal((await get('/all')).videos.length, 5000); const first = secs(t);
  t = performance.now(); assert.equal((await get('/all')).videos.length, 5000); const again = secs(t);
  v.close();
  return `${first} the first time, ${again} after that`;
});

const folders = ['Videos/2024/Diabolo Classroom 扯鈴 🪀', 'Videos/2025', 'Pictures'];
for (const d of folders) fs.mkdirSync(at(d), { recursive: true });
for (let n = 0; n < N; n++) fs.writeFileSync(at(folders[n % 3], n % 50 === 7 ? `${name(n).slice(0, -4)} 甩鈴 “quote” & #1 100%.mp4` : name(n)), copy(n % 2 ? other : playing, n));
// Files that only look like videos.
fs.writeFileSync(at('Videos', 'empty.mp4'), ''); fs.writeFileSync(at('Videos', 'text.mp4'), 'this is no video'.repeat(900)); fs.writeFileSync(at('Videos', 'cut off.mp4'), playing.subarray(0, 30000));
const env = { ...process.env, DIABORD_DATA: at('data'), DIABORD_HERE: at('here'), DIABORD_PORT: '0', DIABORD_FOLDERS: JSON.stringify([at('Pictures'), at('Videos')]) };
delete env.ELECTRON_RUN_AS_NODE;
let d;
const shut = async () => { if (process.platform === 'win32') execFileSync('taskkill', ['/pid', String(d.p.pid)]); else d.p.kill('SIGTERM'); assert.equal(await Promise.race([d.gone, wait(20e3).then(() => 'still open')]), 0); };

await step(`${N} videos are looked through while the window stays usable`, async () => {
  d = await openApp({ exe, env, shots });
  const t = performance.now();
  await d.js(`window.gap = 0; let last = performance.now(); (function tick() { const n = performance.now(); gap = Math.max(gap, n - last); last = n; requestAnimationFrame(tick); })();
    await click('[data-a=allow]'); await until(() => $('#results .grid button'), 'the first video', 120)`);
  const first = secs(t); await d.shot('many-looking');
  const typed = await d.js(`await click('#results .grid button'); const t = performance.now(); await type('#tn', 'Named while it looks'); await type('#by', 'Ann'); return Math.round(performance.now() - t - 120)`);
  await d.js(`await screen('videos'); await until(() => !$('#far') && !$('.hello'), 'done looking', 900)`);
  const all = secs(t), r = await d.js(`return { total: await total(), found: (await saved()).videos.filter((v) => v.sure).length, unsure: (await saved()).videos.filter((v) => !v.sure).length, gap: Math.round(gap) }`);
  assert.equal(fs.readFileSync(at('here', 'errors.txt'), 'utf8'), '');
  assert.ok(r.total >= N && r.total <= N + 3, `it knows ${r.total}`); assert.ok(r.found >= (N / 2) * 0.99, `it found ${r.found} of ${N / 2}`);
  await d.shot('many-found');
  return `the first one after ${first}, all after ${all}; found ${r.found} of ${N / 2}, ${r.unsure} not sure, ${r.total - N} of the 3 broken files listed; typing took ${typed} ms more, the page stood still for at most ${r.gap} ms`;
});
await step('Add a video scrolls to the end', async () => {
  const n = await d.js(`await screen('videos'); await click('[data-a=library]'); for (let n = 0; n < 400 && !text('#tail').includes('all of them'); n++) { scrollTo(0, 1e7); await wait(60); } return new Set($$('.wall button').map((b) => b.dataset.v)).size`);
  assert.ok(n >= N, `only ${n}`); await d.shot('many-library'); return `${n} videos`;
});
await step('the memory it uses', () => {
  if (process.platform !== 'win32') return 'only measured on Windows';
  const l = execFileSync('tasklist', ['/fi', 'imagename eq Diabord.exe', '/nh', '/fo', 'csv'], { encoding: 'utf8' }).trim().split('\n').map((x) => Number(x.split('","').at(-1).replace(/\D/g, '')) / 1024);
  return `${Math.round(l.reduce((a, b) => a + b, 0))} MB in ${l.length} processes`;
});
await step('opened again, it knows them all without looking again', async () => {
  await shut(); const t = performance.now(); d = await openApp({ exe, env, shots });
  await d.js(`await until(() => $('#results .grid img')?.naturalWidth, 'the pictures')`); const open = secs(t);
  assert.ok(await d.js('return await total()') >= N); const looked = secs(t);
  assert.equal(await d.js(`return (await saved()).videos.filter((v) => v.by === 'Ann').length`), 0, 'what was typed but not saved is not saved by itself');
  await shut();
  return `pictures after ${open}, looked for new ones after ${looked}`;
});
console.log(failed ? `${failed} failed` : 'All good');
process.exit(failed ? 1 : 0);
