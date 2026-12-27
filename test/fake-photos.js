// Stands in for Apple Photos in tests, with made-up videos. Run directly to try the Mac app without Photos: it prints what DIABORD_PHOTOS has to be.
import http from 'node:http';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { scene } from './scenes.js';

export async function fakePhotos({ days = {}, access = 'authorized', sample, looks = {} } = {}) {
  const token = 'test-token', album = [], log = [];
  const state = { access, album, log, days };
  const server = http.createServer(async (q, s) => {
    const u = new URL(q.url, 'http://x'), id = u.searchParams.get('id');
    const json = (o, code = 200) => { s.writeHead(code, { 'Content-Type': 'application/json' }); s.end(JSON.stringify(o)); };
    log.push(`${q.method} ${u.pathname}`);
    if (q.headers['x-diabord-token'] !== token) return json({ error: 'not allowed' }, 403);
    if (u.pathname === '/ask' && q.method === 'POST' && state.access === 'undetermined') setTimeout(() => { state.access = state.answer ?? 'authorized'; }, state.thinks ?? 0);
    if (['/status', '/ask'].includes(u.pathname)) return json({ photos: state.access });
    if (u.pathname === '/folders') return json({ folders: ['C:\\Users\\Ann\\Pictures', 'C:\\Users\\Ann\\Videos'], away: 0, unseen: 0 }); // Only the Windows version asks.
    if (!['authorized', 'limited'].includes(state.access)) return json({ error: 'no access' }, 409);
    if (u.pathname === '/open' && q.method === 'POST') return json({});
    const ids = (u.searchParams.get('ids') ?? '').split(','), known = Object.entries(state.shared ?? {}); // shared: { this Mac's ID: the one for all devices }.
    if (u.pathname === '/all') return json({ videos: Object.values(state.days).flat().sort((a, b) => (a.created < b.created ? 1 : -1)) });
    if (u.pathname === '/shared') return json({ ids: Object.fromEntries(known.filter(([id]) => ids.includes(id))) });
    if (u.pathname === '/here') return json({ ids: Object.fromEntries(known.filter(([, s]) => ids.includes(s)).map(([id, s]) => [s, id])) });
    if (u.pathname === '/videos') { const day = u.searchParams.get('day'); return json({ day, videos: state.days[day] ?? [] }); }
    if (u.pathname === '/album/add' && q.method === 'POST') { if (!album.includes(id)) album.push(id); return json({ videos: album }); }
    if (u.pathname === '/locate' && q.method === 'POST') { (state.located ??= []).push(id); return state.notShown ? json({ error: state.notShown }, 502) : json({}); }
    const hue = [...(id ?? '')].reduce((n, c) => n + c.charCodeAt(0) * 37, 0) % 360;
    if (u.pathname === '/thumb' && state.noThumb?.includes(id)) return json({ error: 'no thumbnail' }, 502);
    if (u.pathname === '/thumb') { s.writeHead(200, { 'Content-Type': 'image/svg+xml' }); return s.end(scene(hue, looks[id])); }
    if (u.pathname === '/video' && state.slow?.[id]) await state.slow[id]; // Pretends the video is still coming from iCloud.
    if (u.pathname === '/video' && state.broken?.includes(id)) { if (state.swaps) state.access = 'unavailable'; return json({ error: 'not in iCloud' }, 502); }
    if (u.pathname === '/video' && sample) {
      const b = fs.readFileSync(sample), m = /bytes=(\d+)-(\d*)/.exec(q.headers.range ?? '');
      const lo = m ? Number(m[1]) : 0, hi = m?.[2] ? Math.min(Number(m[2]), b.length - 1) : b.length - 1;
      s.writeHead(m ? 206 : 200, { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Content-Length': hi - lo + 1, ...(m && { 'Content-Range': `bytes ${lo}-${hi}/${b.length}` }) });
      return s.end(b.subarray(lo, hi + 1));
    }
    json({ error: 'not found' }, 404);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return Object.assign(state, { link: { port: server.address().port, token }, close: () => { server.closeAllConnections(); server.close(); } });
}

/** The date `n` days ago. Counts calendar days: steps of 24 hours land on one day twice when the clocks change. */
export const day = (n) => { const t = new Date(); return new Date(t.getFullYear(), t.getMonth(), t.getDate() - n, 12).toLocaleDateString('sv'); };
export const video = (id, day, time, seconds = 12, width = 1080, height = 1920) => ({ id, day, created: `${day}T${time}:00Z`, seconds, width, height });

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [sample] = process.argv.slice(2), d = day;
  const days = {};
  for (const v of [video('a/L0/001', d(1), '18:10', 6), video('b/L0/001', d(1), '18:31', 6), video('c/L0/001', d(1), '18:33', 6, 1920, 1080), video('d/L0/001', d(3), '19:05', 6), video('e/L0/001', d(3), '19:09', 817), video('f/L0/001', d(9), '18:00', 6), video('old/L0/001', d(90), '18:00', 6)]) (days[v.day] ??= []).push(v);
  console.log(JSON.stringify((await fakePhotos({ days, sample })).link));
}
