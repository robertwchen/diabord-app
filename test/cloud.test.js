// The second copy in iCloud Drive: made, kept small, good for getting everything back, and never in the way. Uses a made-up iCloud Drive.
import './on-mac.js';
import { test as always, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { once } from 'node:events';
import { execFileSync, spawn } from 'node:child_process';
import { connectCloud } from '../server/cloud.js';
import { openStore, today } from '../server/db.js';
import { fakePhotos } from './fake-photos.js';

const test = process.platform === 'win32' ? always.skip : always; // Windows has no such copy.
const HELP = 'How to get it back.txt';
let dir, data, drive, store, cloud, started = [];
const V = (id) => ({ id, day: '2026-12-01', at: '2026-12-01T10:00:00Z', seconds: 5, width: 1, height: 2 });
const there = () => fs.readdirSync(path.join(drive, 'Diabord')).sort(), copied = () => there().filter((f) => f.endsWith('.db'));
const note = (text) => { store.act('trick/update', { id: 'A1', note: text }); store.backup(); };
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'diabord-cloud-')); data = path.join(dir, 'data'); drive = path.join(dir, 'drive');
  fs.mkdirSync(drive); store = openStore(data);
  store.addVideo(V('a'), true); store.act('video/save', { photos: ['a'], kind: 'how', en: 'My trick', zh: '扯鈴', type: '1D', by: 'Mei', note: 'left hand' });
  cloud = connectCloud(data, drive, () => store.settings().cloud);
});
afterEach(() => { for (const p of started.splice(0)) p.kill('SIGKILL'); try { store.close(); } catch { /* A test closed it. */ } fs.rmSync(dir, { recursive: true }); });

test('nothing goes to iCloud Drive until it is turned on, and turning it off leaves the copies', async () => {
  store.backup(); await cloud.copy();
  assert.deepEqual([fs.readdirSync(drive), cloud.state()], [[], { last: null, trouble: '' }]);
  store.act('settings/save', { cloud: true }); store.backup(); await cloud.copy();
  assert.equal(copied().length, 1);
  store.act('settings/save', { cloud: false }); note('later'); await cloud.copy();
  assert.equal(copied().length, 1);
});

test('the copy is the same as the newest backup, and is made again only when something changed', async () => {
  store.act('settings/save', { cloud: true }); store.backup(); await cloud.copy(); await cloud.copy();
  const [name] = copied(), at = fs.statSync(path.join(drive, 'Diabord', name)).mtimeMs;
  assert.deepEqual(there(), [HELP, name]);
  assert.ok(fs.readFileSync(path.join(drive, 'Diabord', name)).equals(fs.readFileSync(path.join(data, 'backups', name))));
  assert.match(cloud.state().last, new RegExp(`^${today()} \\d\\d:\\d\\d$`));
  await cloud.copy(); assert.equal(fs.statSync(path.join(drive, 'Diabord', name)).mtimeMs, at);
  fs.rmSync(path.join(drive, 'Diabord', name)); await cloud.copy(); assert.deepEqual(copied(), [name]); // Deleted by mistake: it comes back.
});

test('old copies are thinned out, and no other file is touched', async () => {
  const to = path.join(drive, 'Diabord'); fs.mkdirSync(to);
  for (const f of ['my own notes.txt', 'before-something.db', 'diabord-2026-01-01-090000 2.db']) fs.writeFileSync(path.join(to, f), 'mine');
  for (let d = 1; d <= 28; d++) for (const m of ['01', '02']) for (const t of ['090000', '180000']) fs.writeFileSync(path.join(to, `diabord-2025-${m}-${String(d).padStart(2, '0')}-${t}.db`), 'x');
  store.act('settings/save', { cloud: true }); store.backup(); await cloud.copy();
  const left = there().filter((f) => /^diabord-\d{4}-\d\d-\d\d-\d{6}\.db$/.test(f));
  assert.equal(new Set(left.map((f) => f.slice(0, 18))).size, 30);
  assert.ok(left.length < 40 && left.at(-1).startsWith('diabord-' + today()));
  for (const f of ['my own notes.txt', 'before-something.db', 'diabord-2026-01-01-090000 2.db']) assert.equal(fs.readFileSync(path.join(to, f), 'utf8'), 'mine');
});

test('everything comes back by following the steps in the folder, on a Mac that has no data yet', async () => {
  store.act('trick/update', { id: 'A1', status: 'practicing', note: 'elbow in' }); store.act('settings/save', { cloud: true, theme: 'dark' }); store.backup(); await cloud.copy();
  const { today: a, restored: b, copied: c, canUndo: d, ...was } = store.state(); store.close(); fs.rmSync(data, { recursive: true });
  const help = fs.readFileSync(path.join(drive, 'Diabord', HELP), 'utf8');
  for (const s of ['~/Library/Application Support/Diabord/data', 'diabord.db', 'https://github.com/robertwchen/diabord-app']) assert.ok(help.includes(s), s);
  const next = path.join(dir, 'new mac'); openStore(next).close(); // Opened once and quit.
  assert.deepEqual(fs.readdirSync(next), ['diabord.db'], 'nothing left behind that would spoil the file put in its place');
  fs.renameSync(path.join(next, 'diabord.db'), path.join(next, 'old.db'));
  fs.copyFileSync(path.join(drive, 'Diabord', copied().at(-1)), path.join(next, 'diabord.db'));
  store = openStore(next);
  const { today: e, restored, copied: f, canUndo: g, ...now } = store.state();
  assert.deepEqual([now, restored], [was, null]);
});

test('it says what is wrong, never makes a pretend iCloud Drive, and goes on once it is fixed', async () => {
  store.act('settings/save', { cloud: true }); store.backup();
  const error = console.error; console.error = () => {};
  try {
    fs.rmdirSync(drive); await cloud.copy();
    assert.deepEqual([cloud.state().trouble, fs.existsSync(drive)], ['off', false]);
    fs.mkdirSync(drive, { mode: 0o500 }); await cloud.copy(); assert.equal(cloud.state().trouble, 'denied');
    fs.chmodSync(drive, 0o700); fs.writeFileSync(path.join(drive, 'Diabord'), 'a file in the way'); await cloud.copy(); assert.equal(cloud.state().trouble, 'failed');
    fs.rmSync(path.join(drive, 'Diabord')); await cloud.copy();
    assert.deepEqual([cloud.state().trouble, copied().length], ['', 1]);
  } finally { console.error = error; }
});

/** Runs the server the way the app does. */
async function run(env, photos) {
  const p = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', new URL('../server/index.js', import.meta.url).pathname], { env: { ...process.env, DIABORD_ALBUM: 'off', DIABORD_DATA: data, DIABORD_PORT: '0', ...env }, stdio: ['pipe', 'pipe', 'ignore'] });
  started.push(p);
  const key = 'k'.repeat(64), gone = once(p, 'exit');
  p.stdin.write(JSON.stringify({ key, photos: photos.link, finder: '/nowhere' }) + '\n');
  const base = `http://127.0.0.1:${JSON.parse((await once(p.stdout, 'data'))[0]).port}`, headers = { Cookie: `diabord=${key}`, 'X-Diabord': '1' };
  return { p, gone, state: async () => (await fetch(base + '/api/state', { headers })).json(),
    act: async (name, body) => (await fetch(`${base}/api/${name}`, { method: 'POST', headers, body: JSON.stringify(body) })).json() };
}

test('switched on in the app it copies at once, and once more on quitting; made-up data never gets near the real iCloud Drive', async () => {
  store.close();
  const photos = await fakePhotos({ days: {} });
  try {
    const own = await run({}, photos); // A data folder of its own, and no word about iCloud Drive.
    assert.equal((await own.state()).cloud, null);
    own.p.stdin.end(); await own.gone;
    const a = await run({ DIABORD_CLOUD: drive }, photos);
    assert.deepEqual((await a.state()).cloud, { last: null, trouble: '' });
    assert.equal((await a.act('settings/save', { cloud: 'yes' })).error, 'unknown choice');
    await a.act('settings/save', { cloud: true });
    assert.ok((await a.act('cloud', {})).state.cloud.last.startsWith(today()));
    assert.equal(copied().length, 1);
    await a.act('trick/update', { id: 'A1', note: 'in the last second' });
    await new Promise((r) => setTimeout(r, 1100)); // Copies are named by the second.
    a.p.stdin.end(); assert.equal((await a.gone)[0], 0);
    const last = path.join(dir, 'last'); fs.mkdirSync(last); fs.copyFileSync(path.join(drive, 'Diabord', copied().at(-1)), path.join(last, 'diabord.db'));
    store = openStore(last); assert.equal(store.state().tricks.find((t) => t.id === 'A1').note, 'in the last second');
  } finally { photos.close(); }
});

test('while macOS holds up the copy Diabord goes on, and still quits with everything saved', { timeout: 20e3 }, async () => {
  store.act('settings/save', { cloud: true }); store.close();
  fs.mkdirSync(path.join(drive, 'Diabord')); execFileSync('mkfifo', [path.join(drive, 'Diabord', 'next.tmp')]); // Writing to this waits forever, like a question nobody answers.
  const photos = await fakePhotos({ days: {} });
  try {
    const a = await run({ DIABORD_CLOUD: drive }, photos), from = Date.now();
    await a.act('trick/update', { id: 'A1', note: 'still works' });
    assert.deepEqual((await a.state()).cloud, { last: null, trouble: '' });
    assert.ok(Date.now() - from < 1000);
    a.p.stdin.end();
    assert.ok(await Promise.race([a.gone, new Promise((r) => setTimeout(r, 5000).unref())]), 'it quit by itself');
    store = openStore(data); assert.equal(store.state().tricks.find((t) => t.id === 'A1').note, 'still works');
  } finally { photos.close(); }
});
