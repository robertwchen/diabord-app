// Spots diabolo videos among new ones from Photos, using their preview pictures and the finder tool (finder/main.swift).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

const MODEL = path.resolve(import.meta.dirname, '../finder/model.json');
const SURE = 0.5, MAYBE = 0.1;       // See finder/model.json for how often this is right.
const SHORTEST = 1.5;                // Seconds. Anything shorter is an accidental tap.
const SAME_SESSION = 30 * 60e3;      // Clips filmed close to a known one are offered as well.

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

const near = (a, b) => Math.abs(Date.parse(a.at) - Date.parse(b.at)) < SAME_SESSION;

/** Looks at videos not seen before, in the order given, and saves the diabolo ones. Returns how many it added.
    so is kept up to date while it works: how many are done, of how many, and how many were added. signal stops it; the part it was at is done again next time. */
export async function findNew({ store, photos, videos, rate, so = {}, signal }) {
  const { longest, earlier } = store.settings(), limit = (v) => (earlier && v.day < earlier.before ? Math.max(longest, earlier.longest) : longest); // Longer ones can be added by hand.
  const fresh = videos.filter((v) => v.seconds >= SHORTEST && v.seconds <= limit(v) && store.isNew(v.id));
  Object.assign(so, { done: 0, of: fresh.length, added: 0 });
  while (fresh.length) {
    let size = Math.min(30, fresh.length);
    while (size < Math.min(90, fresh.length) && near(fresh[size], fresh[size - 1])) size++; // One session is judged together.
    const part = fresh.splice(0, size), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'diabord-'));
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
      const known = store.sureTimes().concat(got.filter((_, i) => scores[i] >= SURE).map(([v]) => v.at));
      const results = got.map(([v], i) => {
        const sure = scores[i] >= SURE;
        return { video: v, sure, found: sure || scores[i] >= MAYBE || known.some((at) => near(v, { at })) };
      });
      store.checked(results);
      so.done += part.length; so.added += results.filter((r) => r.found).length;
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  }
  return so.added;
}
