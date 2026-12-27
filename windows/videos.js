// Diabord's videos on Windows: the mp4 and mov files in the folders you chose. Answers the same questions as app/photos.swift does on a Mac.
// It only ever reads your videos, and only this PC can ask, with a password.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { once } from 'node:events';
import { readMovie } from './movie.js';

const MOVIE = /\.(mp4|mov|m4v)$/i, PHOTO = /\.(heic|heif|jpe?g)$/i;
const NEVER = /^([.$].*|node_modules|AppData|System Volume Information|Windows|Program Files.*)$/i;
const PIECE = 64 * 1024;
const LIVE = 4; // Seconds. A short mov next to a photo of the same name is that Live Photo's movement.

const pad = (n) => String(n).padStart(2, '0');
const dayOf = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
/** When it was filmed, from a name like VID_20251024_183000.mp4 or VID-20251024-WA0001.mp4. */
export function dateInName(name) {
  const m = /(?<!\d)(20\d\d)[-_.]?(0[1-9]|1[0-2])[-_.]?(0[1-9]|[12]\d|3[01])(?:[-_. T]{1,4}([01]\d|2[0-3])[-_.]?([0-5]\d)[-_.]?([0-5]\d))?(?!\d{5})/.exec(name);
  if (!m) return null;
  const [, y, mo, d, h = 12, mi = 0, s = 0] = m.map((x) => (x === undefined ? x : Number.isNaN(Number(x)) ? x : Number(x)));
  const t = new Date(y, mo - 1, d, h, mi, s).getTime();
  return t <= Date.now() + 864e5 ? t : null;
}

/** The best answer to when a video was filmed. A date in the name beats the one inside the file, which changes when a clip is edited or sent on,
    unless both say about the same: then the one inside also knows the time zone. */
export function when({ at, filmed }, name, file) {
  const named = dateInName(name);
  if (filmed) return at;
  if (named !== null && (at === null || Math.abs(at - named) > 26 * 36e5)) return named;
  return at ?? Math.min(file.mtimeMs, file.birthtimeMs || file.mtimeMs);
}

/** Sends a file, or the piece of it that was asked for. A video player jumps around in a file this way. */
export async function sendFile(q, s, file, type, extra) {
  const f = await fs.promises.open(file), { size } = await f.stat(), m = /^bytes=(\d*)-(\d*)$/.exec(q.headers.range ?? '');
  const from = m ? (m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]))) : 0, to = m?.[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  if (from > to) { await f.close(); s.writeHead(416, { 'Content-Range': `bytes */${size}` }); return s.end(); }
  s.writeHead(m ? 206 : 200, { ...extra, 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': to - from + 1, ...(m && { 'Content-Range': `bytes ${from}-${to}/${size}` }) });
  const r = f.createReadStream({ start: from, end: to });
  s.on('close', () => r.destroy());
  r.on('error', () => s.destroy()).pipe(s);
}

/** dir: where the list of folders and what was read is kept. usual: folders to begin with. picture(path, side) and rate(files): see eyes.js.
    choose: has you pick a folder. show: opens a video in the PC's own player. locate: shows its file in File Explorer.
    away(stat): whether a file is only in the cloud, so that opening it would download it. */
export async function openVideos({ dir, usual, picture, rate, choose = () => null, show = () => {}, locate = () => {}, away = process.platform === 'win32' ? (s) => s.size > 4096 && s.blocks === 0 : () => false }) { // Windows keeps very small files in its own list, so those take no room either.
  fs.mkdirSync(path.join(dir, 'pictures'), { recursive: true });
  const LIST = path.join(dir, 'folders.json'), READ = path.join(dir, 'read.json'), token = randomBytes(32).toString('hex');
  const load = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
  const store = (f, o) => { fs.writeFileSync(f + '.new', JSON.stringify(o)); fs.renameSync(f + '.new', f); };
  let folders = load(LIST), known = new Map(Object.entries(load(READ) ?? {})), index = new Map(), listed = [], scanning = null, cloud = 0;
  const cannot = new Set(); // Videos this PC has no picture of, until Diabord is opened again.

  /** Every video file in the folders, and the names of photos, so Live Photos can be told apart. */
  async function files() {
    const out = new Map(), photos = new Set(), seen = new Set();
    async function go(folder, depth) {
      let real, list;
      try { real = await fs.promises.realpath(folder); if (seen.has(real)) return; seen.add(real); list = await fs.promises.readdir(folder, { withFileTypes: true }); } catch { return; } // Gone, or not ours to read.
      for (const e of list) {
        const p = path.join(folder, e.name);
        let isFolder = e.isDirectory();
        if (e.isSymbolicLink()) { try { isFolder = (await fs.promises.stat(p)).isDirectory(); } catch { continue; } } // Cloud folders can look like links.
        if (isFolder) { if (depth < 12 && !NEVER.test(e.name)) await go(p, depth + 1); }
        else if (MOVIE.test(e.name)) out.set(p, null);
        else if (PHOTO.test(e.name)) photos.add(p.replace(PHOTO, '').toLowerCase());
      }
    }
    for (const f of folders ?? []) await go(f, 0);
    return { list: [...out.keys()], photos };
  }

  async function read(p) {
    const s = await fs.promises.stat(p), was = known.get(p), gone = away(s);
    if (was && was.size === s.size && (gone || was.changed === s.mtimeMs)) return was;
    if (gone) return 'away';
    const f = await fs.promises.open(p);
    try {
      const m = await readMovie(f, s.size);
      if (!m) return null;
      const h = createHash('sha256').update(String(s.size)), b = Buffer.alloc(PIECE);
      for (const at of [0, Math.max(0, s.size - PIECE)]) h.update(b.subarray(0, (await f.read(b, 0, PIECE, at)).bytesRead));
      return { id: 'f-' + h.digest('hex').slice(0, 32), size: s.size, changed: s.mtimeMs, at: when(m, path.basename(p), s), seconds: m.seconds, width: m.width, height: m.height };
    } finally { await f.close(); }
  }

  const describe = (v) => ({ id: v.id, day: dayOf(v.at), created: new Date(v.at).toISOString().replace(/\.\d+Z$/, 'Z'), seconds: v.seconds, width: v.width, height: v.height });
  /** Goes through the folders again. Files that were read before and didn't change are not opened. */
  function scan() {
    return (scanning ??= (async () => {
      const { list, photos } = await files(), now = new Map(), next = new Map();
      let far = 0, at = 0, news = false;
      await Promise.all(Array.from({ length: 8 }, async () => {
        for (let p; (p = list[at++]);) {
          let v; try { v = await read(p); } catch { continue; } // Still being copied, for example. The next look finds it.
          if (v === 'away') { far++; continue; }
          if (!v) continue;
          news ||= known.get(p) !== v;
          next.set(p, v);
        }
      }));
      for (const p of list) { // In a fixed order, so of two copies always the same one is used.
        const v = next.get(p);
        if (v && !now.has(v.id) && !(/\.mov$/i.test(p) && v.seconds < LIVE && photos.has(p.replace(MOVIE, '').toLowerCase()))) now.set(v.id, { ...v, path: p });
      }
      if (news || next.size !== known.size) store(READ, Object.fromEntries(next));
      known = next; index = now; listed = [...now.values()].sort((a, b) => b.at - a.at).map(describe); cloud = far;
    })().finally(() => { scanning = null; }));
  }

  /** How many videos are there but out of reach: only in the cloud, or in a format this PC can't show. */
  const missing = () => ({ away: cloud, unseen: [...cannot].filter((id) => index.has(id)).length });

  // Small pictures are kept, so a list doesn't play every video again. The oldest go when there are too many.
  const keep = (id) => path.join(dir, 'pictures', id + '.jpg');
  async function thumb(id, side) {
    const v = index.get(id), kept = side <= 640 && keep(id);
    if (kept && fs.existsSync(kept)) return fs.promises.readFile(kept);
    if (!v || cannot.has(id) || away(await fs.promises.stat(v.path))) return null;
    const b = await picture(v.path, kept ? 480 : side).catch(() => null);
    if (!b) { cannot.add(id); return null; }
    if (kept) { fs.writeFileSync(kept, b); tidy(); }
    return b;
  }
  let made = 0;
  function tidy() {
    if (made++ % 200) return;
    const all = fs.readdirSync(path.join(dir, 'pictures')).map((f) => path.join(dir, 'pictures', f));
    if (all.length > 5000) for (const [f] of all.map((f) => [f, fs.statSync(f).mtimeMs]).sort((a, b) => a[1] - b[1]).slice(0, 1000)) fs.rmSync(f, { force: true });
  }

  async function play(q, s, v) {
    try { await sendFile(q, s, v.path, 'video/mp4'); } catch { fail(s, 502, 'That video can’t be opened'); }
  }

  const json = (s, o, code = 200) => { s.writeHead(code, { 'Content-Type': 'application/json' }); s.end(JSON.stringify(o)); };
  const fail = (s, code, error) => json(s, { error }, code);
  const right = (t) => { const a = Buffer.from(t ?? ''), b = Buffer.from(token); return a.length === b.length && timingSafeEqual(a, b); };
  const server = http.createServer(async (q, s) => {
    try {
      const u = new URL(q.url, 'http://x'), id = u.searchParams.get('id') ?? '', p = u.pathname;
      if (!right(q.headers['x-diabord-token'] ?? u.searchParams.get('token'))) return fail(s, 403, 'not allowed');
      if (q.method === 'POST') {
        q.setEncoding('utf8'); let b = ''; for await (const c of q) b += c;
        b = JSON.parse(b || '{}');
        if (p === '/rate') return json(s, { scores: await rate(b.files) });
        if (p === '/open') { const v = index.get(id); if (v) show(v.path); return json(s, {}); }
        if (p === '/locate') { const v = index.get(id); if (!v || !fs.existsSync(v.path)) return fail(s, 404, 'That video isn’t in your folders any more'); locate(v.path); return json(s, {}); }
        if (p === '/ask') { folders ??= usual; } // The first time: the usual ones.
        else if (p === '/folders/add') { const f = await choose(); if (!f) return json(s, {}); if (!folders?.includes(f)) folders = [...(folders ?? usual), f]; }
        else if (p === '/folders/remove') folders = (folders ?? []).filter((f) => f !== b.folder);
        else return fail(s, 404, 'not found');
        store(LIST, folders); // Looked through when the page asks for the videos next.
        return json(s, { photos: 'authorized', folders });
      }
      if (p === '/status') return json(s, { photos: folders ? 'authorized' : 'undetermined' });
      if (p === '/folders') return json(s, { folders: folders ?? usual, ...missing() });
      if (!folders) return fail(s, 409, 'no folders yet');
      if (p === '/all') { await scanning; await scan(); // One that was already going may have missed a new folder.
        return json(s, { videos: listed }); }
      if (!listed.length) await scan();
      if (p === '/videos') { const day = u.searchParams.get('day'); return json(s, { day, videos: listed.filter((v) => v.day === day) }); }
      if (p === '/shared' || p === '/here') return json(s, { ids: {} }); // The IDs are the same on every PC already.
      if (p === '/thumb') { const b = await thumb(id, Math.min(1024, Number(u.searchParams.get('size')) || 480)); if (!b) return fail(s, 502, 'no picture'); s.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': b.length }); return s.end(b); }
      if (p === '/video') { const v = index.get(id); return v ? await play(q, s, v) : fail(s, 404, 'That video isn’t in your folders any more'); }
      fail(s, 404, 'not found');
    } catch (e) { console.error('Videos:', e); if (s.headersSent) s.destroy(); else fail(s, 500, 'something went wrong'); }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { link: { port: server.address().port, token }, folders: () => folders ?? usual, close: () => { server.closeAllConnections(); server.close(); } };
}
