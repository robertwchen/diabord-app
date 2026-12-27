// Spots diabolo videos among new ones from Photos, using their preview pictures and the finder tool (finder/main.swift).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { judge, together, wanted } from '../public/rules.js';

const MODEL = path.resolve(import.meta.dirname, '../finder/model.json');

/** Scores for picture files, in order: 0 to 1, or null when a picture could not be read. tool: the built finder. */
export function score(tool, files, signal) {
  return new Promise((ok, no) => {
    const p = spawn(tool, [MODEL], { stdio: ['pipe', 'pipe', 'ignore'], signal });
    let out = '';
    p.on('error', no);
    p.stdin.on('error', () => {});
    p.stdout.on('data', (d) => { out += d; });
    p.on('close', (code) => {
      const r = out.trim().split('\n').map((x) => (x === '-' ? null : Number(x)));
      code === 0 && r.length === files.length ? ok(r) : no(new Error('the finder stopped early'));
    });
    p.stdin.end(files.join('\n') + '\n');
  });
}

/** Looks at videos not seen before, in the order given, and saves the diabolo ones. Returns how many it added.
    so is kept up to date while it works: how many are done, of how many, and how many were added. signal stops it; the part it was at is done again next time. */
export async function findNew({ store, photos, videos, rate, so = {}, signal }) {
  const settings = store.settings(), fresh = videos.filter((v) => wanted(settings, v) && store.isNew(v.id));
  Object.assign(so, { done: 0, of: fresh.length, added: 0 });
  while (fresh.length) {
    const part = fresh.splice(0, together(fresh)), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'diabord-'));
    try {
      const got = [], todo = part.map((v, n) => [v, path.join(dir, `${n}.jpg`)]);
      await Promise.all(Array.from({ length: 6 }, async () => {
        for (let e; (e = todo.shift());) {
          const r = await photos.media(`/thumb?size=640&id=${encodeURIComponent(e[0].id)}`, {}, signal);
          const b = []; for await (const c of r) b.push(c);
          if (r.statusCode === 200) { fs.writeFileSync(e[1], Buffer.concat(b)); got.push(e); } // Others are tried again next time.
        }
      }));
      const scores = got.length ? await rate(got.map((e) => e[1]), signal) : [];
      signal?.throwIfAborted();
      const videos = got.map(([v]) => v), says = judge(videos, scores, store.sureTimes().map((at) => ({ at })));
      const results = videos.map((video, n) => ({ video, found: !!says[n], sure: says[n] === 'sure' }));
      store.checked(results);
      so.done += part.length; so.added += results.filter((r) => r.found).length;
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }
  return so.added;
}
