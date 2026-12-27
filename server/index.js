// Diabord's local server. Reachable only from this computer, and only with the key that the Diabord app makes each time it opens.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { execFile } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { DATA, PC, openStore, bringData, BadRequest, today } from './db.js';
import { connectPhotos } from './photos.js';
import { DRIVE, connectCloud } from './cloud.js';
import { findNew, score } from './finder.js';
import { linked, youtube } from '../public/rules.js';

const PUBLIC = path.resolve(import.meta.dirname, '../public');
const FILES = { '/': 'index.html', '/app.js': 'app.js', '/rules.js': 'rules.js', '/style.css': 'style.css' };
const MIME = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8' };
const RECENT_DAYS = 90;
const DAY = /^\d{4}-\d\d-\d\d$/;

function same(given, key) {
  const a = Buffer.from(given ?? ''), b = Buffer.from(key);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** `count` days counting back from `from`, newest first. */
function daysBack(from, count) {
  const [y, m, d] = from.split('-').map(Number);
  return Array.from({ length: count }, (_, n) => new Date(Date.UTC(y, m - 1, d - n)).toISOString().slice(0, 10));
}

/** The title of a YouTube video, so a pasted link can name its trick. Only ever asks YouTube, and only about that video. */
async function youtubeTitle(link) {
  const id = youtube(link);
  if (!id) return '';
  try {
    const r = await fetch(`https://www.youtube.com/oembed?format=json&url=https://www.youtube.com/watch?v=${id}`, { signal: AbortSignal.timeout(5000) });
    return r.ok ? String((await r.json()).title).slice(0, 200) : '';
  } catch { return ''; }
}

export function createServer({ dir, port, photos, key = randomBytes(32).toString('hex'), album = !PC, albumDelay = 15000, rate, hold = 20e3, pace = 1000, backupEvery = 5 * 60e3,
  drive = null /* The folder of iCloud Drive, where there is one. Not used on Windows. */, patience = 2000,
  oldest = '2000-01-01' /* Where scrolling back through Photos stops. */ }) {
  const store = openStore(dir);
  const cloud = PC || !drive ? null : connectCloud(dir, drive, () => store.settings().cloud);
  const backup = () => { try { store.backup(); } catch (e) { console.error('Backup:', e.message); } return cloud?.copy(); };
  const state = () => ({ ...store.state(), cloud: cloud?.state() ?? null });
  backup();
  const backups = setInterval(backup, backupEvery).unref();
  const stop = new AbortController(), wait = (ms) => new Promise((r) => setTimeout(r, ms).unref());
  let timer = null, syncing = null, sharing = null, looking = null, last = null, sought = '';

  // Waits a moment, so an undone or mistaken click never reaches the Photos album.
  function albumSoon() {
    if (!album) return;
    clearTimeout(timer);
    timer = setTimeout(() => { syncing = syncAlbum().catch((e) => console.error('Album:', e.message)); }, albumDelay);
    timer.unref();
  }
  async function syncAlbum() {
    if (!store.settings().album || !store.forAlbum().length || !photos.can(await photos.status())) return;
    for (const id of store.forAlbum()) {
      try { await photos.addToAlbum(id); store.inAlbum(id); } catch (e) { console.error('Album:', e.message); }
    }
  }

  /** Finds new diabolo videos. Two requests at once share one search. Answers when it is done, or after a moment with how far it is.
      more: only asks how the last search is going, and never starts another. */
  async function look(more) {
    const status = await photos.status();
    if (!photos.can(status)) return { photos: status, added: 0, ...(PC && status !== 'unavailable' && { places: await photos.folders() }) };
    const mine = more && last ? last : (looking ??= search());
    await Promise.race([mine.over, wait(pace)]);
    return { photos: status, added: mine.added, total: mine.total, ...(PC && { places: await photos.folders() }), ...(looking === mine && { looking: { done: mine.done, of: mine.of } }) };
  }
  function search() {
    const so = { done: 0, of: 0, added: 0, total: 0 };
    so.over = (async () => {
      const all = await photos.all(stop.signal), since = daysBack(today(), RECENT_DAYS).at(-1);
      so.total = all.length;
      await meetAgain(all);
      await findNew({ store, photos, videos: store.settings().whole ? all : all.filter((v) => v.day >= since), rate, so, signal: stop.signal });
      sharing ??= share(all).catch((e) => { if (!stop.signal.aborted) console.error('Shared IDs:', e.message); }).finally(() => { sharing = null; });
    })().finally(() => { looking = null; });
    so.over.catch(() => {}); // Whoever is waiting for it hears about it too.
    return (last = so);
  }

  /** After moving to another Mac, finds each video there again: by Apple's shared ID, else by when it was filmed, its length and its size. */
  async function meetAgain(all) {
    const here = new Set(all.map((v) => v.id)), known = store.known(), lost = known.filter((v) => !here.has(v.id));
    const now = `${lost.length} ${all.length}`; // Asking is slow, so only when something changed.
    if (!lost.length || now === sought) return;
    const taken = new Set(known.map((v) => v.id)), found = await photos.here(lost.map((v) => v.shared).filter(Boolean), stop.signal), pairs = [];
    const free = Map.groupBy(all.filter((v) => !taken.has(v.id)), (v) => `${v.width} ${v.height}`);
    const take = (v, id) => { if (!here.has(id) || taken.has(id)) return false; taken.add(id); return pairs.push([v.id, id]); };
    for (const v of lost.filter((v) => !take(v, found[v.shared]))) {
      take(v, free.get(`${v.width} ${v.height}`)?.find((x) => !taken.has(x.id) && Math.abs(Date.parse(x.at) - Date.parse(v.at)) < 1500 && Math.abs(x.seconds - v.seconds) < 0.2)?.id);
    }
    if (pairs.length) store.renamed(pairs);
    sought = `${lost.length - pairs.length} ${all.length}`;
  }
  /** Writes down Apple's shared ID of each video, once per start for those that have none yet. */
  const asked = new Set();
  async function share(all) {
    const here = new Set(all.map((v) => v.id)), ids = store.known().filter((v) => !v.shared && here.has(v.id) && !asked.has(v.id)).map((v) => v.id);
    if (!ids.length) return;
    const found = await photos.shared(ids, stop.signal);
    for (const id of ids) asked.add(id);
    store.share(found);
  }

  /** Has Photos bring a whole video onto this Mac, answering within `hold` ms; the page keeps asking until it is ready.
      Photos never drops a started download, so only a few run at once, and a video skipped before its turn is never started. */
  const getting = new Map();
  async function ready(id) {
    if (!getting.has(id) && getting.size < 3) {
      getting.set(id, (async () => {
        const r = await photos.media('/video?id=' + encodeURIComponent(id), { Range: 'bytes=0-1' });
        r.setEncoding('utf8');
        let b = ''; for await (const c of r) b += c;
        return r.statusCode < 300 ? { ready: true } : { ready: false, error: JSON.parse(b).error };
      })().catch((e) => ({ ready: false, error: e.message })).finally(() => getting.delete(id)));
    }
    const mine = getting.get(id), later = new Promise((r) => setTimeout(r, hold, { ready: false }).unref());
    return Promise.race([later, mine ?? Promise.race(getting.values()).then(() => ({ ready: false }))]);
  }

  /** What to answer when Diabord can't get at the videos right now, or null when it can. */
  async function closed() {
    const status = await photos.status();
    return photos.can(status) ? null : { error: 'no Photos access', photos: status };
  }

  const server = http.createServer(async (q, s) => {
    const head = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin',
      'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY',
      'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://i.ytimg.com; frame-src https://www.youtube-nocookie.com; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'" };
    const send = (code, type, body, extra) => { s.writeHead(code, { ...head, 'Content-Type': type, ...extra }); s.end(body); };
    const json = (o, code = 200) => send(code, 'application/json', JSON.stringify(o));
    try {
      const host = `127.0.0.1:${server.address().port}`;
      if (q.headers.host !== host) return json({ error: 'not allowed' }, 403);
      const u = new URL(q.url, `http://${host}`), p = u.pathname;
      if (p === '/open' && same(u.searchParams.get('key'), key)) {
        return send(303, 'text/plain', '', { Location: '/', 'Set-Cookie': `diabord=${key}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000` });
      }
      const cookie = /(?:^|;\s*)diabord=([^;]+)/.exec(q.headers.cookie ?? '')?.[1];
      if (!same(cookie, key)) return send(403, 'text/plain', 'Open Diabord from the Diabord app.');

      if (q.method === 'POST' && p.startsWith('/api/')) {
        if (q.headers['x-diabord'] !== '1') return json({ error: 'not allowed' }, 403); // Other sites cannot send this header.
        q.setEncoding('utf8'); // Without this, a Chinese character that arrives in two pieces is damaged.
        let b = '';
        for await (const c of q) { b += c; if (b.length > 1e5) return json({ error: 'too long' }, 413); }
        b = JSON.parse(b || '{}');
        if (b === null || typeof b !== 'object' || Array.isArray(b)) return json({ error: 'that is not a form' }, 400);
        if (p === '/api/allow') { await photos.ask(); return json({}); }
        if (p === '/api/look') { const r = await look(b.more === true); const d = fs.statfsSync(dir); return json({ ...r, free: (d.bavail * d.bsize) / 1e9, state: state() }); }
        if (p === '/api/video/add') {
          if (!DAY.test(b.day ?? '')) return json({ error: 'pick a day' }, 400);
          const v = (await photos.day(b.day)).find((x) => x.id === b.photo);
          if (!v) return json({ error: `that video isn’t in ${PC ? 'your folders' : 'Photos'}` }, 400);
          store.addVideo(v, true); store.act('video/show', { photos: [v.id] });
          return json({ state: state() });
        }
        if (p === '/api/cloud') { await backup(); return json({ state: state() }); } // Answers once the copy is made.
        if (p === '/api/data/show') { if (PC) execFile('explorer.exe', [`/select,"${store.file}"`], { windowsVerbatimArguments: true }, () => {}); else execFile('/usr/bin/open', ['-R', store.file]); return json({}); }
        if (PC && p === '/api/folders/add') { await photos.addFolder(); return json({ places: await photos.folders() }); }
        if (PC && p === '/api/folders/remove') { await photos.removeFolder(String(b.folder)); return json({ places: await photos.folders() }); }
        if (p === '/api/video/locate') { const no = await closed() ?? await photos.locate(String(b.photo)); return json(no, no.photos ? 409 : no.error ? 502 : 200); }
        if (PC && p === '/api/video/open') { await photos.open(String(b.photo)); return json({}); }
        if (p === '/api/photos/settings') { execFile('/usr/bin/open', ['x-apple.systempreferences:com.apple.preference.security?Privacy_Photos']); return json({}); }
        if (p === '/api/trick/add' && b.link && !b.en && !b.trick && !linked(store.state().tricks, b.link)) b.en = await youtubeTitle(b.link);
        const r = store.act(p.slice(5), b);
        albumSoon();
        return json({ ...r, state: state() });
      }
      if (q.method !== 'GET') return json({ error: 'not allowed' }, 405);
      if (Object.hasOwn(FILES, p)) {
        const f = FILES[p];
        let body = fs.readFileSync(path.join(PUBLIC, f));
        if (p === '/') body = String(body).replace('data-theme="auto"', `data-theme="${store.settings().theme}"${PC ? ' data-on="windows"' : ''}`); // Right from the first moment, without a flash.
        return send(200, MIME[f.split('.')[1]], body);
      }
      if (p === '/api/state') return json({ ...state(), photos: await photos.status(), ...(PC && { places: await photos.folders().catch(() => null) }) });
      // Every video in Photos, newest first, a piece at a time: from day `from` back to the day before `next`.
      if (p === '/api/library') {
        let from = u.searchParams.get('from') || today();
        if (!DAY.test(from)) return json({ error: 'pick a day' }, 400);
        const status = await photos.status(), videos = [];
        if (!photos.can(status)) return json({ photos: status, videos, next: from });
        for (let n = 0; n < 5 && videos.length < 60 && from >= oldest; n++) {
          const days = daysBack(from, 31);
          videos.push(...Object.values(await photos.days(days)).flat());
          from = daysBack(from, 32)[31];
        }
        return json({ photos: status, videos: videos.sort((a, b) => (a.at < b.at ? 1 : -1)), next: from >= oldest ? from : null });
      }
      if (p === '/api/ready') {
        const no = await closed(), r = no ?? await ready(u.searchParams.get('id') ?? '');
        const why = no ?? (r.error ? await closed() : null); // Photos sometimes only notices while it tries.
        return why ? json(why, 409) : json(r, r.error ? 502 : 200);
      }
      if (p === '/thumb' || p === '/video') {
        const id = u.searchParams.get('id') ?? '';
        const no = await closed(); if (no) return json(no, 409);
        const r = await photos.media(`${p}?id=${encodeURIComponent(id)}${p === '/thumb' ? '&size=480' : ''}`, q.headers.range ? { Range: q.headers.range } : {});
        const pass = {};
        for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges']) if (r.headers[h]) pass[h] = r.headers[h];
        s.writeHead(r.statusCode, { ...head, ...(p === '/thumb' && r.statusCode === 200 ? { 'Cache-Control': 'private, max-age=86400' } : {}), ...pass });
        s.on('close', () => r.destroy());
        r.on('error', () => s.destroy());
        return void r.pipe(s);
      }
      json({ error: 'not found' }, 404);
    } catch (e) {
      const mine = e instanceof BadRequest || e instanceof SyntaxError;
      if (!mine) console.error(e);
      if (s.headersSent) s.destroy(); else json({ error: e instanceof BadRequest ? e.message : 'something went wrong' }, mine ? 400 : 502);
    }
  });

  return {
    store, key, server, syncAlbum, look,
    /** Starts, and gives the port: the one asked for, or any free one when another program has it. */
    listen: () => new Promise((ok, no) => {
      server.on('error', (e) => (e.code === 'EADDRINUSE' ? server.listen(0, '127.0.0.1') : no(e)));
      server.listen(port, '127.0.0.1').once('listening', () => { albumSoon(); ok(server.address().port); });
    }),
    /** Answers whether everything has really stopped. A copy to iCloud Drive that macOS is holding up is left behind. */
    async close() {
      clearTimeout(timer);
      stop.abort(); // A long search ends here and goes on the next time.
      server.closeAllConnections();
      await new Promise((r) => server.close(r));
      await syncing;
      await looking?.over.catch(() => {});
      await sharing;
      clearInterval(backups);
      const stopped = await Promise.race([Promise.resolve(backup()).then(() => true), new Promise((r) => setTimeout(r, patience, false).unref())]);
      store.close();
      return stopped;
    },
  };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  // The Diabord app starts this. It writes one line: the page's key, the way to your videos and, on a Mac, where the finder is. That way no other program can read them.
  // The answer is one line too: the port, or what went wrong. When the app is gone its end of the pipe closes, and this quits.
  const env = process.env, lines = createInterface({ input: process.stdin }), answer = (o, then) => process.stdout.write(JSON.stringify(o) + '\n', then);
  try {
    const { key, photos, finder } = JSON.parse((await once(lines, 'line'))[0]);
    if (!env.DIABORD_DATA && !PC) bringData(path.resolve(import.meta.dirname, '../data'), DATA);
    const link = connectPhotos(photos);
    const app = createServer({ dir: DATA, port: Number(env.DIABORD_PORT ?? 47830), key, album: !PC && env.DIABORD_ALBUM !== 'off', drive: DRIVE, photos: link, rate: finder ? (files) => score(finder, files) : link.rate });
    let closing = false;
    const quit = async () => { if (closing) return; closing = true; if (await app.close()) process.exit(0); process.kill(process.pid, 'SIGKILL'); }; // Node would wait forever for a held up copy. Everything is saved by now.
    process.on('SIGTERM', quit).on('SIGINT', quit);
    lines.on('close', quit);
    answer({ port: await app.listen() });
  } catch (e) {
    console.error(e);
    answer({ error: e.message }, () => process.exit(1));
  }
}
