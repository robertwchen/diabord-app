// Makes sure nothing that was saved can get lost: crashes, a missing or damaged file, videos taken out by mistake.
import './on-mac.js';
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { openStore, bringData } from '../server/db.js';

let dir;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'diabord-safe-')); });
afterEach(() => { fs.rmSync(dir, { recursive: true }); });
const V = (id) => ({ id, day: '2026-12-01', at: '2026-12-01T10:00:00Z', seconds: 5, width: 1, height: 2 });
const file = () => path.join(dir, 'diabord.db'), list = () => fs.readdirSync(path.join(dir, 'backups')).sort();
const clip = (s, id) => s.state().videos.find((v) => v.photo === id);
function filled() {
  const s = openStore(dir);
  s.addVideo(V('a'), true); s.addVideo(V('b'), true);
  s.act('video/save', { photos: ['a'], kind: 'how', en: 'My trick', type: '1D', by: 'Mei', note: 'left hand' });
  return s;
}

test('a video taken out by mistake comes back with its name, teacher and comment', () => {
  const s = filled(), was = clip(s, 'a');
  s.act('video/hide', { photos: ['a'] });
  assert.deepEqual([clip(s, 'a').trick, clip(s, 'a').by, clip(s, 'a').hidden], [null, '', 1]);
  s.act('video/show', { photos: ['a'] });
  assert.deepEqual(clip(s, 'a'), was);
  s.act('video/hide', { photos: ['a'] }); s.act('trick/delete', { id: was.trick }); s.act('video/show', { photos: ['a'] });
  assert.deepEqual([clip(s, 'a').trick, clip(s, 'a').by], [null, 'Mei']); // Its trick is gone, the video is not.
  s.close();
});

test('a taken out teaching video is not put in the Photos album', () => {
  const s = filled(), id = clip(s, 'a').trick;
  s.act('trick/update', { id, status: 'practicing' }); assert.deepEqual(s.forAlbum(), ['a']);
  s.act('video/hide', { photos: ['a'] }); assert.deepEqual(s.forAlbum(), []);
  s.close();
});

test('backups are made only when something changed, and old ones are thinned out', () => {
  let s = filled(); s.backup(); s.backup(); assert.equal(list().length, 1);
  s.close(); s = openStore(dir); s.backup(); assert.equal(list().length, 1); // Reopening alone makes no new copy.
  const b = path.join(dir, 'backups');
  fs.writeFileSync(path.join(b, 'before-something.db'), 'x');
  for (let d = 1; d <= 80; d++) for (const t of ['090000', '180000']) fs.writeFileSync(path.join(b, `diabord-2025-${String(1 + Math.floor((d - 1) / 28)).padStart(2, '0')}-${String(1 + (d - 1) % 28).padStart(2, '0')}-${t}.db`), 'x');
  s.act('trick/update', { id: 'A1', note: 'x' }); s.backup(); s.close();
  const left = list().filter((f) => f.startsWith('diabord-')), days = new Set(left.map((f) => f.slice(8, 18)));
  assert.equal(days.size, 60);
  assert.ok(left.length < 90 && list().includes('before-something.db') && !list().includes('next.db'));
});

for (const [what, harm] of Object.entries({
  missing: () => fs.rmSync(file()),
  empty: () => fs.writeFileSync(file(), ''),
  'cut short': () => fs.truncateSync(file(), 9000),
  'overwritten with junk': () => fs.writeFileSync(file(), 'not a database '.repeat(5000)),
})) {
  test(`data that is ${what} comes back from the newest good copy`, () => {
    let s = filled(); s.backup(); s.close();
    fs.writeFileSync(path.join(dir, 'backups/diabord-2099-01-01-000000.db'), 'a broken copy '.repeat(900));
    harm();
    s = openStore(dir);
    assert.equal(clip(s, 'a').by, 'Mei');
    assert.match(s.state().restored, /^diabord-20\d\d/);
    s.close();
    assert.equal(fs.readdirSync(dir).some((f) => f.startsWith('damaged-')), what !== 'missing'); // The bad file is kept.
    s = openStore(dir); assert.equal(s.state().restored, null); s.close();
  });
}

test('everything that was confirmed survives the app being killed in the middle of saving', { timeout: 60e3 }, async () => {
  const job = `import { openStore } from ${JSON.stringify(new URL('../server/db.js', import.meta.url).href)};
    const s = openStore(process.argv[1]), from = Number(process.argv[2]);
    for (let n = from; ; n++) {
      s.addVideo({ id: 'v' + n, day: '2026-12-01', at: '2026-12-01T10:00:00Z', seconds: 5, width: 1, height: 2 }, true);
      s.act('video/save', { photos: ['v' + n], kind: 'me', en: 'Trick ' + n, type: '2D', note: 'note ' + n });
      if (n % 25 === 0) s.backup();
      (await import('node:fs')).writeSync(1, n + '\\n');
    }`;
  let next = 0;
  for (let round = 0; round < 12; round++) {
    const p = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', '--input-type=module', '-e', job, dir, String(next)]);
    let out = '', err = '';
    p.stdout.on('data', (d) => { out += d; if (out.split('\n').length > 5 + round * 4) p.kill('SIGKILL'); });
    p.stderr.on('data', (d) => { err += d; });
    await new Promise((r) => p.on('close', r));
    assert.equal(err, '');
    const done = out.split('\n').slice(0, -1).map(Number), s = openStore(dir), { videos, tricks, restored } = s.state();
    assert.equal(restored, null);
    assert.ok(done.length);
    for (const n of done) {
      const v = videos.find((x) => x.photo === 'v' + n);
      assert.equal(v?.note, 'note ' + n);
      assert.equal(tricks.find((t) => t.id === v.trick)?.en, 'Trick ' + n);
    }
    next = Math.max(next, ...videos.map((v) => Number(v.photo.slice(1)))) + 1;
    s.close();
  }
  const d = new DatabaseSync(file());
  assert.equal(d.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
  assert.deepEqual(d.prepare('PRAGMA foreign_key_check').all(), []);
  d.close();
});

test('data from before the lists could be reordered keeps its order', () => {
  let s = openStore(dir); s.close();
  const db = new DatabaseSync(path.join(dir, 'diabord.db'));
  db.exec(`ALTER TABLE trick DROP COLUMN place;
    UPDATE trick SET status = 'practicing', moved_at = '2026-12-0' || substr(id, 2) WHERE id IN ('A1', 'A2', 'A3');
    UPDATE trick SET status = 'next', moved_at = '2026-12-0' || substr(id, 2) WHERE id IN ('B1', 'B2');`);
  db.close();
  s = openStore(dir);
  const order = (status) => s.state().tricks.filter((t) => t.status === status).sort((a, b) => a.place - b.place).map((t) => t.id).join(' ');
  assert.deepEqual([order('practicing'), order('next')], ['A3 A2 A1', 'B1 B2']);
  s.act('trick/move', { id: 'A1', status: 'next', before: 'B2' }); s.close();
  s = openStore(dir);
  assert.deepEqual([order('practicing'), order('next')], ['A3 A2', 'B1 A1 B2'], 'opening again does not reorder');
  s.close();
});

test('a full disk: a save is refused with a clear reason, and nothing saved before is lost', { skip: process.platform !== 'darwin' && 'needs a Mac' }, () => {
  const run = (c, ...a) => execFileSync(c, a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }), name = 'DiabordTest' + process.pid, vol = '/Volumes/' + name;
  const disk = run('hdiutil', 'attach', '-nomount', 'ram://24576').trim(); // 12 MB of memory that acts as a disk.
  try {
    run('diskutil', 'erasevolume', 'HFS+', name, disk);
    let s = openStore(vol + '/data');
    const kept = [], add = (en) => kept.push(s.act('trick/add', { en, type: '2D', link: 'https://example.com/' + 'x'.repeat(1500) }).id);
    const allThere = () => { const ids = new Set(s.state().tricks.map((t) => t.id)); return kept.every((id) => ids.has(id)); };
    for (let n = 0; n < 5; n++) add('Before ' + n);
    const filler = fs.openSync(vol + '/filler', 'w');
    for (const size of [65536, 512]) assert.throws(() => { for (;;) fs.writeSync(filler, Buffer.alloc(size)); }, { code: 'ENOSPC' });
    assert.throws(() => { for (let n = 0; n < 500; n++) add('While full ' + n); }, /disk is full/);
    assert.ok(allThere());
    fs.ftruncateSync(filler, 0); fs.closeSync(filler);
    add('After making room'); s.close();
    s = openStore(vol + '/data');
    assert.ok(allThere()); assert.equal(s.state().restored, null);
    s.close();
  } finally { run('hdiutil', 'detach', '-force', disk); }
});

test('data next to the code moves to its own place once, whole, and the old folder stays exactly as it was', () => {
  const s = filled(), was = s.state(), to = path.join(dir, 'new/place/data'), from = path.join(dir, 'old');
  s.backup(); s.act('trick/update', { id: 'A1', note: 'last one' }); s.close();
  fs.mkdirSync(from); for (const f of ['diabord.db', 'backups']) fs.renameSync(path.join(dir, f), path.join(from, f));
  const all = (d) => Object.fromEntries(fs.readdirSync(d, { recursive: true }).filter((f) => fs.statSync(path.join(d, f)).isFile()).map((f) => [f, fs.readFileSync(path.join(d, f), 'base64')]));
  const before = all(from);
  assert.ok(Object.keys(before).length > 1);
  fs.mkdirSync(to + '.new', { recursive: true }); fs.writeFileSync(to + '.new/diabord.db', 'cut short'); // An earlier try that never finished.
  assert.equal(bringData(from, to), true);
  assert.deepEqual([all(to), all(from), fs.existsSync(to + '.new')], [before, before, false]);
  if (process.platform !== 'win32') assert.equal(fs.statSync(to).mode & 0o777, 0o700);
  const n = openStore(to);
  assert.deepEqual([n.state().videos, n.state().tricks.find((t) => t.id === 'A1').note, n.state().restored], [was.videos, 'last one', null]);
  n.act('trick/update', { id: 'A1', note: 'typed in the new place' }); n.close();
  assert.equal(bringData(from, to), false); // Never again, so nothing new is written over.
  const again = openStore(to); assert.equal(again.state().tricks.find((t) => t.id === 'A1').note, 'typed in the new place'); again.close();
  assert.deepEqual(all(from), before);
  assert.equal(bringData(path.join(dir, 'nothing'), path.join(dir, 'other')), false); // Someone new.
  assert.equal(fs.existsSync(path.join(dir, 'other')), false);
});

test('if the data can’t be copied, nothing half done is left in the new place', { skip: process.platform === 'win32' && 'data never moves there' }, () => {
  filled().close();
  const from = path.join(dir, 'old'), to = path.join(dir, 'data');
  fs.mkdirSync(from); fs.renameSync(file(), path.join(from, 'diabord.db')); fs.writeFileSync(path.join(from, 'secret'), 'x', { mode: 0 });
  assert.throws(() => bringData(from, to), /EACCES/);
  assert.equal(fs.existsSync(to), false);
});

test('data from a newer Diabord is not opened, and not changed', () => {
  filled().close();
  const db = new DatabaseSync(file()); assert.equal(db.prepare('PRAGMA user_version').get().user_version, 1);
  db.exec('PRAGMA user_version = 2'); db.close();
  const was = fs.readFileSync(file(), 'base64');
  assert.throws(() => openStore(dir), /newer Diabord/);
  assert.deepEqual([fs.readFileSync(file(), 'base64') === was, fs.readdirSync(dir)], [true, ['diabord.db']]);
});

test('data from version 1.2 gets a place for the shared IDs, and version 1.2 could still read it', () => {
  filled().close();
  const db = new DatabaseSync(file()); db.exec('ALTER TABLE video DROP COLUMN shared; PRAGMA user_version = 0');
  const old = JSON.parse(db.prepare("SELECT value FROM meta WHERE key = 'settings'").get().value); delete old.whole;
  db.prepare("UPDATE meta SET value = ? WHERE key = 'settings'").run(JSON.stringify(old)); db.close();
  const s = openStore(dir);
  assert.deepEqual([clip(s, 'a').by, s.settings().whole, s.known().map((v) => v.shared)], ['Mei', false, ['', '']]);
  s.share({ a: 'cloud-a' }); assert.equal(s.known().find((v) => v.id === 'a').shared, 'cloud-a');
  s.backup(); s.close();
  const copy = new DatabaseSync(path.join(dir, 'backups', list().at(-1)), { readOnly: true });
  assert.equal(copy.prepare('PRAGMA user_version').get().user_version, 1); copy.close();
});
