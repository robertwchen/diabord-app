// Talks to the part of Diabord that can see your videos: on a Mac the one with the Photos permission (app/photos.swift), on Windows the one that reads your folders (windows/videos.js).
import http from 'node:http';

/** Takes where that part listens and its password, as { port, token }. */
export function connectPhotos({ port, token }) {
  function request(url, { method = 'GET', headers = {}, timeout = 15000, signal, body } = {}) {
    return new Promise((ok, fail) => {
      const r = http.request({ host: '127.0.0.1', port, path: url, method, signal, agent: false, headers: { ...headers, 'X-Diabord-Token': token } }, ok);
      r.setTimeout(timeout, () => r.destroy(new Error('Photos took too long')));
      r.on('error', fail);
      r.end(body && JSON.stringify(body));
    });
  }

  async function json(url, o) {
    const r = await request(url, o);
    r.setEncoding('utf8');
    let b = '';
    for await (const c of r) b += c;
    return { code: r.statusCode, body: JSON.parse(b) };
  }

  /** "authorized", "limited", "denied", "restricted", "undetermined" or "unavailable". */
  async function status() {
    try { const r = await json('/status', { timeout: 3000 }); return r.code === 200 ? r.body.photos : 'unavailable'; } catch { return 'unavailable'; }
  }

  const tidy = (v, day) => ({ id: v.id, day: v.day ?? day, at: v.created, seconds: v.seconds, width: v.width, height: v.height });
  async function get(url, o) {
    const r = await json(url, o);
    if (r.code !== 200) throw new Error(r.body.error);
    return r.body;
  }
  /** Looks up IDs a hundred at a time, as { given: found }. */
  async function lookUp(url, ids, signal) {
    const out = {};
    for (let n = 0; n < ids.length; n += 100) Object.assign(out, (await get(`${url}?ids=${ids.slice(n, n + 100).map(encodeURIComponent).join(',')}`, { timeout: 60e3, signal })).ids);
    return out;
  }

  const can = (s) => s === 'authorized' || s === 'limited';

  const day = async (d) => (await get('/videos?day=' + encodeURIComponent(d))).videos.map((v) => tidy(v, d));

  return {
    status, day, can,
    ask: () => json('/ask', { method: 'POST' }), // Has macOS ask you. What you chose is in status().
    all: async (signal) => (await get('/all', { timeout: 10 * 60e3, signal })).videos.map((v) => tidy(v)), // Newest first.
    shared: (ids, signal) => lookUp('/shared', ids, signal), // This Mac's IDs to the ones all your devices know…
    here: (ids, signal) => lookUp('/here', ids, signal),     // …and back.
    async days(list) {
      const out = {}, todo = [...list];
      await Promise.all(Array.from({ length: 4 }, async () => { for (let d; (d = todo.shift());) out[d] = await day(d); }));
      return out;
    },
    media: (url, headers, signal) => request(url, { headers, signal, timeout: 15 * 60e3 }), // A long iCloud video can take minutes.
    addToAlbum: (id) => get('/album/add?id=' + encodeURIComponent(id), { method: 'POST' }),
    /** Shows the video where it is kept, in Photos or in File Explorer. { error } says why not. The first time a Mac asks you, so it waits long. */
    locate: async (id) => (await json('/locate?id=' + encodeURIComponent(id), { method: 'POST', timeout: 10 * 60e3 })).body,
    // Only on Windows:
    rate: async (files, signal) => (await get('/rate', { method: 'POST', body: { files }, timeout: 10 * 60e3, signal })).scores,
    folders: () => get('/folders'), // { folders, away: videos that are only in the cloud, unseen: ones this PC can't show }
    addFolder: () => get('/folders/add', { method: 'POST', body: {}, timeout: 60 * 60e3 }), // Waits until you picked one.
    removeFolder: (folder) => get('/folders/remove', { method: 'POST', body: { folder }, timeout: 10 * 60e3 }),
    open: (id) => get('/open?id=' + encodeURIComponent(id), { method: 'POST' }), // In the PC's own player.
  };
}
