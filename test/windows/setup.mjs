// Tries the finished setup file on a real Windows, from installing to uninstalling: npm run test:windows [folder for screenshots]
// It installs and uninstalls Diabord for real, so it only runs on a computer that is there for testing, like GitHub's: CI=true.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawn, spawnSync } from 'node:child_process';

if (process.platform !== 'win32' || !process.env.CI) throw new Error('This installs and uninstalls Diabord. Run it on a Windows computer that is only for testing, with CI=true.');
const root = path.resolve(import.meta.dirname, '../..'), shots = path.resolve(process.argv[2] ?? path.join(root, 'windows/build/shots')), setup = path.join(root, 'windows/build/Diabord-Setup.exe');
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')), { LOCALAPPDATA, APPDATA, USERPROFILE } = process.env;
const home = path.join(LOCALAPPDATA, 'Programs', 'Diabord'), exe = path.join(home, 'Diabord.exe'), start = path.join(APPDATA, 'Microsoft/Windows/Start Menu/Programs/Diabord.lnk'), desktop = path.join(USERPROFILE, 'Desktop', 'Diabord.lnk');
const data = path.join(APPDATA, 'Diabord', 'data', 'diabord.db'), here = path.join(LOCALAPPDATA, 'Diabord');
fs.mkdirSync(shots, { recursive: true });

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, f, seconds = 60) => { for (let n = 0; n < seconds * 4; n++) { const v = await f(); if (v) return v; await wait(250); } throw new Error('never happened: ' + what); };
const run = (file, ...a) => spawnSync(file, a, { encoding: 'utf8', timeout: 5 * 60e3 }).status;
const listed = () => { const r = spawnSync('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Diabord'], { encoding: 'utf8' }); return r.status ? null : r.stdout; };
const running = () => /Diabord\.exe/i.test(execFileSync('tasklist', ['/fi', 'imagename eq Diabord.exe', '/nh'], { encoding: 'utf8' }));
/** What is on the screen, with the title bar and the taskbar. */
const shot = (name) => spawnSync('powershell', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Windows.Forms, System.Drawing; $b = [Windows.Forms.Screen]::PrimaryScreen.Bounds; $p = New-Object Drawing.Bitmap $b.Width, $b.Height; [Drawing.Graphics]::FromImage($p).CopyFromScreen(0, 0, 0, 0, $p.Size); $p.Save('${path.join(shots, name + '.png')}')`], { stdio: 'inherit' });
let failed = 0;
async function step(what, f) { const t = Date.now(); try { await f(); console.log(`✔ ${what} (${((Date.now() - t) / 1000).toFixed(1)} s)`); } catch (e) { failed++; console.log(`✖ ${what}\n    ${e.message.replaceAll('\n', '\n    ')}`); shot(`setup-failed-${failed}`); } }

await step('installs without asking anything', async () => {
  assert.equal(run(setup, '/S'), 0);
  for (const f of [exe, start, desktop, path.join(home, 'Uninstall Diabord.exe'), path.join(home, 'LICENSES.chromium.html')]) assert.ok(fs.existsSync(f), f);
  assert.match(listed(), new RegExp(`DisplayVersion\\s+REG_SZ\\s+${version.replaceAll('.', '\\.')}`));
  assert.equal(running(), false, 'a silent setup doesn’t open it');
  const about = execFileSync('powershell', ['-NoProfile', '-Command', `$v = (Get-Item '${exe}').VersionInfo; "$($v.ProductName) $($v.ProductVersion) $($v.FileDescription)"`], { encoding: 'utf8' }).trim();
  assert.equal(about, `Diabord ${version} Diabord`, 'what Task Manager shows');
});

await step('the installed app works', async () => {
  const p = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(import.meta.dirname, 'app.mjs'), exe, shots], { stdio: 'inherit' });
  assert.equal(await new Promise((r) => p.on('exit', r)), 0);
});

await step('opened the normal way, it keeps its data in AppData', async () => {
  assert.equal(fs.existsSync(data), false);
  spawn(exe, { detached: true, stdio: 'ignore' }).unref();
  await until('its data', () => fs.existsSync(data)); await wait(4000); shot('0-on-the-desktop');
  assert.equal(fs.readFileSync(path.join(here, 'errors.txt'), 'utf8'), '');
});

await step('an update closes an open Diabord, keeps its data, and leaves the desktop alone', async () => {
  const was = fs.readFileSync(data).length; fs.rmSync(desktop); fs.writeFileSync(path.join(home, 'resources', 'app', 'old.js'), '// From an older version.');
  assert.ok(running());
  assert.equal(run(setup, '/S'), 0);
  assert.equal(running(), false); assert.ok(fs.readFileSync(data).length >= was);
  assert.equal(fs.existsSync(path.join(home, 'resources', 'app', 'old.js')), false, 'nothing old stays behind');
  assert.equal(fs.existsSync(desktop), false, 'a shortcut you threw away doesn’t come back');
});

await step('opened by hand, setup shows how far it is and then opens Diabord', async () => {
  spawn(setup, { detached: true, stdio: 'ignore' }).unref();
  await wait(2500); shot('0-setup');
  await until('Diabord to open', running, 120); await wait(5000); shot('0-after-setup');
});

await step('uninstalling takes everything away except what was typed', async () => {
  run(path.join(home, 'Uninstall Diabord.exe'), '/S');
  await until('it is gone', () => !listed() && !fs.existsSync(home));
  for (const f of [start, desktop, here]) assert.equal(fs.existsSync(f), false, f);
  assert.equal(running(), false); assert.ok(fs.existsSync(data), 'the names and notes are still there');
});

await step('after installing again, everything is back', async () => {
  assert.equal(run(setup, '/S'), 0); assert.ok(fs.existsSync(desktop));
  run(path.join(home, 'Uninstall Diabord.exe'), '/S'); await until('it is gone', () => !listed() && !fs.existsSync(home));
});
console.log(failed ? `${failed} failed` : 'All good');
process.exit(failed ? 1 : 0);
