// Tries the finished download the way a stranger's Mac would: npm run test:app (after app/build.sh --download).
// It opens a copy from Diabord.dmg with an empty home folder and made-up Photos, once for each kind of Mac, and blocks Node, Apple's tools and this folder.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { fakePhotos, video } from './fake-photos.js';

const root = path.resolve(import.meta.dirname, '..'), tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'diabord-app-'))), dmg = path.join(root, 'app/build/Diabord.dmg');
const run = (c, ...a) => execFileSync(c, a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
/** Waits up to 100 seconds: a Mac with an Apple chip first translates the Intel Node, which takes about 30. */
const until = async (what, f) => { for (let n = 0; n < 500; n++) { const v = f(); if (v) return v; await new Promise((r) => setTimeout(r, 200)); } throw new Error('never happened: ' + what); };
const blocked = ['/opt/homebrew', '/usr/local', '/Library/Developer', '/Applications/Xcode.app', '/Applications/Diabord.app', root].map((d) => `(subpath "${d}")`).join(' ');

const disk = path.join(tmp, 'disk'), fresh = path.join(tmp, 'Diabord.app');
run('/usr/bin/hdiutil', 'attach', '-nobrowse', '-readonly', '-mountpoint', disk, dmg);
try {
  assert.equal(fs.readlinkSync(path.join(disk, 'Applications')), '/Applications');
  run('/bin/cp', '-Rc', path.join(disk, 'Diabord.app'), fresh);
} catch { run('/bin/cp', '-R', path.join(disk, 'Diabord.app'), fresh); } finally { run('/usr/bin/hdiutil', 'detach', disk); }
run('/usr/bin/codesign', '--verify', '--deep', '--strict', fresh);
// Without these words macOS refuses right away instead of asking.
for (const k of ['NSPhotoLibraryUsageDescription', 'NSAppleEventsUsageDescription']) assert.ok(run('/usr/bin/plutil', '-extract', k, 'raw', path.join(fresh, 'Contents/Info.plist')).trim(), k);

async function tryOn(arch, id) {
  const home = path.join(tmp, arch), app = path.join(home, 'Diabord test.app'), data = path.join(home, 'Library/Application Support/Diabord/data');
  fs.mkdirSync(home);
  run('/bin/cp', '-Rc', fresh, app);
  // Its own name, so it doesn't meet a Diabord that is really in use.
  for (const [k, v] of [['CFBundleIdentifier', id], ['CFBundleName', 'Diabord test']]) run('/usr/bin/plutil', '-replace', k, '-string', v, app + '/Contents/Info.plist');
  run('/usr/bin/codesign', '--force', '--sign', '-', app);
  const day = new Date().toLocaleDateString('sv'), photos = await fakePhotos({ days: { [day]: [video('one', day, '10:00'), video('two', day, '11:00')] } });
  const p = spawn('/usr/bin/sandbox-exec', ['-p', `(version 1)(allow default)(deny file-read* file-write* process-exec ${blocked})`, '/usr/bin/arch', '-arch', arch,
    app + '/Contents/MacOS/Diabord'], { cwd: '/', stdio: 'ignore', env: { HOME: home, CFFIXED_USER_HOME: home, TMPDIR: tmp, PATH: '/usr/bin:/bin', DIABORD_PORT: '0', DIABORD_ALBUM: 'off', DIABORD_PHOTOS: JSON.stringify(photos.link) } });
  const gone = once(p, 'exit');
  try {
    const looked = () => { // Written once the page has opened, asked Photos, and the finder has rated the pictures.
      try { const db = new DatabaseSync(path.join(data, 'diabord.db'), { readOnly: true }); try { return db.prepare('SELECT count(*) AS n FROM checked').get().n; } finally { db.close(); } } catch { return 0; }
    };
    assert.equal(await until('videos looked at', looked), 2);
    const server = run('/bin/ps', '-axwwo', 'pid=,command=').split('\n').find((l) => l.includes(`${path.basename(tmp)}/${arch}/Diabord test.app/Contents/Helpers/node`));
    assert.ok(server, 'the server runs with the Node inside the app');
    assert.ok(!server.includes('test-token'), 'nothing secret in the list of programs');
    p.kill('SIGKILL'); await gone; // Even after a crash the server saves and quits by itself.
    await until('the server quit', () => { try { process.kill(Number.parseInt(server, 10), 0); return false; } catch { return true; } });
    assert.deepEqual(fs.readdirSync(data).sort(), ['backups', 'diabord.db']);
    console.log(`✔ ${arch}: opens, finds Photos, rates videos, quits cleanly`);
  } finally { p.kill('SIGKILL'); photos.close(); }
}
const results = await Promise.allSettled([tryOn('arm64', 'local.diabord.mactest'), tryOn('x86_64', 'local.diabord.mactest2')]);
for (const r of results) if (r.reason) console.error(r.reason);
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(results.some((r) => r.reason) ? 1 : 0);
