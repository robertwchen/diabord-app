// Stands in for Apple Photos in tests, with made-up videos. Run directly to try the Mac app without Photos: it prints what DIABORD_PHOTOS has to be.
import http from 'node:http';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

/** A made-up practice video: someone with two sticks, a string and a diabolo. */
const player = (n) => {
  const x = 41 + (n % 9), up = n % 26, left = 58 - (n % 7), right = 55 + (n % 6);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 90 120" preserveAspectRatio="xMidYMid slice"><path fill="hsl(${[150, 215, 35, 95, 240][n % 5]} 10% ${46 + (n % 8)}%)" d="M0 0h90v120H0z"/><path fill="#000" fill-opacity=".2" d="M0 92h90v28H0z"/>
    <g fill="none" stroke="#1f2226" stroke-linecap="round" stroke-linejoin="round"><path stroke-width="6.4" d="M${x} 47v23"/><path stroke-width="4.4" d="M${x} 70l-5 32M${x} 70l6 32"/><path stroke-width="3.2" d="M${x} 48L${x - 11} 61M${x} 48L${x + 11} 60"/></g><circle cx="${x}" cy="37.5" r="5.4" fill="#1f2226"/>
    <path d="M${x - 11} 61L${x - 20} ${left - 7}M${x + 11} 60L${x + 20} ${right - 7}" stroke="#efe9df" stroke-width="1.5" stroke-linecap="round"/><path d="M${x - 20} ${left - 7}L${x} ${88 - up}L${x + 20} ${right - 7}" fill="none" stroke="#fff" stroke-width=".7"/>
    <path transform="translate(${x} ${87 - up}) rotate(${(n % 24) - 12})" fill="#c7b3ee" d="M-6-4.4Q-1.6-3.6-1-.9v1.8Q-1.6 3.6-6 4.4zM6-4.4Q1.6-3.6 1-.9v1.8Q1.6 3.6 6 4.4z"/></svg>`;
};

export async function fakePhotos({ days = {}, access = 'authorized', sample } = {}) {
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
    const hue = [...(id ?? '')].reduce((n, c) => n + c.charCodeAt(0) * 37, 0) % 360;
    if (u.pathname === '/thumb' && state.noThumb?.includes(id)) return json({ error: 'no thumbnail' }, 502);
    if (u.pathname === '/thumb') { s.writeHead(200, { 'Content-Type': 'image/svg+xml' }); return s.end(player(hue)); }
    if (u.pathname === '/video' && state.slow?.[id]) await state.slow[id]; // Pretends the video is still coming from iCloud.
    if (u.pathname === '/video' && state.broken?.includes(id)) return json({ error: 'not in iCloud' }, 502);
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

export const video = (id, day, time, seconds = 12, width = 1080, height = 1920) => ({ id, day, created: `${day}T${time}:00Z`, seconds, width, height });

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [sample] = process.argv.slice(2), d = (n) => { const x = new Date(Date.now() - n * 864e5); return x.toLocaleDateString('sv'); };
  const days = {};
  for (const v of [video('a/L0/001', d(1), '18:10', 6), video('b/L0/001', d(1), '18:31', 6), video('c/L0/001', d(1), '18:33', 6, 1920, 1080), video('d/L0/001', d(3), '19:05', 6), video('e/L0/001', d(3), '19:09', 817), video('f/L0/001', d(9), '18:00', 6), video('old/L0/001', d(90), '18:00', 6)]) (days[v.day] ??= []).push(v);
  console.log(JSON.stringify((await fakePhotos({ days, sample })).link));
}
