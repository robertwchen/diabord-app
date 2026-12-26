// Diabord with made-up videos, to look around without Photos: npm run demo. Runs anywhere Node does. Nothing is kept.
import './on-mac.js'; // Its made-up videos are in a made-up Photos.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../server/index.js';
import { connectPhotos } from '../server/photos.js';
import { fakePhotos, video } from './fake-photos.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'diabord-demo-'));
const day = (n) => new Date(Date.now() - n * 864e5).toLocaleDateString('sv'), days = {};
for (const [n, count] of [[2, 6], [5, 4], [9, 7], [16, 3], [24, 5], [38, 6], [52, 4]]) days[day(n)] = Array.from({ length: count }, (_, k) => video(`demo-${n}-${k}`, day(n), `${10 + k}:${10 + n % 50}`, 4 + ((n + k * 3) % 9)));
const photos = await fakePhotos({ days });
const app = createServer({ dir: path.join(dir, 'data'), port: Number(process.env.DIABORD_PORT ?? 47899), album: false, oldest: day(60), rate: async (files) => files.map(() => 0),
  photos: connectPhotos(photos.link) });
const port = await app.listen(), { store } = app;
for (const [d, list] of Object.entries(days)) for (const { created, ...v } of list) store.addVideo({ ...v, day: d, at: created }, true);
const name = (n, ks, kind, trick, by, note = '') => store.act('video/save', { photos: ks.map((k) => `demo-${n}-${k}`), kind, by, note, type: '2D', ...(store.state().tricks.some((t) => t.id === trick) ? { trick } : { en: trick }) });
name(2, [0, 1], 'how', 'D4', 'Mei', 'Tilt first, then feed.'); name(2, [2, 3], 'me', 'D4'); name(5, [0], 'how', 'C9', 'Jun'); name(5, [1, 2], 'me', 'C9'); name(9, [0, 1], 'how', 'C6', 'Mei');
name(9, [2, 3, 4], 'how', 'E3', 'Noa'); name(16, [0, 1], 'how', 'Elevator with a twist', 'Jun'); name(24, [0, 1, 2], 'how', 'A2', 'Mei'); name(38, [0, 1, 2, 3], 'me', 'Park practice'); name(52, [0, 1], 'how', 'D1', 'Mei'); name(16, [2], 'how', 'CC', 'Jun'); name(24, [3], 'how', 'E5', 'Noa'); name(24, [4], 'how', 'A5', 'Mei');
for (const id of ['A2', 'A3', 'A4', 'D1', 'D2']) store.act('trick/update', { id, status: 'learned' });
for (const id of ['E5', 'C6', 'C9', 'D4']) store.act('trick/update', { id, status: 'practicing' });
for (const id of ['CC', 'A5']) store.act('trick/update', { id, status: 'next' });
console.log(`Diabord with made-up videos. Open this in your browser:\n\n  http://127.0.0.1:${port}/open?key=${app.key}\n\nPress Control-C to stop.`);
process.on('SIGINT', async () => { await app.close(); photos.close(); fs.rmSync(dir, { recursive: true, force: true }); process.exit(0); });
