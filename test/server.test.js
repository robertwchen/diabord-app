import { test, beforeEach, afterEach } from 'node:test';
import './on-mac.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { createServer } from '../server/index.js';
import { connectPhotos } from '../server/photos.js';
import { openStore, today } from '../server/db.js';
import { fakePhotos, video } from './fake-photos.js';

let dir, photos, app, port, scores;
const TODAY = today();
const V = (id, day = TODAY, time = '10:00') => { const { created, ...x } = video(id, day, time); return { ...x, at: created }; };
beforeEach(async () => {
  scores = { 0: 0.9, 1: 0.9 }; // In the order the finder is handed them.
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'diabord-test-'));
  photos = await fakePhotos({ days: { [TODAY]: [video('p1', TODAY, '10:00'), video('p2', TODAY, '11:00')], '2020-01-02': [video('old', '2020-01-02', '10:00')] } });
  app = createServer({ dir, port: 0, photos: connectPhotos(photos.link), albumDelay: 1e6, rate: async (f) => f.map((x) => scores[path.basename(x, '.jpg')] ?? 0) });
  port = await app.listen();
});
afterEach(async () => { await app.close(); photos.close(); fs.rmSync(dir, { recursive: true }); });

const raw = (p, { method = 'GET', headers = {}, body } = {}) => new Promise((ok, no) => {
  const r = http.request({ host: '127.0.0.1', port, path: p, method, headers, agent: false }, async (s) => { let b = ''; for await (const c of s) b += c; ok({ code: s.statusCode, headers: s.headers, body: b }); });
  r.on('error', no); r.end(body);
});
const cookie = () => ({ Cookie: 'diabord=' + app.key });
const get = async (p) => { const r = await raw(p, { headers: cookie() }); return { code: r.code, ...JSON.parse(r.body) }; };
const act = async (a, b = {}) => { const r = await raw('/api/' + a, { method: 'POST', headers: { ...cookie(), 'X-Diabord': '1' }, body: JSON.stringify(b) }); return { code: r.code, ...JSON.parse(r.body) }; };
const clip = (r, id) => r.state.videos.find((v) => v.photo === id);
const fill = (...ids) => ids.forEach((id) => app.store.addVideo(V(id), true));
const trick = (r, id) => r.state.tricks.find((t) => t.id === id);

test('only the right key, host and header get in', async () => {
  assert.equal((await raw('/')).code, 403);
  assert.equal((await raw('/api/state', { headers: { Cookie: 'diabord=' + 'a'.repeat(64) } })).code, 403);
  assert.equal((await raw('/api/state', { headers: { ...cookie(), Host: 'evil.example' } })).code, 403);
  assert.equal((await raw('/thumb?id=p1')).code, 403);
  assert.equal((await raw('/open?key=nope')).code, 403);
  assert.equal((await raw('/', { headers: { Cookie: 'diabord=' + 'é'.repeat(64) } })).code, 403);
  assert.equal((await raw('/api/undo', { method: 'POST', headers: cookie(), body: '{}' })).code, 403);
  assert.equal((await raw('/api/state', { method: 'DELETE', headers: cookie() })).code, 405);
  assert.equal((await raw('/..%2fdata/key', { headers: cookie() })).code, 404);
  const r = await raw('/open?key=' + app.key);
  assert.equal(r.code, 303);
  assert.match(r.headers['set-cookie'][0], /HttpOnly; SameSite=Strict/);
  assert.equal((await raw('/', { headers: cookie() })).code, 200);
  assert.equal(fs.existsSync(path.join(dir, 'key')), false); // The key is never in a file.
});

test('starts with the 2D roadmap, linked and unmarked', async () => {
  const s = await get('/api/state');
  assert.equal(s.tricks.length, 42);
  assert.ok(s.tricks.every((t) => t.status === '' && t.en && t.type === '2D'));
  assert.deepEqual(s.tricks.filter((t) => !t.link).map((t) => t.id), ['X4']);
  assert.equal(new Set(s.tricks.map((t) => t.link)).size, 42);
});

test('the finder adds sure and unsure videos once, and nothing else', async () => {
  const { findNew } = await import('../server/finder.js');
  const by = { a: 0.02, b: 0.3, c: 0.9, d: 0.01 }, times = ['01:00', '05:00', '09:00', '09:10'], rated = [];
  const list = Object.keys(by).map((id, n) => V(id, TODAY, times[n])), link = connectPhotos(photos.link);
  // One at a time, so file numbers are known.
  let added = 0;
  for (const v of list) added += await findNew({ store: app.store, photos: link, videos: [v], rate: async () => { rated.push(v.id); return [by[v.id]]; } });
  const s = app.store.state().videos;
  assert.equal(added, 3);
  assert.deepEqual(s.map((v) => [v.photo, v.sure]).sort(), [['b', 0], ['c', 1], ['d', 0]]); // d was filmed 10 minutes after c.
  assert.equal(await findNew({ store: app.store, photos: link, videos: list, rate: async () => { throw new Error('looked twice'); } }), 0);
  assert.deepEqual(rated, ['a', 'b', 'c', 'd']);
});

test('looking twice at once searches once, and a missing preview is tried again', async () => {
  photos.noThumb = ['p2'];
  const [a, b] = await Promise.all([act('look'), act('look')]);
  assert.deepEqual([a.added, b.added, a.photos], [1, 1, 'authorized']);
  assert.equal(photos.log.filter((l) => l === 'GET /thumb').length, 3);
  photos.noThumb = [];
  assert.equal((await act('look')).added, 1);
  assert.equal((await act('look')).added, 0);
});

test('someone new gets all of Photos looked through, newest first, and is told how far it is', async () => {
  const seen = [], days = {};
  for (let n = 0; n < 70; n++) { const d = `20${26 - Math.floor(n / 10)}-01-${String(28 - (n % 10) * 2).padStart(2, '0')}`; days[d] = [video('n' + n, d, '10:00')]; }
  await app.close(); photos.days = days;
  let go; const held = new Promise((r) => { go = r; });
  const rate = async (files) => { seen.push(files.length); if (seen.length === 2) await held; return files.map(() => 0.9); };
  app = createServer({ dir, port: 0, photos: connectPhotos(photos.link), albumDelay: 1e6, pace: 150, rate }); port = await app.listen();
  let r = await act('look'); while (!r.looking.done) r = await act('look', { more: true }); // The first part takes longer on a busy computer.
  assert.deepEqual([r.looking, r.total, r.added], [{ done: 30, of: 70 }, 70, 30]);
  assert.deepEqual(r.state.videos.map((v) => v.photo).slice(0, 3), ['n0', 'n1', 'n2'], 'the newest are there already');
  r = await act('look', { more: true }); assert.equal(r.looking.done, 30, 'asking again does not start over');
  go();
  while (r.looking) r = await act('look', { more: true });
  assert.deepEqual([r.added, r.state.videos.length, seen], [70, 70, [30, 30, 10]]);
  r = await act('look', { more: true }); assert.deepEqual([r.added, r.looking], [70, undefined]);
  r = await act('look'); assert.deepEqual([r.added, r.looking, seen.length], [0, undefined, 3], 'nothing is looked at twice');
});

test('one session is judged together, also when it is longer than one part', async () => {
  const { findNew } = await import('../server/finder.js'), parts = [];
  const videos = Array.from({ length: 50 }, (_, n) => V('s' + n, TODAY, `10:${String(59 - n).padStart(2, '0')}`));
  await findNew({ store: app.store, photos: connectPhotos(photos.link), videos, rate: async (f) => { parts.push(f.length); return f.map((_, n) => (n === 49 ? 0.9 : 0.01)); } });
  assert.deepEqual([parts, app.store.state().videos.length], [[50], 30], 'the one that is sure, and what was filmed within half an hour of it');
});

test('quitting in the middle of a long search is quick, and the rest is looked at the next time', async () => {
  await app.close(); let parts = 0;
  photos.days = Object.fromEntries(Array.from({ length: 9 }, (_, n) => [`2026-0${n + 1}-01`, Array.from({ length: 30 }, (_, k) => video(`m${n}-${k}`, `2026-0${n + 1}-01`, `${10 + Math.floor(k / 2)}:${k % 2 ? 40 : 10}`))]));
  const open = (rate) => createServer({ dir, port: 0, photos: connectPhotos(photos.link), albumDelay: 1e6, pace: 100, rate });
  app = open((files, signal) => (parts++ ? new Promise((_, no) => signal.addEventListener('abort', () => no(signal.reason))) : files.map(() => 0.9))); port = await app.listen();
  let { looking } = await act('look'); while (!looking.done) ({ looking } = await act('look', { more: true })); // The first part takes longer on a busy computer.
  const since = Date.now();
  assert.ok(looking.done > 0 && looking.done < looking.of);
  await app.close();
  assert.ok(Date.now() - since < 1500);
  app = open(async (files) => files.map(() => 0.9)); port = await app.listen();
  let r = await act('look'); while (r.looking) r = await act('look', { more: true });
  assert.deepEqual([r.added, r.state.videos.length], [270 - looking.done, 270]);
});

test('macOS is asked about Photos only when you say so', async () => {
  photos.access = 'undetermined';
  assert.equal((await get('/api/state')).photos, 'undetermined');
  assert.equal((await act('look')).photos, 'undetermined');
  assert.ok(!photos.log.includes('POST /ask'));
  assert.equal((await act('allow')).code, 200);
  assert.ok(photos.log.includes('POST /ask'));
  await new Promise((r) => setTimeout(r, 20));
  const r = await act('look'); assert.deepEqual([r.photos, r.added], ['authorized', 2]);
});

test('on another Mac every video is found again, with its name, also the ones taken out', async () => {
  const at = (id, day, time, seconds = 12) => video(id, day, time, seconds), ids = (list) => list.map((v) => v.id);
  photos.days = { '2026-03-01': [at('a', '2026-03-01', '10:00'), at('b', '2026-03-01', '11:00'), at('c', '2026-03-01', '12:00'), at('d', '2026-03-01', '13:00'), at('e', '2026-03-01', '14:00')] };
  photos.shared = { a: 'cloud:001:a/+=', b: 'cloud-b' };
  await app.close(); const open = async (score) => { app = createServer({ dir, port: 0, photos: connectPhotos(photos.link), albumDelay: 1e6, rate: async (f) => f.map(() => score) }); port = await app.listen(); };
  await open(0.9); await act('look');
  for (const [id, en] of [['a', 'Sun'], ['b', 'Moon'], ['c', 'Star'], ['e', 'Gone']]) await act('video/save', { photos: [id], kind: 'how', en, by: 'Mei', type: '2D' });
  await act('video/hide', { photos: ['b'] }); await act('video/hide', { photos: ['d'] });
  await app.close(); // Lets it finish writing down the shared IDs.
  // The new Mac: other IDs, a clip that looks the same as "a" by time, and one filmed a second later than "c" with another length.
  photos.days = { '2026-03-01': [at('A2', '2026-03-01', '10:00'), at('twin', '2026-03-01', '10:00'), at('B2', '2026-03-01', '11:00'), at('C2', '2026-03-01', '12:00', 12.1), at('other', '2026-03-01', '14:00', 14), at('D2', '2026-03-01', '13:00')] };
  photos.shared = { A2: 'cloud:001:a/+=', B2: 'cloud-b' };
  await open(0.01);
  let r = await act('look'); const name = (id) => { const v = clip(r, id); return v && [r.state.tricks.find((t) => t.id === v.trick)?.en, v.by, v.hidden]; };
  assert.deepEqual([name('A2'), name('C2'), name('e')], [['Sun', 'Mei', 0], ['Star', 'Mei', 0], ['Gone', 'Mei', 0]], 'one that is not in Photos keeps everything too');
  assert.deepEqual([name('B2'), name('D2')], [[undefined, '', 1], [undefined, '', 1]], 'taken out ones stay out');
  assert.equal((await act('video/show', { photos: ['B2'] })).state.videos.find((v) => v.photo === 'B2').by, 'Mei');
  assert.deepEqual(r.state.videos.filter((v) => !['A2', 'B2', 'C2', 'D2', 'e'].includes(v.photo)).map((v) => v.photo).sort(), ['other', 'twin'], 'the rest is new, close in time to known ones');
  photos.log.length = 0; await act('look'); assert.ok(!photos.log.includes('GET /here'), 'not asked again when nothing changed');
  photos.days = {}; r = await act('look'); assert.equal(r.state.videos.length, 7, 'an empty Photos changes nothing');
});

test('a clip that is in Photos fewer times on another Mac keeps the name, not the copy that was taken out', async () => {
  const at = (id) => video(id, '2026-03-01', '10:00');
  photos.days = { '2026-03-01': [at('a'), at('b'), at('c')] };
  await app.close(); const open = async (score) => { app = createServer({ dir, port: 0, photos: connectPhotos(photos.link), albumDelay: 1e6, rate: async (f) => f.map(() => score) }); port = await app.listen(); };
  await open(0.9); await act('look');
  await act('video/hide', { photos: ['a', 'b'] }); await act('video/save', { photos: ['c'], kind: 'how', en: 'Sun', type: '2D' });
  await app.close();
  photos.days = { '2026-03-01': [at('only')] };
  await open(0.01);
  const v = clip(await act('look'), 'only'); assert.ok(v.trick); assert.equal(v.hidden, 0);
});

test('if the finder fails, nothing is marked as checked', async () => {
  const { findNew } = await import('../server/finder.js');
  const o = { store: app.store, photos: connectPhotos(photos.link), videos: [V('p1')] };
  await assert.rejects(findNew({ ...o, rate: async () => { throw new Error('no'); } }));
  assert.ok(app.store.isNew('p1'));
});

test('naming many videos at once, and undo', async () => {
  fill('p1', 'p2', 'p3');
  let r = await act('video/save', { photos: ['p1', 'p2'], kind: 'how', en: 'feed the sun (FTS)', by: 'Ida', type: '1D' });
  assert.equal(r.state.tricks.length, 42);
  assert.deepEqual([clip(r, 'p1').trick, clip(r, 'p2').by, clip(r, 'p3').trick, trick(r, 'D4').status], ['D4', 'Ida', null, '']);
  assert.match(r.message, /Saved 2 videos to Feed the Sun/);
  r = await act('video/save', { photos: ['p1'], kind: 'me', en: 'Ida’s trick', type: '3D' });
  assert.equal(r.state.tricks.length, 43);
  assert.equal(clip(r, 'p1').by, 'Ida'); // Not mentioned, so not changed.
  r = await act('undo');
  assert.deepEqual([r.state.tricks.length, clip(r, 'p1').trick, clip(r, 'p1').kind], [42, 'D4', 'how']);
  assert.equal((await act('undo')).code, 400);
});

test('a video without a trick name, taken out, brought back and cleared', async () => {
  fill('p1');
  let r = await act('video/save', { photos: ['p1'], kind: 'how', by: 'Mei', type: 'Vertax' });
  assert.deepEqual([trick(r, r.id).en, trick(r, r.id).type], ['', 'Vertax']);
  r = await act('video/hide', { photos: ['p1'] });
  assert.deepEqual([clip(r, 'p1').hidden, clip(r, 'p1').trick], [1, null]);
  r = await act('undo');
  assert.deepEqual([clip(r, 'p1').hidden, clip(r, 'p1').by], [0, 'Mei']);
  r = await act('video/clear', { photos: ['p1'] });
  assert.equal(clip(r, 'p1').trick, null);
  await act('video/hide', { photos: ['p1'] });
  assert.equal(clip(await act('video/show', { photos: ['p1'] }), 'p1').hidden, 0);
});

test('a missed video can be added from its day', async () => {
  assert.deepEqual((await get('/api/library?from=2020-01-02')).videos.map((x) => x.id), ['old']);
  const r = await act('video/add', { photo: 'old', day: '2020-01-02' });
  assert.deepEqual([clip(r, 'old').day, clip(r, 'old').sure], ['2020-01-02', 1]);
  assert.equal((await act('video/add', { photo: 'nope', day: '2020-01-02' })).code, 400);
  assert.equal((await act('video/add', { photo: 'old', day: 'x' })).code, 400);
});

test('scrolling back through Photos reaches every video once, newest first, and then stops', async () => {
  const seen = []; let next = '', calls = 0;
  do { const r = await get('/api/library?from=' + next); seen.push(...r.videos.map((v) => v.id)); next = r.next; calls++; } while (next && calls < 100);
  assert.deepEqual(seen, ['p2', 'p1', 'old']);
  assert.equal(next, null);
  assert.equal((await get('/api/library?from=x')).code, 400);
  photos.access = 'denied';
  assert.deepEqual((await get('/api/library')).videos, []);
});

test('learned keeps its date until it is undone', async () => {
  let r = await act('trick/update', { id: 'D4', status: 'learned' });
  assert.equal(trick(r, 'D4').learned_on, TODAY);
  r = await act('trick/update', { id: 'D4', status: 'practicing' });
  assert.equal(trick(r, 'D4').learned_on, null);
});

test('adding a trick with a link, with or without working on it', async () => {
  let r = await act('trick/add', { en: 'New one', type: '1D', link: 'https://example.com/a', status: '' });
  assert.deepEqual([trick(r, r.id).link, trick(r, r.id).status], ['https://example.com/a', '']);
  r = await act('trick/add', { en: 'New one', type: '1D', link: 'https://example.com/b' });
  assert.deepEqual([trick(r, r.id).link, trick(r, r.id).status], ['https://example.com/a', 'practicing']);
  assert.equal((await act('trick/add', { en: '', type: '1D', link: 'https://example.com/a' })).code, 400);
  r = await act('trick/add', { en: '', type: '2D', link: 'https://youtu.be/UeUol1_HHkg?si=x' });
  assert.deepEqual([r.id, trick(r, 'D4').status, r.state.tricks.length], ['D4', 'practicing', 43]);
});

const inOrder = (r, status) => r.state.tricks.filter((t) => t.status === status).sort((a, b) => a.place - b.place).map((t) => t.id);
test('tricks can be dropped anywhere in Working on and Up next, and undone', async () => {
  let r;
  for (const id of ['A1', 'A2', 'A3']) r = await act('trick/update', { id, status: 'practicing' });
  for (const id of ['B1', 'B2']) r = await act('trick/update', { id, status: 'next' });
  assert.deepEqual([inOrder(r, 'practicing'), inOrder(r, 'next')], [['A3', 'A2', 'A1'], ['B1', 'B2']]);
  const move = async (id, status, before) => { r = await act('trick/move', { id, status, before }); return [inOrder(r, 'practicing').join(' '), inOrder(r, 'next').join(' ')]; };
  assert.deepEqual(await move('A1', 'practicing', 'A3'), ['A1 A3 A2', 'B1 B2']);
  assert.deepEqual(await move('A1', 'practicing', null), ['A3 A2 A1', 'B1 B2']);
  const was = trick(r, 'A2');
  assert.deepEqual(await move('A2', 'next', 'B2'), ['A3 A1', 'B1 A2 B2']);
  r = await act('trick/update', { id: 'A2', status: was.status, was });
  assert.deepEqual([inOrder(r, 'practicing').join(' '), inOrder(r, 'next').join(' ')], ['A3 A2 A1', 'B1 B2']);
  assert.deepEqual(await move('B2', 'practicing', 'A2'), ['A3 B2 A2 A1', 'B1']);
  assert.deepEqual(await move('B1', 'practicing', null), ['A3 B2 A2 A1 B1', '']);
  assert.deepEqual(await move('A3', 'next'), ['B2 A2 A1 B1', 'A3']);
  for (const b of [{ id: 'A1', status: 'learned' }, { id: 'A1', status: 'next', before: 'A2' }, { id: 'nope', status: 'next' }, { id: 'A1', status: 'next', before: 'A1' }]) assert.equal((await act('trick/move', b)).code, 400);
  // Dropped between the same two over and over: the order still holds when the numbers in between run out.
  for (let n = 0; n < 60; n++) assert.deepEqual(await move(n % 2 ? 'A2' : 'A1', 'practicing', 'B1'), [n % 2 ? 'B2 A1 A2 B1' : 'B2 A2 A1 B1', 'A3']);
});

test('a trick planned for later keeps its place in line, also after undo', async () => {
  let r = await act('trick/add', { en: 'Later one', type: '3D', status: 'next' });
  const { id } = r, line = () => inOrder(r, 'next');
  await new Promise((ok) => setTimeout(ok, 5));
  r = await act('trick/update', { id: 'D4', status: 'next' });
  assert.deepEqual([line(), trick(r, id).listed], [[id, 'D4'], 1]);
  const was = trick(r, id);
  r = await act('trick/update', { id, status: 'practicing' }); assert.deepEqual(line(), ['D4']);
  r = await act('trick/update', { id, status: 'next', was }); assert.deepEqual(line(), [id, 'D4']);
  r = await act('trick/add', { trick: id, status: 'next' }); assert.deepEqual(line(), [id, 'D4'], 'adding it again changes nothing');
  assert.equal((await act('trick/update', { id, status: 'someday' })).code, 400);
  assert.equal((await act('trick/add', { en: 'Bad', type: '1D', status: 'someday' })).code, 400);
  r = await act('trick/update', { id: 'D4', status: '' });
  assert.equal(r.state.tricks.some((t) => t.en === 'Bad'), false, 'nothing half added');
});

test('undo gives a learned trick its old day back', async () => {
  let r = await act('trick/update', { id: 'D4', status: 'learned', was: { learned_on: '2025-03-01', moved_at: '2025-03-01T10:00:00.000Z' } });
  const was = trick(r, 'D4');
  r = await act('trick/update', { id: 'D4', status: 'practicing' }); assert.equal(trick(r, 'D4').learned_on, null);
  r = await act('trick/update', { id: 'D4', status: 'learned', was });
  assert.deepEqual([trick(r, 'D4').learned_on, trick(r, 'D4').moved_at], ['2025-03-01', '2025-03-01T10:00:00.000Z']);
  assert.equal((await act('trick/update', { id: 'A1', status: 'learned', was: { learned_on: 'yesterday' } })).code, 400);
});

test('merging keeps videos, notes and the further status', async () => {
  fill('p1');
  const { id } = await act('video/save', { photos: ['p1'], kind: 'me', en: 'FTS', type: '2D' });
  await act('trick/update', { id, note: 'mine', status: 'learned' }); await act('trick/update', { id: 'D4', note: 'tilt' });
  const r = await act('trick/merge', { id, into: 'D4' }), t = trick(r, 'D4');
  assert.deepEqual([t.status, t.learned_on, t.note, clip(r, 'p1').trick, r.state.tricks.length], ['learned', TODAY, 'tilt\nmine', 'D4', 42]);
  assert.equal((await act('trick/merge', { id: 'D4', into: 'D4' })).code, 400);
});

test('a trick with videos cannot be deleted', async () => {
  fill('p1');
  await act('video/save', { photos: ['p1'], kind: 'how', trick: 'A1' });
  assert.equal((await act('trick/delete', { id: 'A1' })).code, 400);
  assert.equal((await act('trick/delete', { id: 'A2' })).state.tricks.length, 41);
});

test('a Chinese note that arrives in two pieces is kept exactly', async () => {
  const note = '扯鈴雙鈴', body = Buffer.from(JSON.stringify({ id: 'D4', note })), cut = body.indexOf('雙') + 1; // In the middle of a character.
  await new Promise((ok, no) => {
    const r = http.request({ host: '127.0.0.1', port, path: '/api/trick/update', method: 'POST', agent: false, headers: { ...cookie(), 'X-Diabord': '1', 'Content-Length': body.length } }, (s) => { s.resume(); s.on('end', ok); });
    r.on('error', no); r.write(body.subarray(0, cut)); setTimeout(() => r.end(body.subarray(cut)), 50);
  });
  assert.equal(trick({ state: await get('/api/state') }, 'D4').note, note);
});

test('bad input changes nothing', async () => {
  fill('p1');
  for (const [a, b] of [['nope', {}], ['constructor', {}], ['video/save', {}], ['video/save', { photos: ['zzz'], kind: 'how', trick: 'D4' }], ['video/save', { photos: [], kind: 'how', trick: 'D4' }], ['video/save', { photos: ['p1'], kind: 'x', trick: 'D4' }], ['video/save', { photos: ['p1'], kind: 'how', en: 'x', type: '9D' }], ['trick/update', { id: 'D4', status: 'landed' }], ['trick/update', { id: 'zzz' }], ['trick/add', { en: ' ' }], ['trick/update', { id: 'D4', en: 5 }]]) {
    assert.equal((await act(a, b)).code, 400, a + JSON.stringify(b));
  }
  assert.equal((await raw('/api/video/save', { method: 'POST', headers: { ...cookie(), 'X-Diabord': '1' }, body: '{bad' })).code, 400);
  for (const body of ['null', '[]', '5', '"x"']) assert.equal((await raw('/api/trick/add', { method: 'POST', headers: { ...cookie(), 'X-Diabord': '1' }, body })).code, 400, body);
  const s = await get('/api/state');
  assert.deepEqual([s.tricks.length, s.videos[0].trick], [42, null]);
});

test('what happens without Photos access', async () => {
  photos.access = 'denied';
  const r = await act('look');
  assert.deepEqual([r.photos, r.added, r.state.videos.length], ['denied', 0, 0]);
  assert.equal((await get('/video?id=p1')).code, 409);
  photos.close();
  assert.equal((await act('look')).photos, 'unavailable');
});

test('only teaching videos of tricks being worked on go in the album, once', async () => {
  fill('p1', 'p2');
  await act('video/save', { photos: ['p1'], kind: 'how', trick: 'A1' });
  await act('video/save', { photos: ['p2'], kind: 'me', trick: 'A2' });
  await app.syncAlbum(); assert.deepEqual(photos.album, []);
  await act('trick/update', { id: 'A1', status: 'practicing' });
  await app.syncAlbum(); assert.deepEqual(photos.album, [], 'a new user’s Photos is left alone until they turn the album on');
  await act('settings/save', { album: true }); await act('trick/update', { id: 'A1', status: '' });
  await act('trick/update', { id: 'A1', status: 'practicing' }); await act('trick/update', { id: 'A2', status: 'practicing' });
  await app.syncAlbum(); assert.deepEqual(photos.album, ['p1']);
  photos.log.length = 0; await app.syncAlbum(); assert.ok(!photos.log.includes('POST /album/add'));
});

test('everything is still there after a restart, with a backup', () => {
  const d = path.join(dir, 'two'); let s = openStore(d);
  s.addVideo(V('p1'), true); s.act('video/save', { photos: ['p1'], kind: 'how', trick: 'A1' }); s.act('trick/delete', { id: 'A2' }); s.backup(); s.close();
  s = openStore(d);
  assert.deepEqual([s.state().videos[0].trick, s.state().tricks.length], ['A1', 41]);
  s.close();
  assert.equal(fs.readdirSync(path.join(d, 'backups')).length, 1);
});

test('a version 1 database moves over with a copy kept, dropping only untouched library tricks', () => {
  const d = path.join(dir, 'old'); fs.mkdirSync(d);
  const o = new DatabaseSync(path.join(d, 'diabord.db'));
  o.exec(`CREATE TABLE trick (id TEXT PRIMARY KEY, en TEXT NOT NULL DEFAULT '', zh TEXT NOT NULL DEFAULT '', type TEXT NOT NULL, series TEXT NOT NULL DEFAULT '', importance TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT '', landed_on TEXT, note TEXT NOT NULL DEFAULT '', link TEXT NOT NULL DEFAULT '', own INTEGER NOT NULL DEFAULT 1, moved_at TEXT NOT NULL DEFAULT '');
    CREATE TABLE clip (photo TEXT PRIMARY KEY, trick TEXT NOT NULL REFERENCES trick(id), kind TEXT NOT NULL CHECK (kind IN ('how','me')), day TEXT NOT NULL, at TEXT NOT NULL, seconds REAL NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL, by_whom TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', in_album INTEGER NOT NULL DEFAULT 0);
    CREATE INDEX clip_trick ON clip(trick); CREATE TABLE skipped (photo TEXT PRIMARY KEY); CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    INSERT INTO meta VALUES ('library','1');
    INSERT INTO trick (id, en, type, own, status, landed_on) VALUES ('1D1-1','Untouched','1D',0,'',NULL), ('1D1-2','Landed one','1D',0,'solid','2026-12-01'), ('D4','My FTS','2D',0,'practicing',NULL), ('u-1','Mine','3D',1,'',NULL), ('1D1-3','Filmed','1D',0,'',NULL);
    INSERT INTO clip (photo, trick, kind, day, at, seconds, width, height, by_whom) VALUES ('p1','1D1-3','how','2026-12-09','2026-12-09T10:00:00Z',5,10,20,'Mei');`);
  o.close();
  let s = openStore(d); s.close(); s = openStore(d);
  const { tricks, videos } = s.state(), t = (id) => tricks.find((x) => x.id === id);
  assert.equal(t('1D1-1'), undefined);
  assert.deepEqual([t('1D1-2').status, t('1D1-2').learned_on, t('D4').en, t('D4').status, t('u-1').en], ['learned', '2026-12-01', 'My FTS', 'practicing', 'Mine']);
  assert.match(t('D4').link, /UeUol1_HHkg/);
  assert.deepEqual([videos.length, videos[0].trick, videos[0].by], [1, '1D1-3', 'Mei']);
  assert.equal(tricks.length, 45);
  assert.ok(fs.existsSync(path.join(d, 'backups/before-version-2.db')));
  s.close();
});

test('the type picked while naming a video is kept, and undo puts it back', async () => {
  fill('p1', 'p2');
  let r = await act('video/save', { photos: ['p1'], kind: 'how', type: 'Vertax' }); // No name.
  assert.equal(trick(r, r.id).type, 'Vertax');
  r = await act('video/save', { photos: ['p2'], kind: 'how', trick: 'A1', type: '3D' });
  assert.equal(trick(r, 'A1').type, '3D');
  assert.equal(trick(await act('undo'), 'A1').type, '2D');
  r = await act('video/save', { photos: ['p2'], kind: 'how', trick: 'A1' }); // No type sent: left alone.
  assert.equal(trick(r, 'A1').type, '2D');
  assert.equal((await act('video/save', { photos: ['p1'], kind: 'how', trick: 'A2', type: '9D' })).code, 400);
  assert.equal((await get('/api/state')).tricks.find((t) => t.id === 'A2').type, '2D');
});

test('settings start plain, are kept, and refuse anything unknown', async () => {
  const s = (r) => r.state.settings;
  assert.deepEqual((await get('/api/state')).settings, { theme: 'auto', longest: 120, album: false, cloud: false, earlier: null, whole: true });
  assert.deepEqual(s(await act('settings/save', { theme: 'dark', longest: 360 })), { theme: 'dark', longest: 360, album: false, cloud: false, earlier: null, whole: true });
  for (const b of [{ theme: 'pink' }, { longest: 5 }, { longest: '120' }, { album: 1 }, { cloud: 'on' }]) assert.equal((await act('settings/save', b)).code, 400);
  assert.match((await raw('/', { headers: cookie() })).body, /<html lang="en" data-theme="dark">/, 'the page opens in the right theme');
  assert.equal((await raw('/api/data/show', { method: 'POST', headers: cookie(), body: '{}' })).code, 403);
  const later = openStore(dir); assert.equal(later.settings().theme, 'dark'); later.close();
});

test('data from before there were settings keeps its album and its longer limit for earlier videos', async () => {
  const { findNew } = await import('../server/finder.js');
  const d = path.join(dir, 'before'); openStore(d).close();
  const o = new DatabaseSync(path.join(d, 'diabord.db')); o.exec("DELETE FROM meta WHERE key = 'settings'"); o.close();
  const s = openStore(d);
  assert.deepEqual(s.settings(), { theme: 'auto', longest: 120, album: true, cloud: false, earlier: { before: '2026-12-18', longest: 360 }, whole: false });
  const list = [['short', '2026-12-18', 120], ['long', '2026-12-18', 121], ['lesson', '2026-12-17', 360], ['longer', '2026-12-17', 361]].map(([id, day, seconds]) => ({ ...V(id, day), seconds }));
  assert.equal(await findNew({ store: s, photos: connectPhotos(photos.link), videos: list, rate: async (f) => f.map(() => 0.9) }), 2);
  assert.deepEqual(s.state().videos.map((v) => v.photo).sort(), ['lesson', 'short']);
  s.close();
});

test('only videos up to the length in Settings are looked at, accidental taps are skipped, and being taught a trick does not start it', async () => {
  const { findNew } = await import('../server/finder.js');
  const list = [['short', '2026-12-18', 120], ['long', '2026-12-18', 121], ['lesson', '2026-12-17', 360], ['longer', '2026-12-17', 361], ['tap', '2026-12-17', 1]]
    .map(([id, day, seconds]) => ({ ...V(id, day), seconds }));
  const link = connectPhotos(photos.link), find = () => findNew({ store: app.store, photos: link, videos: list, rate: async (f) => f.map(() => 0.9) });
  assert.equal(await find(), 1);
  await act('settings/save', { longest: 360 });
  assert.equal(await find(), 2, 'raising the limit finds the longer ones too');
  assert.deepEqual(app.store.state().videos.map((v) => v.photo).sort(), ['lesson', 'long', 'short']);
  const r = await act('video/save', { photos: ['short'], kind: 'how', trick: 'A1' });
  assert.equal(trick(r, 'A1').status, '');
});

test('a slow video is waited for, one skipped before its turn is never fetched, and a failed one says so', async () => {
  const sample = path.join(dir, 'sample.mp4'), going = {}, slow = {};
  fs.writeFileSync(sample, 'not really a video');
  for (const id of ['a', 'b', 'c']) slow[id] = new Promise((r) => { going[id] = r; });
  await app.close(); photos.close();
  photos = Object.assign(await fakePhotos({ sample }), { slow });
  app = createServer({ dir, port: 0, photos: connectPhotos(photos.link), albumDelay: 1e6, hold: 40 });
  port = await app.listen();
  const ready = (id) => get('/api/ready?id=' + id), asked = () => photos.log.filter((x) => x === 'GET /video').length;
  assert.deepEqual((await Promise.all(['a', 'b', 'c'].map(ready))).map((r) => r.ready), [false, false, false]);
  assert.equal((await ready('skipped')).ready, false);
  assert.equal((await ready('a')).ready, false);
  assert.equal(asked(), 3); // Asking again does not start a second download.
  going.a();
  assert.equal((await ready('a')).ready, true);
  assert.equal((await ready('wanted')).ready, true);
  going.b(); going.c();
  photos.access = 'denied';
  assert.deepEqual(await ready('a'), { code: 409, error: 'no Photos access', photos: 'denied' });
  photos.access = 'authorized'; photos.broken = ['x'];
  assert.deepEqual(await ready('x'), { code: 502, ready: false, error: 'not in iCloud' });
  photos.swaps = true; // Photos notices only now that its library was swapped.
  assert.deepEqual(await ready('x'), { code: 409, error: 'no Photos access', photos: 'unavailable' });
});

test('a video is shown where it is kept, and if that fails you hear why', async () => {
  const locate = (photo) => act('video/locate', { photo }), before = app.store.state();
  assert.deepEqual([await locate('p1/L0/001 &?'), photos.located], [{ code: 200 }, ['p1/L0/001 &?']]);
  photos.notShown = 'macOS doesn’t let Diabord open Photos.';
  assert.deepEqual(await locate('p1'), { code: 502, error: photos.notShown });
  photos.access = 'denied';
  assert.deepEqual(await locate('p1'), { code: 409, error: 'no Photos access', photos: 'denied' });
  assert.equal(photos.located.length, 2, 'Photos is not asked without access');
  assert.deepEqual(app.store.state(), before, 'nothing about the video changes');
});

test('naming a video of yourself does not add to Tricks until someone teaches it, or you add or work on it', async () => {
  fill('p1', 'p2');
  const listed = (r, id) => !!trick(r, id).listed;
  let r = await act('video/save', { photos: ['p1'], kind: 'me', en: 'Park practice', type: '1D' }); const { id } = r;
  assert.equal(listed(r, id), false);
  assert.equal(r.message, 'Saved as Park practice.');
  assert.equal(clip(r, 'p1').trick, id); // The video keeps its name.
  r = await act('video/save', { photos: ['p2'], kind: 'how', trick: id }); assert.equal(listed(r, id), true);
  r = await act('video/save', { photos: ['p2'], kind: 'me', trick: id }); assert.equal(listed(r, id), false); // Marked wrong the first time.
  r = await act('trick/update', { id, status: 'practicing' }); assert.equal(listed(r, id), true);
  r = await act('trick/update', { id, status: '' }); assert.equal(listed(r, id), false);
  r = await act('trick/add', { trick: id, status: '' }); assert.equal(listed(r, id), true);
  assert.equal(listed(r, 'A1'), true);
});

test('started the way the app does it: one line in, one line out, and it quits when the app is gone', async () => {
  const start = (env, hello) => {
    const p = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.resolve(import.meta.dirname, '../server/index.js')], { env: { ...process.env, DIABORD_ALBUM: 'off', ...env }, stdio: ['pipe', 'pipe', 'ignore'] });
    p.stdin.write(JSON.stringify(hello) + '\n');
    return { p, gone: once(p, 'exit'), answer: once(p.stdout, 'data').then(([d]) => JSON.parse(d)) };
  };
  const key = 'k'.repeat(64), data = path.join(dir, 'own'), hello = { key, photos: photos.link, finder: '/nowhere' };
  const a = start({ DIABORD_DATA: data, DIABORD_PORT: String(port) }, hello), at = (await a.answer).port; // The port it wants is taken.
  assert.ok(at > 0 && at !== port);
  const open = await fetch(`http://127.0.0.1:${at}/open?key=${key}`, { redirect: 'manual' });
  assert.equal(open.status, 303);
  const r = await (await fetch(`http://127.0.0.1:${at}/api/library`, { headers: { Cookie: open.headers.get('set-cookie').split(';')[0] } })).json();
  assert.equal(r.photos, 'authorized'); assert.ok(r.videos.length);
  a.p.stdin.end();
  assert.equal((await a.gone)[0], 0);
  assert.deepEqual(fs.readdirSync(data).sort(), ['backups', 'diabord.db']);
  fs.writeFileSync(path.join(dir, 'a file'), '');
  const b = start({ DIABORD_DATA: path.join(dir, 'a file') }, hello);
  assert.match((await b.answer).error, /EEXIST/);
  assert.equal((await b.gone)[0], 1);
});
