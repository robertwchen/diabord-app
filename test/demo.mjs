// Diabord with made-up videos, to look around without Photos: npm run demo. Runs anywhere Node does. Nothing is kept.
import './on-mac.js'; // Its made-up videos are in a made-up Photos.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../server/index.js';
import { connectPhotos } from '../server/photos.js';
import { fakePhotos, video } from './fake-photos.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'diabord-demo-'));
const day = (n) => new Date(Date.now() - n * 864e5).toLocaleDateString('sv');
// Days ago, seconds, trick, type, who taught it ('me' is practice, '' has no name yet), and what the picture shows.
const list = [
  [2, 14, 'C6', '2D', 'Mei', 'shuffle', 'park'], [2, 9, 'Elevator', '1D', 'Mei', 'elevator', 'park'], [5, 21, 'C9', '2D', 'Jun', 'sun', 'gym'], [9, 12, '3D shuffle', '3D', 'Noa', 'three', 'hall'], [16, 8, 'Vertax suicide', 'Vertax', 'Jun', 'vertax', 'evening'], [24, 17, 'High toss', '1D', 'Mei', 'toss', 'court'],
  [33, 11, 'Zhuan-zhuan', '1D', 'Noa', 'free', 'evening'], [38, 26, 'D3', '2D', 'Jun', 'sun', 'court'], [38, 7, 'Magic knot', '1D', 'Jun', 'low', 'gym'], [45, 15, 'A2', '2D', 'Mei', 'shuffle', 'hall'], [52, 10, 'Vertax orbit', 'Vertax', 'Noa', 'vertax', 'park'], [52, 19, 'Slowcide', '1D', 'Mei', 'free', 'gym'],
  [2, 6, 'D4', '2D', 'me', 'sun', 'evening'], [5, 9, 'D4', '2D', 'me', 'sun', 'gym'], [9, 13, 'F3', '2D', 'me', 'free', 'park'], [2, 11, '', '', '', 'low', 'court'], [5, 7, '', '', '', 'three', 'park'], [16, 12, '', '', '', 'toss', 'evening'],
].map(([n, seconds, trick, type, by, move, place], i) => ({ ...video(`demo-${i}`, day(n), `${18 - (i % 6)}:${10 + i}`, seconds), name: trick, type, by, look: { trick: move, place, by: by === 'me' || !by ? 'Noa' : by } }));
const photos = await fakePhotos({ days: Object.fromEntries(Object.entries(Object.groupBy(list, (v) => v.day)).map(([d, vs]) => [d, vs.map(({ name, type, by, look, ...v }) => v)])), looks: Object.fromEntries(list.map((v) => [v.id, v.look])) });
const app = createServer({ dir: path.join(dir, 'data'), port: Number(process.env.DIABORD_PORT ?? 47899), album: false, oldest: day(60), rate: async (files) => files.map(() => 0),
  photos: connectPhotos(photos.link) });
const port = await app.listen(), { store } = app;
for (const { id, day: d, created, seconds, width, height, name, type, by } of list) {
  store.addVideo({ id, day: d, at: created, seconds, width, height }, true);
  if (name) store.act('video/save', { photos: [id], kind: by === 'me' ? 'me' : 'how', by: by === 'me' ? '' : by, type, ...(store.state().tricks.some((t) => t.id === name) ? { trick: name } : { en: name }) });
}
// Real tutorials by Diabolo Classroom: a trick without a video of its own shows the picture of its tutorial.
const tutorial = (en, zh, video) => { store.act('trick/add', { en, type: '1D', link: `https://www.youtube.com/watch?v=${video}` }); const { id } = store.state().tricks.find((t) => t.en === en); store.act('trick/update', { id, zh }); return id; };
const infinite = tutorial('Infinite suicide', '旋風', 'IzuVNDIHkjs'), genocide = tutorial('Genocide', '勾鈴放棍', 'JFslOPgwuoo');
for (const id of ['A2', 'A3', 'A4', 'D1', 'D2']) store.act('trick/update', { id, status: 'learned' });
for (const [status, ids] of [['practicing', [infinite, 'D4', 'C6', 'F3']], ['next', [genocide, 'E5']]]) for (const id of ids) store.act('trick/move', { id, status });
store.act('trick/update', { id: infinite, note: 'Keep the diabolo above the waist' });
console.log(`Diabord with made-up videos. Open this in your browser:\n\n  http://127.0.0.1:${port}/open?key=${app.key}\n\nPress Control-C to stop.`);
process.on('SIGINT', async () => { await app.close(); photos.close(); fs.rmSync(dir, { recursive: true, force: true }); process.exit(0); });
