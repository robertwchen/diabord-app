// The Windows version's way to your videos: folders instead of Photos. It runs on a Mac too.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import http from 'node:http';
import path from 'node:path';
import { readMoov, readMovie } from '../windows/movie.js';
import { dateInName, openVideos, when } from '../windows/videos.js';
import { connectPhotos } from '../server/photos.js';

process.env.DIABORD_ON = 'windows'; // Before the server is loaded.
const { createServer } = await import('../server/index.js');

const SAMPLES = path.join(import.meta.dirname, 'windows'), WIDE = path.join(SAMPLES, 'wide.mp4'), UPRIGHT = path.join(SAMPLES, 'upright.mov');
const local = (...a) => new Date(...a).getTime();

// Boxes of an mp4 file, to make odd ones.
const u32 = (...n) => { const b = Buffer.alloc(4 * n.length); n.forEach((x, i) => b.writeUInt32BE(x >>> 0, i * 4)); return b; };
const box = (type, ...parts) => { const body = Buffer.concat(parts); return Buffer.concat([u32(body.length + 8), Buffer.from(type, 'latin1'), body]); };
const mvhd = (made, scale = 600, span = 6000) => box('mvhd', u32(0, made, made, scale, span), Buffer.alloc(80));
const track = (kind = 'vide', w = 1920, h = 1080, turned = false) => box('trak', box('tkhd', Buffer.alloc(40), u32(...(turned ? [0, 65536, 0, -65536, 0] : [65536, 0, 0, 0, 65536]), 0, 0, 0, 0x40000000), u32(w * 65536, h * 65536)), box('mdia', box('hdlr', u32(0, 0), Buffer.from(kind, 'latin1'))));
const apple = (...pairs) => box('meta', box('keys', u32(0, pairs.length), ...pairs.map(([k]) => box('mdta', Buffer.from(k)))), box('ilst', ...pairs.map(([, v], i) => box(u32(i + 1).toString('latin1'), box('data', u32(1, 0), Buffer.from(v))))));
const boxed = (...parts) => readMoov(Buffer.concat(parts));
const at1904 = (ms) => ms / 1000 + 2082844800;

test('reads when a video was filmed, how long it is and its size', async () => {
  const read = async (p) => { const f = await fs.promises.open(p); try { return await readMovie(f, (await f.stat()).size); } finally { await f.close(); } };
  const wide = await read(WIDE), up = await read(UPRIGHT);
  assert.deepEqual([wide.width, wide.height, Math.round(wide.seconds), wide.codec], [480, 270, 3, 'avc1']);
  assert.deepEqual([up.width, up.height, Math.round(up.seconds), up.codec], [270, 480, 4, 'hvc1'], 'one filmed upright');
  assert.equal(new Date(up.at).toISOString(), '2025-10-24T22:30:05.000Z', 'Apple’s own date, not the day the file was made');
  assert.equal(await read(import.meta.filename), null, 'not a video');
});

test('reads odd video files without falling over', () => {
  const t = Date.UTC(2024, 4, 9, 18, 30);
  assert.equal(boxed(mvhd(at1904(t)), track()).at, t);
  assert.equal(boxed(mvhd(0), track()).at, null, 'no date');
  assert.equal(boxed(mvhd(100), track()).at, null, 'a clock that was never set');
  assert.equal(boxed(mvhd(at1904(t)), track('soun')), null, 'only sound');
  assert.deepEqual((({ width, height }) => [width, height])(boxed(mvhd(0), track('soun'), track('vide', 1920, 1080, true))), [1080, 1920]);
  const model = ['com.apple.quicktime.model', 'iPhone 15'], day = ['com.apple.quicktime.creationdate', '2023-10-10T20:01:02+0800'];
  assert.equal(boxed(mvhd(at1904(t)), track(), apple(model)).at, t, 'an Apple file that doesn’t say when');
  assert.equal(boxed(mvhd(at1904(t)), track(), apple(model, day)).at, Date.UTC(2023, 9, 10, 12, 1, 2));
  assert.equal(boxed(mvhd(at1904(t)), track(), apple(day, model)).at, Date.UTC(2023, 9, 10, 12, 1, 2));
  // Damaged ones: cut anywhere, or with any byte changed, it gives an answer or null, but never an error.
  const whole = Buffer.concat([mvhd(at1904(t)), track(), apple(model, day)]);
  for (let n = 0; n < whole.length; n++) { readMoov(whole.subarray(0, n)); for (const x of [0, 255]) { const b = Buffer.from(whole); b[n] = x; readMoov(b); } }
});

test('finds the date in the names phones and chat apps give videos', () => {
  assert.equal(dateInName('VID_20251024_183005.mp4'), local(2025, 9, 24, 18, 30, 5));
  assert.equal(dateInName('PXL_20240509_220114123.mp4'), local(2024, 4, 9, 22, 1, 14));
  assert.equal(dateInName('2024-05-09 18.30.05.mov'), local(2024, 4, 9, 18, 30, 5));
  assert.equal(dateInName('VID-20230131-WA0004.mp4'), local(2023, 0, 31, 12));
  assert.equal(dateInName('Screen Recording 2024-05-09 at 18.30.05.mov'), local(2024, 4, 9, 12));
  for (const n of ['IMG_1234.mov', 'IMG_20201399.mp4', 'video 120240509123.mp4', '20990101_120000.mp4', '1700000000000.mp4']) assert.equal(dateInName(n), null, n);
});

test('picks the most trustworthy date', () => {
  const file = { mtimeMs: local(2026, 1, 1), birthtimeMs: local(2026, 1, 2) }, named = 'VID_20240509_183005.mp4', near = local(2024, 4, 9, 22, 30), far = local(2025, 0, 1);
  assert.equal(when({ at: far, filmed: true }, named, file), far, 'Apple’s');
  assert.equal(when({ at: near }, named, file), near, 'the one inside, when the name agrees');
  assert.equal(when({ at: far }, named, file), local(2024, 4, 9, 18, 30, 5), 'the name, for one that was edited later');
  assert.equal(when({ at: null }, named, file), local(2024, 4, 9, 18, 30, 5));
  assert.equal(when({ at: far }, 'a.mp4', file), far);
  assert.equal(when({ at: null }, 'a.mp4', file), file.mtimeMs, 'the file’s, as a last resort');
});

/** A PC's folders with a few videos in them, and the part of Diabord that reads them. */
async function pc(t, more = {}) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'diabord-pc-'))), at = (...p) => path.join(dir, ...p), here = at('here');
  for (const d of ['Pictures', 'Videos', 'Elsewhere']) fs.mkdirSync(at(d));
  const asked = [], shown = [], located = [], pick = [], still = []; // still: what has to be closed first, because Windows deletes nothing that is open.
  const open = (o) => openVideos({ dir: here, usual: [at('Pictures'), at('Videos')], picture: async (p, side) => { asked.push([path.basename(p), side]); return p.includes('unseen') ? Promise.reject(new Error('no')) : Buffer.from('jpeg of ' + path.basename(p)); },
    rate: async (files) => files.map(() => 0.9), choose: async () => pick.shift(), show: (p) => shown.push(p), locate: (p) => located.push(p), ...more, ...o });
  let v = await open();
  t.after(async () => { for (const f of still) await f(); v.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); });
  const put = (from, ...to) => { fs.mkdirSync(path.dirname(at(...to)), { recursive: true }); fs.copyFileSync(from, at(...to)); return at(...to); };
  /** A video like wide.mp4, but not the same one: a box at the end that players skip. */
  const other = (text, ...to) => { const p = put(WIDE, ...to); fs.appendFileSync(p, box('free', Buffer.from(text))); return p; };
  return { at, asked, shown, located, pick, put, other, first: (f) => still.push(f), link: () => connectPhotos(v.link), raw: () => v.link, again: async (o) => { v.close(); v = await open(o); } };
}

test('looks nowhere before you say so, then in the usual folders and the ones inside them', async (t) => {
  const { at, put, other, link } = await pc(t);
  put(UPRIGHT, 'Pictures', 'iCloud Photos', 'Photos', 'IMG_0001.MOV'); put(WIDE, 'Videos', 'VID_20240509_183005.mp4');
  other('hidden', 'Videos', '.trash', 'a.mp4'); fs.writeFileSync(at('Videos', 'notes.txt'), 'x'); fs.writeFileSync(at('Videos', 'broken.mp4'), 'not a video');
  assert.equal(await link().status(), 'undetermined');
  await assert.rejects(link().all());
  await link().ask(); assert.equal(await link().status(), 'authorized');
  const all = await link().all();
  assert.deepEqual(all.map((v) => [v.day, v.width]), [['2025-10-24', 270], ['2024-05-09', 480]], 'newest first, and nothing that isn’t a video');
  assert.deepEqual(await link().folders(), { folders: [at('Pictures'), at('Videos')], away: 0, unseen: 0 });
  assert.match(all[0].id, /^f-[0-9a-f]{32}$/);
});

test('a video keeps its name in Diabord when its file is moved, renamed, copied or on another PC', async (t) => {
  const { at, put, other, link, again } = await pc(t), first = other('one', 'Videos', 'a.mp4'); other('two', 'Videos', 'b.mp4');
  await link().ask();
  const ids = async () => (await link().all()).map((v) => v.id).sort(), was = await ids();
  assert.equal(new Set(was).size, 2, 'two different videos');
  fs.mkdirSync(at('Pictures', 'Diabolo')); fs.renameSync(first, at('Pictures', 'Diabolo', 'Sun.mp4'));
  assert.deepEqual(await ids(), was, 'moved and renamed');
  fs.copyFileSync(at('Pictures', 'Diabolo', 'Sun.mp4'), at('Videos', 'copy of it.mp4'));
  assert.deepEqual(await ids(), was, 'the same video twice shows up once');
  fs.rmSync(at('here'), { recursive: true }); await again(); await link().ask();
  assert.deepEqual(await ids(), was, 'the same on another PC');
  put(UPRIGHT, 'Videos', 'new.mov');
  assert.equal((await ids()).length, 3, 'a new one shows up at the next look');
  fs.rmSync(at('Videos', 'b.mp4'));
  assert.equal((await ids()).length, 2, 'one that is gone does not');
});

test('adds and removes folders, and remembers them', async (t) => {
  const { at, other, link, pick, again } = await pc(t); other('x', 'Elsewhere', 'x.mp4');
  await link().ask(); assert.equal((await link().all()).length, 0);
  pick.push(null); await link().addFolder(); assert.equal((await link().folders()).folders.length, 2, 'closing the window changes nothing');
  pick.push(at('Elsewhere'), at('Elsewhere')); await link().addFolder(); await link().addFolder();
  assert.deepEqual((await link().folders()).folders, [at('Pictures'), at('Videos'), at('Elsewhere')], 'once');
  assert.equal((await link().all()).length, 1);
  await again(); assert.equal(await link().status(), 'authorized'); assert.equal((await link().all()).length, 1, 'after opening Diabord again');
  await link().removeFolder(at('Elsewhere')); assert.equal((await link().all()).length, 0);
  for (const f of (await link().folders()).folders) await link().removeFolder(f);
  assert.deepEqual(await link().all(), [], 'no folders at all');
});

test('leaves Live Photos alone, and counts videos that are only in the cloud without fetching them', async (t) => {
  const opened = [], { at, put, other, link, again, asked } = await pc(t, { away: (s) => s.size === 7 });
  put(WIDE, 'Pictures', 'IMG_1.mov'); fs.writeFileSync(at('Pictures', 'IMG_1.HEIC'), 'photo'); // Its movement: 3 seconds.
  put(UPRIGHT, 'Pictures', 'IMG_2.MOV'); fs.writeFileSync(at('Pictures', 'IMG_2.JPG'), 'photo'); // 4 seconds: a real video with a photo of the same name.
  other('mp4', 'Pictures', 'IMG_3.mp4'); fs.writeFileSync(at('Pictures', 'IMG_3.jpg'), 'photo'); // Only mov files are Live Photos.
  fs.writeFileSync(at('Pictures', 'cloud.mp4'), '7 bytes');
  await link().ask();
  const all = await link().all();
  assert.deepEqual(all.map((v) => Math.round(v.seconds)).sort(), [3, 4]);
  assert.deepEqual((({ away, unseen }) => ({ away, unseen }))(await link().folders()), { away: 1, unseen: 0 });
  assert.deepEqual([opened, asked], [[], []]);
  await again({ away: (s) => s.size !== 7 }); // Later the cloud app took the videos off the PC again. What was read before still counts.
  assert.deepEqual((await link().all()).map((v) => v.id), all.map((v) => v.id));
  const r = await link().media('/thumb?id=' + all[0].id); r.resume();
  assert.equal(r.statusCode, 502); assert.deepEqual(asked, [], 'and a picture would fetch it, so there is none');
});

test('knows a file that is only in the cloud on Windows', { skip: process.platform !== 'win32' && 'needs Windows' }, async (t) => {
  const { at, other, link } = await pc(t); other('here', 'Videos', 'here.mp4');
  const p = at('Videos', 'cloud.mp4'); fs.writeFileSync(p, ''); execFileSync('fsutil', ['sparse', 'setflag', p]); fs.truncateSync(p, 50e6); // Has a size but takes no room, like those of iCloud and OneDrive.
  assert.equal(fs.statSync(p).size, 50e6);
  await link().ask();
  assert.equal((await link().all()).length, 1);
  assert.equal((await link().folders()).away, 1);
});

test('keeps pictures, plays any part of a video, and opens it in the PC’s own player', async (t) => {
  const { at, put, other, link, asked, shown, located } = await pc(t), p = put(WIDE, 'Videos', 'a.mp4'); other('x', 'Videos', 'unseen.mp4');
  await link().ask();
  const all = await link().all(), get = async (url, headers) => { const r = await link().media(url, headers), b = []; for await (const c of r) b.push(c); return [r.statusCode, Buffer.concat(b), r.headers]; };
  const by = async (name) => { for (const v of all) { const [code, b] = await get('/thumb?id=' + v.id); if (code === 200 ? b.includes(name) : name === 'unseen') return v.id; } }, id = await by('a.mp4'), bad = await by('unseen');
  assert.ok(id && bad);
  asked.length = 0; await get('/thumb?size=640&id=' + id); await get('/thumb?id=' + id); await get('/thumb?id=' + bad);
  assert.deepEqual(asked, [], 'no picture is made twice, and none is tried again and again');
  await get('/thumb?size=1000&id=' + id); assert.deepEqual(asked, [['a.mp4', 1000]], 'a large one is made when asked for');
  assert.equal((await link().folders()).unseen, 1);
  const file = fs.readFileSync(p);
  assert.deepEqual((await get('/video?id=' + id)).slice(0, 2), [200, file]);
  const [code, part, h] = await get('/video?id=' + id, { Range: 'bytes=100-199' });
  assert.deepEqual([code, part, h['content-range']], [206, file.subarray(100, 200), `bytes 100-199/${file.length}`]);
  assert.deepEqual((await get('/video?id=' + id, { Range: 'bytes=-50' }))[1], file.subarray(-50));
  assert.equal((await get('/video?id=' + id, { Range: 'bytes=9999999-' }))[0], 416);
  assert.equal((await get('/video?id=f-no'))[0], 404);
  await link().open(id); await link().open('../../secret'); assert.deepEqual(shown, [p]);
  assert.deepEqual([await link().locate(id), located], [{}, [p]]);
  assert.match((await link().locate('../../secret')).error, /isn’t in your folders any more/); assert.equal(located.length, 1);
  fs.rmSync(p); assert.equal((await get('/video?id=' + id))[0], 502, 'gone since the last look');
  void at;
});

test('only Diabord’s own server can ask', async (t) => {
  const { raw } = await pc(t), { port, token } = raw();
  for (const h of [{}, { 'X-Diabord-Token': 'x' }, { 'X-Diabord-Token': 'x'.repeat(token.length) }]) assert.equal((await fetch(`http://127.0.0.1:${port}/status`, { headers: h })).status, 403);
  assert.equal((await fetch(`http://127.0.0.1:${port}/status`, { headers: { 'X-Diabord-Token': token } })).status, 200);
});

test('never changes a video', async (t) => {
  const { at, put, other, link, pick } = await pc(t); put(UPRIGHT, 'Pictures', 'a.mov'); other('b', 'Videos', 'b.mp4'); other('c', 'Elsewhere', 'c.mp4');
  const look = () => ['Pictures', 'Videos', 'Elsewhere'].flatMap((d) => fs.readdirSync(at(d)).map((f) => { const p = at(d, f), s = fs.statSync(p); return [p, s.mtimeMs, s.size, createHash('sha256').update(fs.readFileSync(p)).digest('hex')]; })), was = look();
  await link().ask(); pick.push(at('Elsewhere')); await link().addFolder();
  for (const v of await link().all()) for (const u of ['/thumb?id=', '/video?id=']) { const r = await link().media(u + v.id); r.resume(); await new Promise((ok) => r.on('end', ok)); }
  await link().removeFolder(at('Elsewhere')); await link().all();
  assert.deepEqual(look(), was);
});

test('Diabord finds, names and keeps videos from folders, start to finish', async (t) => {
  const { at, put, other, link, pick, first } = await pc(t), p = other('b', 'Videos', 'b.mp4'); put(UPRIGHT, 'Pictures', 'a.mov');
  let app;
  const start = async () => { const photos = link(); app = createServer({ dir: at('data'), port: 0, photos, rate: photos.rate, pace: 50 }); await app.listen(); };
  first(() => app.close());
  const get = (q) => new Promise((ok, no) => http.get({ host: '127.0.0.1', port: app.server.address().port, path: q, headers: { Cookie: 'diabord=' + app.key }, agent: false }, async (r) => { let b = ''; for await (const c of r) b += c; ok(b); }).on('error', no));
  const act = (a, b = {}) => new Promise((ok, no) => { const r = http.request({ host: '127.0.0.1', port: app.server.address().port, path: '/api/' + a, method: 'POST', headers: { Cookie: 'diabord=' + app.key, 'X-Diabord': '1' }, agent: false }, async (s) => { let x = ''; for await (const c of s) x += c; ok(JSON.parse(x)); }); r.on('error', no); r.end(JSON.stringify(b)); });
  const look = async () => { let r = await act('look'); while (r.looking) r = await act('look', { more: true }); return r; };
  await start();
  assert.match(await get('/'), /<html[^>]* data-on="windows"/);
  let r = await look();
  assert.deepEqual([r.photos, r.places.folders], ['undetermined', [at('Pictures'), at('Videos')]], 'says where it will look before it does');
  await act('allow'); r = await look();
  assert.deepEqual([r.photos, r.total, r.state.videos.length], ['authorized', 2, 2]);
  const { photo } = r.state.videos.find((v) => v.seconds < 3.5);
  await act('video/save', { photos: [photo], kind: 'how', en: 'Sun', by: 'Ann', type: '2D' });
  await app.close();
  fs.renameSync(p, at('Pictures', 'b renamed.mp4')); // While Diabord is closed.
  await start(); r = await look();
  assert.deepEqual([r.state.videos.length, r.state.videos.find((v) => v.photo === photo).by], [2, 'Ann']);
  pick.push(at('Elsewhere')); other('c', 'Elsewhere', 'c.mp4');
  assert.deepEqual((await act('folders/add')).places.folders.length, 3);
  assert.equal((await look()).total, 3);
  assert.equal((await act('folders/remove', { folder: at('Elsewhere') })).places.folders.length, 2);
  r = await look(); assert.deepEqual([r.total, r.state.videos.length], [2, 3], 'what was found there stays in Diabord');
});
