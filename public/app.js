// Diabord's screens: Working on, Videos, Tricks, Learned, Settings.
const $ = (id) => document.getElementById(id);
const E = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt() + ';');

const STATUS = { '': 'Not started', next: 'Up next', practicing: 'Working on', learned: 'Learned' };
const KIND = { how: 'Taught to me', me: 'Me' };
const TYPES = ['1D', '2D', '3D', 'Vertax'];
const PC = document.documentElement.dataset.on === 'windows', HERE = PC ? 'this PC' : 'this Mac'; // On Windows videos come from folders, not from Photos.
const LONG = PC ? Infinity : 180; // Longer videos wait for a click, because all of it has to come from iCloud first.
const GETTING = PC ? 'Getting it…' : 'Getting it from iCloud…', OTHER = PC ? 'Ctrl ↩' : '⌘↩';
const svg = (p, c, fill) => `<svg class="i" viewBox="0 0 20 20" aria-hidden="true" ${c ? `style="color:${c}"` : ''} fill="${fill ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="${fill ? 0 : 1.8}" stroke-linejoin="round" stroke-linecap="round">${p}</svg>`;
const STAR = '<path d="M10 1.8l2.5 5.3 5.8.7-4.3 4 1.2 5.7L10 14.6l-5.2 2.9L6 11.8l-4.3-4 5.8-.7z"/>';
const ICON = {
  practice: svg(STAR, '#f5b800', true),
  videos: svg('<rect x="2" y="4" width="16" height="12" rx="2.5"/><path d="M8.5 7.5l4 2.5-4 2.5z" fill="currentColor"/>', '#e0475b'),
  tricks: svg('<path d="M2.2 3.4v13.2M17.8 3.4v13.2M2.2 4c4.6 0 4.4 4.4 6.6 5h2.4c2.2-.6 2-5 6.6-5M2.2 16c4.6 0 4.4-4.4 6.6-5h2.4c2.2.6 2 5 6.6 5"/>', '#4f7fbf'),
  learned: svg('<circle cx="10" cy="10" r="7.6"/><path d="M6.7 10.3l2.3 2.3 4.4-5"/>', '#2f9e5b'),
  settings: svg('<path d="M2.5 6.2h7.3M14.6 6.2h2.9M2.5 13.8h2.9M10.2 13.8h7.3"/><circle cx="12.2" cy="6.2" r="2.4"/><circle cx="7.8" cy="13.8" r="2.4"/>', '#8a8f98'),
};

let db = { today: '', tricks: [], videos: [] }; // What the server has saved.
let free = 0;        // Gigabytes free on this computer.
let access = null;   // Photos permission; null while looking.
let far = null;      // How far the search through Photos is, as { done, of }. null when it is not looking.
let total = null;    // How many videos there are in Photos; null until it has looked.
let places = null;   // Windows: { folders, away, unseen }: where it looks, and how many videos it can't get at.
const S = { view: 'practice', from: 'practice', trick: null, q: '', type: '', nt: '', nx: '', toast: null,
  vq: '', vf: 'all', cur: null, list: [], draft: {}, sel: null, bulk: {}, last: null, by: '',
  home: 'videos', library: null, shown: {}, into: null, merging: false, sure: false, newType: localStorage.newType || '2D' };

/* ---------- Server ---------- */

function problem(text) { $('alert').textContent = text; $('alert').hidden = !text; }

async function ask(url, body) {
  const r = await fetch(url, body && { method: 'POST', headers: { 'X-Diabord': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(body), keepalive: true });
  const o = await r.json().catch(() => ({ error: 'Diabord’s server gave an unexpected answer' }));
  if (!r.ok) throw new Error(o.error);
  return o;
}
function update(state) {
  db = state;
  wear();
  for (const [id, f] of typed) Object.assign(T(id) ?? {}, f);
}

/** Light, dark, or the same as the computer. The app is told too, so its title bar matches. */
function wear() {
  const theme = options().theme, root = document.documentElement;
  if (root.dataset.theme !== theme) root.dataset.theme = theme;
  window.webkit?.messageHandlers?.theme?.postMessage(theme);
  window.desk?.theme(theme);
}

const typed = new Map(); // Text edits on a trick page, saved shortly after typing stops.
let typedTimer;
async function flush() {
  clearTimeout(typedTimer);
  const jobs = [...typed]; typed.clear();
  for (const [id, fields] of jobs) {
    if (await act('trick/update', { id, ...fields }) || !T(id)) continue;
    typed.set(id, { ...fields, ...typed.get(id) }); // Not saved: keep it and try again.
    clearTimeout(typedTimer); typedTimer = setTimeout(flush, 5000);
  }
}

/** Saves something. Returns the answer, or null after showing what went wrong. */
async function act(name, body = {}) {
  try {
    const r = await ask('/api/' + name, body);
    update(r.state);
    problem('');
    return r;
  } catch (e) {
    problem(e instanceof TypeError ? 'Not saved: Diabord’s server isn’t running. Quit Diabord and open it again.' : 'Not saved: ' + e.message + '.');
    return null;
  }
}

let down = false; // Whether a mouse button is held.
addEventListener('pointerdown', () => { down = true; }, true);
for (const e of ['pointerup', 'pointercancel']) addEventListener(e, () => { down = false; }, true);
/** Waits until the button is let go, two seconds at most. Drawing the page again in the middle of a click would swallow it. */
async function released() { for (let n = 0; down && n < 40; n++) await new Promise((r) => setTimeout(r, 50)); }

let looking = null, looked = 0, again;
/** Asks the server to find new diabolo videos in Photos, and shows them as they come in. */
function look(force) {
  if (!force && Date.now() - looked < 60e3) return;
  return (looking ??= (async () => {
    let r, added = 0;
    do {
      const was = { access, added, far, total };
      try { r = await ask('/api/look', { more: !!r }); access = r.photos; places = r.places ?? places; added = r.added; far = r.looking ?? null; if (!far) total = r.total ?? total; free = r.free; update(r.state); } catch { access = 'unavailable'; r = far = null; }
      if (added && !far) S.toast = { text: added === 1 ? 'Found 1 new video.' : `Found ${added} new videos.` };
      await released();
      // Videos shows every step, the other lists only what came of it.
      const news = S.view === 'videos' ? added !== was.added || !far !== !was.far || total !== was.total : added && !far;
      if ((news || access !== was.access) && S.view !== 'video' && S.view !== 'trick') draw(); else { drawNav(); drawToast(); if ($('far')) $('far').textContent = farText(); }
    } while (far);
    looked = allowed() ? Date.now() : 0;
    if (access === 'undetermined') { if (db.videos.length && !S.asked) DO.allow(); clearTimeout(again); again = setTimeout(look, 1000); } // macOS forgets its answer when the app changes. Someone who uses Diabord already is asked again right away.
  })().finally(() => { looking = null; }));
}
const allowed = () => access === 'authorized' || access === 'limited';
const farText = () => `Looking through ${PC ? 'your videos' : 'Photos'}${far?.of ? `, ${far.done.toLocaleString('en-US')} of ${far.of.toLocaleString('en-US')}` : '…'}`;

/* ---------- Small helpers ---------- */

const T = (id) => db.tricks.find((t) => t.id === id);
const options = () => db.settings ?? { theme: 'auto' };
const clips = (t, kind) => db.videos.filter((v) => v.trick === t.id && (!kind || v.kind === kind));
const name = (t) => { if (t.en || t.zh) return t.en || t.zh; const by = clips(t).find((c) => c.by)?.by; return by ? `${by}’s trick` : 'No name yet'; };
const toName = () => db.videos.filter((v) => v.sure && !v.hidden && !v.trick);
const formats = {}; // Making one of these is slow, and with thousands of videos dates are written thousands of times.
const date = (d, o) => (formats[JSON.stringify(o)] ??= new Intl.DateTimeFormat('en-US', o)).format(new Date(d + 'T12:00'));
const short = (d) => date(d, { month: 'short', day: 'numeric', ...(d.slice(0, 4) !== db.today.slice(0, 4) && { year: 'numeric' }) });
const month = (d) => date(d, { month: 'long', year: 'numeric' });
const clock = (at) => new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const length = (s) => `${Math.floor(Math.round(s) / 60)}:${String(Math.round(s) % 60).padStart(2, '0')}`;
const same = (s = '') => {
  s = s.trim().toLowerCase();
  if (!s) return null;
  const zh = db.tricks.filter((t) => t.zh === s);
  return db.tricks.find((t) => t.en.toLowerCase() === s) ?? (zh.length === 1 ? zh[0] : null);
};
const guessType = (s) => (/vertax|直立/i.test(s) ? 'Vertax' : /\b3d(ia)?\b|三鈴/i.test(s) ? '3D' : /\b2d(ia)?\b|雙鈴|2 diabolo/i.test(s) ? '2D' : /\b1d(ia)?\b|單鈴/i.test(s) ? '1D' : S.newType);
const safeLink = (s) => { try { const u = new URL(s); return /^https?:$/.test(u.protocol) ? u.href : ''; } catch { return ''; } };
const youtube = (s) => /^https:\/\/(?:(?:www\.|m\.)?youtube\.com\/(?:watch\?(?:[^#]*&)?v=|shorts\/)|youtu\.be\/)([\w-]{11})(?![\w-])/.exec(s)?.[1];
const words = (s) => s.toLowerCase().split(/\s+/).filter(Boolean);

/* ---------- Pieces of a page ---------- */

const pic = (id, seconds) => `<span class="v"><img src="/thumb?id=${encodeURIComponent(id)}" alt="" loading="lazy">${seconds == null ? '' : `<small>${length(seconds)}</small>`}</span>`;
const none = (t) => `<span class="v no">${t}</span>`;
const face = (t) => {
  const c = clips(t, 'how')[0], y = youtube(t.link);
  return c ? pic(c.photo) : y ? `<span class="v"><img src="https://i.ytimg.com/vi/${y}/mqdefault.jpg" alt="" loading="lazy"></span>` : none('');
};
const seg = (a, options, on, label) => `<span class="seg" role="group" aria-label="${label}">${options.map(([k, n]) => `<button type="button" data-a="${a}" data-v="${k}" aria-pressed="${k === on}">${n}</button>`).join('')}</span>`;
const types = TYPES.map((t) => [t, t]);
const pick = (id, value, hint, cls = '') => `<div class="pick"><input id="${id}" class="${cls}" value="${E(value)}" placeholder="${hint}" aria-label="${hint}" role="combobox" aria-expanded="false" aria-controls="${id}-list" aria-autocomplete="list" autocomplete="off" spellcheck="false"><ul id="${id}-list" role="listbox" hidden></ul></div>`;
const player = (v, mode) => `<div class="player" data-player="${E(v.photo)}" data-mode="${mode}" data-seconds="${v.seconds}" style="aspect-ratio:${v.width}/${v.height};max-width:calc(70vh*${(v.width / v.height).toFixed(4)})"></div>`;
const tick = (t) => { const on = t.status === 'learned', say = on ? 'Learned. Click to put it back in Working on' : 'Mark as learned'; return `<button class="tick" data-a="tick" data-v="${t.id}" aria-pressed="${on}" title="${say}" aria-label="${E(name(t))}: ${say}">${svg('<path d="M5.5 10.4l3 3 6-7"/>')}</button>`; };
const star = (t) => { const on = t.status === 'practicing', say = on ? 'Stop working on it' : 'Work on this'; return `<button class="star" data-a="star" data-v="${t.id}" aria-pressed="${on}" title="${say}" aria-label="${E(name(t))}: ${say}">${svg(STAR, '', on)}</button>`; };

const row = (t, under, end = star(t)) => {
  const c = clips(t, 'how')[0];
  under ??= t.note.split('\n')[0] || (c ? (c.by ? `From ${c.by}, ` : 'Taught ') + short(c.day) : youtube(t.link) ? 'Tutorial' : t.type);
  return `<div class="row" data-id="${t.id}">${tick(t)}<button data-a="trick" data-v="${t.id}" tabindex="-1" aria-hidden="true">${face(t)}</button><button data-a="trick" data-v="${t.id}"><b>${E(name(t))}</b> <span class="m">${t.en ? E(t.zh) : ''}</span><small>${E(under)}</small></button>${end}</div>`;
};
const sooner = (t) => `<span class="end">${plan(t)}${star(t)}</span>`;
const later = (t) => `<span class="end"><button class="x" data-a="drop" data-v="${t.id}" title="Take off Up next" aria-label="${E(name(t))}: take off Up next">✕</button><button class="btn" data-a="star" data-v="${t.id}" aria-label="${E(name(t))}: start working on it">Start</button></span>`;
const plan = (t) => { const on = t.status === 'next'; return `<button class="plan" data-a="plan" data-v="${t.id}" aria-pressed="${on}" title="${on ? 'Take off Up next' : 'Plan it for later'}" aria-label="${E(name(t))}: Up next">Up next${on ? ' ✓' : ''}</button>`; };
/** The box that adds a trick to a list. "to" is the status it gets. */
const adder = (hint, to, id = 'nt') => `<form class="new" data-to="${to}"><b>+</b>${pick(id, S[id], hint)}</form>`;

/** Shown until Photos has been asked for. Nothing is asked before you click. */
const isNew = () => access === 'undetermined' && !db.videos.length;
const LOGO = `<svg viewBox="8 8 84 84" width="92" height="92" aria-hidden="true"><defs><linearGradient id="cup"><stop offset="0" stop-color="#967aca" stop-opacity=".86"/><stop offset="1" stop-color="#967aca" stop-opacity=".62"/></linearGradient><path id="half" fill="url(#cup)" d="M4-5.5C8-7 9.5-25 25-25h1.5a2.5 2.5 0 0 1 2.5 2.5v45a2.5 2.5 0 0 1-2.5 2.5H25C9.5 25 8 7 4 5.5z"/></defs>
  <rect x="10.5" y="10.5" width="79" height="79" rx="17.5" fill="#fff" stroke="#e3e6eb"/><use href="#half" x="50" y="56"/><use href="#half" transform="translate(50 56) scale(-1 1)"/><path fill="#8c949e" d="M45.5 52.4h9v7.2h-9z"/><path d="M41 15l8 45h2l8-45" fill="none" stroke="#40454d" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
const folderName = (f) => f.split(/[\\/]/).filter(Boolean).slice(/icloud photos[\\/]photos$/i.test(f) ? -2 : -1)[0] ?? f; // “iCloud Photos”, not its folder “Photos”.
const andList = (l) => new Intl.ListFormat('en-US').format(l);
const hello = () => PC ? `<div class="hello">${LOGO}<h1>Keep every trick you’re taught</h1><p class="m">Diabord finds the diabolo videos on this PC, and you say which trick each one shows.</p>
  <ul><li><b>Your videos stay where they are</b><span class="s m">Diabord never edits, moves or deletes them.</span></li><li><b>Everything happens on this PC</b><span class="s m">No account, and nothing is uploaded.</span></li><li><b>It looks in ${E(andList((places?.folders ?? []).map(folderName)) || 'your folders')}</b><span class="s m">Are your videos somewhere else? <button class="lk" data-a="addFolder" data-v="">Add a folder</button></span></li></ul>
  ${S.asked ? '<p class="ok" role="status">Looking through your videos…</p>' : `<p class="ok"><button class="btn pri" data-a="allow" data-v="">Look for videos</button>${S.later ? '' : '<button class="btn" data-a="later" data-v="">Not now</button>'}</p>`}</div>` : `<div class="hello">${LOGO}<h1>Keep every trick you’re taught</h1><p class="m">Diabord finds the diabolo videos in Photos, and you say which trick each one shows.</p>
  <ul><li><b>Your videos stay in Photos</b><span class="s m">Diabord never edits, moves or deletes them.</span></li><li><b>Everything happens on this Mac</b><span class="s m">No account, and nothing is uploaded.</span></li><li><b>Your Mac asks about Photos next</b><span class="s m">Choose “Allow Full Access”, so new videos can be found.</span></li></ul>
  ${S.asked ? '<p class="ok" role="status">Your Mac is asking now. Choose “Allow Full Access”.</p>' : `<p class="ok"><button class="btn pri" data-a="allow" data-v="">Look in Photos</button>${S.later ? '' : '<button class="btn" data-a="later" data-v="">Not now</button>'}</p>`}</div>`;

/** Shown in Videos when there are none at all: what happened, and what to do about it. */
function noVideos() {
  const say = (title, text) => `<div class="empty"><b>${title}</b><p class="m">${text}</p><p style="margin-top:14px"><button class="btn pri" data-a="library" data-v="">Add a video</button></p></div>`;
  if (!allowed()) return '';
  if (far || total === null) return '<p class="m">The first ones show up here in a moment.</p>';
  if (PC && !total) return `<div class="empty"><b>There are no videos in ${places?.folders.length ? 'these folders' : 'Diabord’s list of folders'}</b><p class="m">${places?.folders.length ? `Diabord looked in ${E(andList(places.folders.map(folderName)))}. ` : ''}If yours are on an iPhone, get iCloud for Windows from the Microsoft Store and turn on Photos in it. From an Android phone, copy them over with a cable.</p><p style="margin-top:14px"><button class="btn pri" data-a="addFolder" data-v="">Add a folder</button></p></div>`;
  if (access === 'limited') return say('No diabolo videos found', 'Diabord can only see the videos you picked for it. To let it look through all of them, choose Full Access in System Settings, under Privacy & Security, Photos.');
  if (!total) return '<div class="empty"><b>There are no videos in Photos on this Mac</b><p class="m">If yours are on your iPhone, turn on iCloud Photos on both: on the iPhone in Settings, under your name, iCloud, Photos, and on this Mac in Photos, Settings, iCloud. They then show up here by themselves.</p></div>';
  return say('No diabolo videos found', `Diabord looked at the pictures of ${total === 1 ? 'the one video' : `all ${total.toLocaleString('en-US')} videos`} in ${PC ? 'your folders' : 'Photos'}. It can miss some, so pick one yourself.`);
}

/** Windows: videos Diabord knows are there but can't use, and what to do about it. */
function unreachable() {
  const many = (n, one, more) => (n === 1 ? `1 video ${one}` : `${n.toLocaleString('en-US')} videos ${more}`), l = [];
  if (places?.away) l.push(`${many(places.away, 'is', 'are')} only in the cloud, so Diabord can’t look at ${places.away === 1 ? 'it' : 'them'}. To bring ${places.away === 1 ? 'it' : 'them'} here, right-click the folder in File Explorer and choose “Always keep on this device”.`);
  if (places?.unseen) l.push(`${many(places.unseen, 'has', 'have')} a format this PC can’t show, probably HEVC from an iPhone. “HEVC Video Extensions” from the Microsoft Store can help.`);
  return l;
}

function photosTrouble() {
  if (PC) return access === 'unavailable' ? 'Diabord can’t get at your videos. Close it and open it again.' : '';
  if (access === 'undetermined') return 'macOS is asking whether Diabord can use your photos. Choose “Allow Full Access”.';
  if (access === 'denied' || access === 'restricted') return `Photos access is off, so ${db.videos.length ? 'videos can’t play' : 'Diabord can’t look for videos'}. Turn on Diabord in System Settings, under Privacy & Security, Photos.`;
  if (access === 'unavailable') return 'Photos didn’t answer, so videos can’t play. Quit Diabord and open it again.';
  return '';
}

/** Videos that match the search box and the chosen filter. */
function shownVideos() {
  const w = words(S.vq);
  return db.videos.filter((v) => {
    if (v.hidden || (S.vf === 'maybe') !== !v.sure) return false;
    if ((S.vf === 'name' && v.trick) || (KIND[S.vf] && v.kind !== S.vf)) return false;
    if (!w.length) return true;
    const t = v.trick && T(v.trick);
    const text = [t ? `${name(t)} ${t.zh} ${t.type} ${t.note}` : 'no name yet', v.by, v.note, KIND[v.kind], date(v.day, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }), short(v.day)].join(' ').toLowerCase().replaceAll(',', '');
    return w.every((x) => (/^\d{4}-\d\d/.test(x) ? v.day.startsWith(x) : /^\d{1,2}$/.test(x) ? new RegExp(`(^|[^\\p{L}\\d])${x}([^\\p{L}\\d]|$)`, 'u').test(text) : text.includes(x)));
  });
}

function videoGrid() {
  const list = shownVideos(), by = Map.groupBy(list, (v) => month(v.day));
  const unsure = S.vf === 'all' && !S.vq && db.videos.filter((v) => !v.sure && !v.hidden).length;
  if (!list.length && unsure) return `<div class="empty"><b>Diabord isn’t sure yet</b><p class="m">${unsure === 1 ? '1 video might show' : `${unsure} videos might show`} a diabolo. Have a look and name the ones that do.</p><p style="margin-top:14px"><button class="btn pri" data-a="vf" data-v="maybe">Show ${unsure === 1 ? 'it' : 'them'}</button></p></div>`;
  if (!list.length) return `<div class="empty"><b>${S.vq ? 'No videos match' : S.vf === 'name' ? 'Everything has a name' : 'Nothing here yet'}</b><p class="m">${S.vq ? 'Try a trick, a person, or a date like “Oct 10”.' : PC ? 'New diabolo videos in your folders show up here.' : 'New diabolo videos show up here after they sync from your phone.'}</p></div>`;
  const card = (v) => {
    const t = v.trick && T(v.trick), on = S.sel?.has(v.photo);
    return `<button data-a="${S.sel ? 'choose' : 'video'}" data-v="${E(v.photo)}" ${S.sel ? `aria-pressed="${on}"` : ''}>${pic(v.photo, v.seconds)}<b ${t ? '' : 'class="m"'}>${t ? E(name(t)) : 'No name yet'}</b><span class="s m">${short(v.day)}${v.kind === 'me' ? ', me' : v.by ? ', ' + E(v.by) : ''}</span></button>`;
  };
  return [...by].map(([m, vs]) => `<h2>${m}<span class="m">${vs.length}</span></h2><div class="grid">${vs.map(card).join('')}</div>`).join('');
}

/** The same questions for one video or many: which trick, who taught it, who is in it. */
const known = (d) => (d.trick ? T(d.trick) : same(d.en));
const typeOf = (d) => d.type ?? known(d)?.type ?? S.newType; // Your choice, else the trick's own type, else the last one used.
const typePick = (d) => `<div id="type">${seg('newType', types, typeOf(d), 'Type')}<span class="s m" ${known(d) && typeOf(d) !== known(d).type ? '' : 'hidden'}>Changes the type for the whole trick</span></div>`;
/** Shows the type that fits the name in the box, without redrawing the page. */
function retype(d) {
  if (known(d)) d.type = null;
  if ($('type')) $('type').outerHTML = typePick(d);
}

const VIEW = {
  practice() {
    const list = (status) => db.tricks.filter((t) => t.status === status).sort((a, b) => a.place - b.place), now = list('practicing'), next = list('next');
    return `<h1>${ICON.practice}Working on</h1><div class="list" data-list="practicing">${now.map((t) => row(t, undefined, sooner(t))).join('')}</div>
      ${now.length ? '' : '<p class="m" style="margin-bottom:12px">Nothing yet. Add a trick here, or click the star next to one in Tricks.</p>'}
      ${adder('Add a trick, or paste a YouTube link', 'practicing')}
      <h2 class="next">Up next<span class="m">${next.length || ''}</span></h2><div class="list" data-list="next">${next.map((t) => row(t, undefined, later(t))).join('')}${now.length ? '<p class="s m hint">Drag a trick here to save it for later.</p>' : ''}</div>
      ${adder('Plan a trick for later', 'next', 'nx')}
      ${options().album && now.some((t) => clips(t, 'how').length) ? '<p class="s m" style="margin-top:26px">Teaching videos for the tricks you’re working on are also added to the Photos album “Diabolo: practicing”, so you can watch them on your iPhone.</p>' : ''}`;
  },

  videos() {
    const maybe = db.videos.filter((v) => !v.sure && !v.hidden).length, hidden = db.videos.filter((v) => v.hidden), trouble = photosTrouble();
    if (isNew()) return hello();
    if (S.vf === 'maybe' && !maybe) S.vf = 'all';
    const top = `<h1>${ICON.videos}Videos<button class="btn" data-a="library" data-v="">Add a video</button></h1>${trouble ? `<div class="toast"><span>${trouble}</span>${access === 'denied' ? '<button class="lk" data-a="photosSettings" data-v="">Open System Settings</button>' : ''}<button class="lk" data-a="retry" data-v="">Try again</button></div>` : ''}`;
    const out = PC ? unreachable().map((t) => `<p class="s m" style="margin-bottom:12px">${t}</p>`).join('') : '';
    const how = db.videos.length && !db.videos.some((v) => v.trick), line = how || far ? `<p class="hints">${how ? '<span id="how">Click a video and type which trick it shows.</span>' : ''}${far ? `<span class="m" id="far">${farText()}</span>` : ''}</p>` : '';
    if (!db.videos.length) return top + line + noVideos() + out;
    return `${top}${line}${far ? '' : out}
      <input id="vq" class="find" value="${E(S.vq)}" placeholder="Search a trick, person, note or date" aria-label="Search a trick, person, note or date">
      <div class="bar">${seg('vf', [['all', 'All'], ['name', `To name ${toName().length || ''}`], ['how', KIND.how], ['me', KIND.me], ...(maybe ? [['maybe', `Not sure ${maybe}`]] : [])], S.vf, 'Show')}
        <button class="lk" data-a="select" data-v="${S.sel ? '' : '1'}" style="margin-left:auto">${S.sel ? 'Cancel' : 'Select several'}</button></div>
      ${S.vf === 'maybe' ? '<p class="s m">These might show a diabolo. Name the ones that do, and take the rest out.</p>' : ''}
      <div id="results">${videoGrid()}</div>
      ${hidden.length ? `<div class="foot"><details><summary>Taken out<span class="m">${hidden.length}</span></summary><p class="s m" style="padding-top:8px">Click one to bring it back.</p><div class="film" style="margin-top:6px">${hidden.map((v) => `<button data-a="show1" data-v="${E(v.photo)}" aria-label="Bring back the video from ${short(v.day)}">${pic(v.photo, v.seconds)}</button>`).join('')}</div></details></div>` : ''}
      ${S.sel ? bulkBar() : ''}`;
  },

  library() {
    const l = S.library, trouble = photosTrouble();
    return `<p class="crumb"><button class="lk" data-a="view" data-v="videos">‹ Videos</button><label class="s m">Go to a day <input type="date" id="jump" value="${l.day || db.today}" max="${db.today}"></label></p>
      <h1>${ICON.videos}Add a video</h1><p class="s m">Every video in ${PC ? 'your folders' : 'Photos'}. Click one to add it. A tick means it’s already in Diabord.</p>${trouble ? `<div class="toast"><span>${trouble}</span></div>` : ''}
      <div id="library">${libraryMonths(l.videos)}</div><p class="s m" id="tail" role="status">${libraryTail()}</p>`;
  },

  video() {
    const v = db.videos.find((x) => x.photo === S.cur);
    if (!v) { S.view = S.home; return VIEW[S.home](); }
    const d = S.draft, at = S.list.indexOf(v.photo), t = v.trick && T(v.trick);
    const chips = [S.last && T(S.last), ...db.tricks.filter((x) => x.status === 'practicing')].filter((x, n, l) => x && x.id !== d.trick && l.indexOf(x) === n).slice(0, 10);
    const save = (k, key) => `<button class="btn ${!v.kind || v.kind === k ? 'pri' : ''}" data-a="save" data-v="${k}">${KIND[k]}<kbd>${key}</kbd></button>`;
    return `<p class="crumb"><button class="lk" data-a="view" data-v="${S.home}">‹ ${S.home === 'library' ? 'All videos' : 'Videos'}</button><span class="m">${at + 1} of ${S.list.length}</span>
        <button class="lk" data-a="go" data-v="-1" ${at > 0 ? '' : 'disabled'}>Previous</button><button class="lk" data-a="go" data-v="1" ${at < S.list.length - 1 ? '' : 'disabled'}>Next</button></p>
      <div class="sort ${v.width > v.height ? 'wide' : ''}"><div>${player(v, 'loop')}<p class="under"><button class="lk" data-a="slow" data-v="${E(v.photo)}" aria-pressed="false">Half speed</button></p></div><div class="form">
        <p class="m s">${date(v.day, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}, ${clock(v.at)}</p>
        ${pick('tn', d.en, 'Which trick is this?', 'big')}
        <p class="s m">${t ? `<button class="lk" data-a="trick" data-v="${t.id}">Open this trick</button>` : 'Don’t know the name? Leave it empty, or name it after who taught you.'}</p>
        ${chips.length ? `<div class="chips" role="group" aria-label="Quick picks">${chips.map((x) => `<button data-a="chip" data-v="${x.id}">${E(name(x))}</button>`).join('')}</div>` : ''}
        ${typePick(d)}
        ${pick('by', d.by, 'Who taught you? (optional)', 'f')}
        <input class="f" id="cm" data-d="note" value="${E(d.note)}" placeholder="Comment (optional)" aria-label="Comment (optional)">
        <div class="go">${v.kind === 'me' ? save('how', OTHER) + save('me', '↩') : save('how', '↩') + save('me', OTHER)}</div>
        <p class="under">${t ? '<button class="lk" data-a="clear" data-v="">Remove the name</button>' : ''}<button class="lk" data-a="hide" data-v="">Not a diabolo video</button></p>
        <p class="s m" id="unsaved" ${drafts[v.photo] ? '' : 'hidden'}>Not saved yet. What you typed is kept here.</p></div></div>`; // Last, so the buttons stay where they are while you type.
  },

  tricks() {
    return `<h1>${ICON.tricks}Tricks</h1><input id="q" class="find" value="${E(S.q)}" placeholder="Search a trick, 中文, person or note" aria-label="Search a trick, 中文, person or note">
      <div class="bar">${seg('type', [['', 'All'], ...types], S.type, 'Type')}</div>${adder('Add a trick, or paste a YouTube link', '')}<div id="results">${trickList()}</div>`;
  },

  learned() {
    const l = db.tricks.filter((t) => t.status === 'learned').sort((a, b) => (a.learned_on < b.learned_on ? 1 : a.learned_on > b.learned_on ? -1 : 0));
    return `<h1>${ICON.learned}Learned</h1>${l.length ? [...Map.groupBy(l, (t) => month(t.learned_on))].map(([m, ts]) => `<h2>${m}<span class="m">${ts.length}</span></h2>${ts.map((t) => row(t, `${t.type}, learned ${short(t.learned_on)}`)).join('')}`).join('') : '<div class="empty"><b>Nothing here yet</b><p class="m">Tick the circle next to a trick when you’ve learned it. It leaves your other lists and is kept here.</p></div>'}`;
  },

  settings() {
    const o = options(), minutes = (s) => `${s / 60} minutes`;
    const line = (title, under, control) => `<div class="set"><div><b>${title}</b><p class="s m">${under}</p></div>${control}</div>`;
    const sheet = (side) => `<span class="sheet" style="color-scheme:${side}"><i></i><span><b></b><u></u><u></u><u></u></span></span>`;
    const look = (theme, label) => `<button data-a="theme" data-v="${theme}" aria-pressed="${o.theme === theme}"><span class="window">${theme === 'auto' ? sheet('light') + sheet('dark') : sheet(theme)}</span>${label}</button>`;
    const on = { authorized: 'On', limited: 'Only some videos', undetermined: 'Not asked yet', null: 'Looking…' }[access] ?? 'Off';
    const made = (at) => { const [day, time] = at.split(' '); return `Last copy made ${day === db.today ? 'today' : short(day)} at ${clock(`${day}T${time}`)}.`; };
    const { last, trouble } = db.cloud ?? {}, cloud = o.cloud ? ({
      off: 'iCloud Drive is off on this Mac. Turn it on in System Settings, under your name, iCloud.',
      denied: 'Your Mac doesn’t let Diabord into iCloud Drive. Allow it in System Settings, under Privacy & Security, Files & Folders.',
      failed: 'The last try didn’t work. Diabord tries again every few minutes.' }[trouble] ?? (last ? made(last) : 'Copying…')) : '';
    return `<h1>${ICON.settings}Settings</h1>
      <h2>Look</h2><div class="themes" role="group" aria-label="Theme">${look('auto', `Match my ${PC ? 'PC' : 'Mac'}`)}${look('light', 'Light')}${look('dark', 'Dark')}</div>
      <h2>Videos</h2>
      ${line('Look for new videos up to', `Longer ones can still be added by hand.${o.earlier ? ` Anything filmed before ${short(o.earlier.before)} can be up to ${minutes(Math.max(o.longest, o.earlier.longest))}.` : ''}`, seg('longest', [[120, '2 min'], [360, '6 min'], [600, '10 min']], o.longest, 'Longest new video'))}
      ${PC ? line('Folders', unreachable().join(' ') || 'Diabord looks for videos in these, and in the folders inside them.', '<button class="btn" data-a="addFolder" data-v="">Add a folder</button>') + (places?.folders ?? []).map((f) => `<div class="set folder"><p class="s" title="${E(f)}"><bdi>${E(f)}</bdi></p><button class="x" data-a="removeFolder" data-v="${E(f)}" title="Stop looking here" aria-label="${E(f)}: stop looking here">✕</button></div>`).join('') : `${line('Practice album in Photos', 'Puts teaching videos for the tricks you’re working on in the album “Diabolo: practicing”, so you can watch them on your iPhone. Turning it off leaves the album as it is.', `<button class="switch" role="switch" aria-checked="${!!o.album}" data-a="album" data-v="" aria-label="Practice album in Photos"></button>`)}
      ${line('Photos access', 'Change it in System Settings, under Privacy & Security, Photos.', `<span class="m">${on}</span>`)}`}
      <h2>Your data</h2>
      ${line(`Saved on ${HERE}${o.cloud && last && !trouble ? '' : ' only'}`, db.copied ? made(db.copied) : 'No copy yet.', '<button class="btn" data-a="showData" data-v="">Show in ' + (PC ? 'File Explorer' : 'Finder') + '</button>')}
      ${db.cloud ? line('Copy in iCloud Drive', `Also keeps your names and notes in iCloud Drive, in the folder “Diabord”, in case this Mac breaks. ${cloud}`, `<button class="switch" role="switch" aria-checked="${!!o.cloud}" data-a="cloud" data-v="" aria-label="Copy in iCloud Drive"></button>`) : ''}`;
  },

  trick() {
    const t = T(S.trick);
    if (!t) { S.view = S.from; return VIEW[S.view](); }
    const y = youtube(t.link), link = safeLink(t.link);
    const half = (kind, title, empty) => {
      const l = clips(t, kind), c = l.find((x) => x.photo === S.shown[kind]) ?? l[0];
      if (!c) return empty && `<div><h3>${title}</h3>${none(empty)}</div>`;
      return `<div><h3>${title}</h3>${player(c, 'watch')}
        <p class="under"><span>${short(c.day)}${c.by ? ', from ' + E(c.by) : ''}</span><button class="lk" data-a="slow" data-v="${E(c.photo)}" aria-pressed="false">Half speed</button><button class="lk" data-a="video" data-v="${E(c.photo)}">Edit</button></p>
        ${c.note ? `<p>${E(c.note)}</p>` : ''}
        ${l.length > 1 ? `<div class="film">${l.map((o) => `<button data-a="show" data-v="${kind}|${E(o.photo)}" aria-pressed="${o === c}" aria-label="Video from ${short(o.day)}">${pic(o.photo)}</button>`).join('')}</div>` : ''}</div>`;
    };
    const facts = [t.series, t.importance && `importance ${t.importance}`, t.learned_on && `learned ${short(t.learned_on)}`].filter(Boolean).map(E).join(', ');
    return `<p class="crumb"><button class="lk" data-a="back" data-v="">‹ ${{ tricks: 'Tricks', practice: 'Working on', videos: 'Videos', video: 'Video', learned: 'Learned' }[S.from]}</button></p>
      <input id="xn" class="title" data-x="en" value="${E(t.en)}" placeholder="${E(name(t))}" aria-label="Trick name">
      <input id="xz" class="m" data-x="zh" value="${E(t.zh)}" placeholder="中文" aria-label="Chinese name" lang="zh-Hant">${facts ? `<p class="m s">${facts}</p>` : ''}
      <div class="bar" style="margin-top:12px">${seg('setStatus', Object.entries(STATUS), t.status, 'Status')}${seg('setType', types, t.type, 'Type')}</div>
      ${y ? `<div class="player tutorial" id="tutorial"><img src="https://i.ytimg.com/vi/${y}/hqdefault.jpg" alt=""><button class="start" data-a="tutorial" data-v="${y}"><b>Play tutorial</b></button></div>` : ''}
      <div class="link"><input id="xl" data-x="link" value="${E(t.link)}" placeholder="Add a tutorial link" aria-label="Tutorial link"><a id="go" href="${E(link)}" target="_blank" rel="noopener noreferrer" ${link ? '' : 'hidden'}>Open in browser</a></div>
      <div class="pair">${half('how', 'Taught to me', 'No teaching video yet')}${half('me', 'Me', '')}</div>
      <textarea id="xnote" rows="3" data-x="note" placeholder="Notes" aria-label="Notes">${E(t.note)}</textarea>
      <div class="more">${S.merging
        ? `${pick('mg', S.into ? name(T(S.into)) : '', 'Which trick is it the same as?')}${S.into ? `<button class="btn" data-a="merge" data-v="">Merge, and remove this one</button>` : ''}<button class="lk" data-a="merging" data-v="">Cancel</button>`
        : `<button class="m" data-a="merging" data-v="1">Same as another trick…</button>${clips(t).length ? '' : `<button class="m" data-a="remove" data-v="" ${S.sure ? 'style="color:var(--red)"' : ''}>${S.sure ? 'Really delete this trick?' : 'Delete trick'}</button>`}`}</div>`;
  },
};

/* ---------- Every video in Photos, to scroll through ---------- */

function libraryTile(v) {
  const mine = db.videos.find((x) => x.photo === v.id && !x.hidden);
  return `<button data-a="${mine ? 'fromLibrary' : 'addVideo'}" data-v="${E(v.id)}" aria-label="${mine ? 'Already in Diabord: open' : 'Add'} the video from ${short(v.day)}, ${clock(v.at)}">${pic(v.id, v.seconds)}<i>${date(v.day, { month: 'short', day: 'numeric' })}</i>${mine ? '<u>✓</u>' : ''}</button>`;
}
const libraryMonths = (list) => [...Map.groupBy(list, (v) => month(v.day))].map(([m, vs]) => `<section data-month="${m}"><h2>${m}</h2><div class="wall">${vs.map(libraryTile).join('')}</div></section>`).join('');
function libraryTail() {
  const l = S.library;
  return l.failed ? (PC ? 'That didn’t work.' : 'Photos didn’t answer.') + ' <button class="lk" data-a="retryLibrary" data-v="">Try again</button>' : l.next === null ? (l.videos.length ? 'That’s all of them.' : 'No videos here.') : l.videos.length ? 'Looking further back…' : PC ? 'Looking in your folders…' : 'Looking in Photos…';
}
/** Gets the next piece when the end of the page is near, and adds it below without touching what is already there. */
async function loadLibrary() {
  const l = S.library, near = () => S.view === 'library' && S.library === l && document.documentElement.scrollHeight - scrollY - innerHeight < 1500;
  while (near() && !l.busy && !l.failed && l.next !== null) {
    l.busy = true;
    try {
      const r = await ask('/api/library?from=' + l.next);
      access = r.photos;
      if (access !== 'authorized' && access !== 'limited') throw new Error('no Photos access');
      l.next = r.next; l.videos.push(...r.videos);
      const box = S.library === l && $('library');
      if (box) {
        const last = box.lastElementChild, first = r.videos.filter((v) => month(v.day) === last?.dataset.month);
        if (first.length) last.querySelector('.wall').insertAdjacentHTML('beforeend', first.map(libraryTile).join(''));
        box.insertAdjacentHTML('beforeend', libraryMonths(r.videos.slice(first.length)));
      }
    } catch { l.failed = true; }
    l.busy = false;
    if (S.library === l && $('tail')) $('tail').innerHTML = libraryTail();
  }
}
const openLibrary = (day = '') => { S.library = { videos: [], next: day, day }; };
addEventListener('scroll', () => { if (S.view === 'library') loadLibrary(); }, { passive: true });
addEventListener('resize', () => { if (S.view === 'library') loadLibrary(); });

function bulkBar() {
  const n = S.sel.size, d = S.bulk, off = n ? '' : 'disabled';
  return `<div class="bulk"><p><b>${n ? `${n} selected` : 'Click videos to select them'}</b><button class="lk" data-a="chooseAll" data-v="">Select all shown</button><button class="lk" data-a="hideMany" data-v="" ${off}>Not diabolo</button></p>
    <div>${pick('bn', d.en, 'Which trick are they?')}${pick('bb', d.by, 'Who taught you?')}<button class="btn pri" data-a="saveMany" data-v="how" ${off}>${KIND.how}</button><button class="btn pri" data-a="saveMany" data-v="me" ${off}>${KIND.me}</button></div>${typePick(d)}</div>`;
}

function trickList() {
  const w = words(S.q);
  const all = db.tricks.filter((t) => t.listed && (!S.type || t.type === S.type));
  const found = all.filter((t) => {
    if (!w.length) return t.status !== 'learned'; // Learned tricks have their own screen, but search finds them.
    const text = [name(t), t.zh, t.note, t.series, t.type, ...clips(t).flatMap((c) => [c.by, c.note])].join(' ').toLowerCase();
    return w.every((x) => text.includes(x));
  });
  const group = (t) => t.series || 'Your tricks';
  const sets = Map.groupBy(all, group), shown = Map.groupBy(found, group), order = (g) => (g === 'Your tricks' ? '0' : g.startsWith('Series') ? '1' + g : '2' + g);
  const line = (t) => `<div class="lib">${tick(t)}<button data-a="trick" data-v="${t.id}">${E(name(t))} <span class="m">${t.en ? E(t.zh) : ''}</span></button>${t.status === 'learned' ? '<span></span>' : plan(t)}<span class="m s" ${t.importance ? 'title="Importance"' : ''}>${t.importance || (t.series ? '' : t.type)}</span>${star(t)}</div>`;
  const inOrder = (ts) => ts.sort((a, b) => (a.series ? a.id.localeCompare(b.id) : 0));
  return [...(w.length ? shown : sets).keys()].sort((a, b) => order(a).localeCompare(order(b))).map((g) => {
    const learned = sets.get(g).filter((t) => t.status === 'learned').length;
    return `<h2>${E(g)}<span class="m">${learned ? `${learned} of ${sets.get(g).length} learned` : sets.get(g).length}</span></h2>${inOrder(shown.get(g) ?? []).map(line).join('')}`;
  }).join('') || '<p class="m" style="padding:16px 0">No tricks match.</p>';
}

/* ---------- Drawing ---------- */

function drawNav() {
  const on = S.view === 'trick' ? (S.from === 'video' ? 'videos' : S.from) : ['video', 'library'].includes(S.view) ? 'videos' : S.view;
  const count = (s) => db.tricks.filter((t) => t.status === s).length;
  const item = (k, label, n) => `<button data-a="view" data-v="${k}" ${on === k ? 'aria-current="page"' : ''}>${ICON[k]}${label}<span>${n || ''}</span></button>`;
  $('nav').innerHTML = item('practice', 'Working on', count('practicing')) + item('videos', 'Videos', db.videos.filter((v) => v.sure && !v.hidden).length) + item('tricks', 'Tricks') + item('learned', 'Learned', count('learned')) + item('settings', 'Settings');
}
let toastTimer, toasted = null;
function drawToast() {
  const t = S.toast;
  if (t !== toasted) { clearTimeout(toastTimer); toasted = t; if (t) toastTimer = setTimeout(() => { if (S.toast === t) { S.toast = null; drawToast(); } }, 9000); }
  $('toast').innerHTML = t ? `<span>${E(t.text)}</span>${t.undo ? '<button class="lk" data-a="undo" data-v="">Undo</button>' : ''}<button class="lk" data-a="shut" data-v="" aria-label="Close">✕</button>` : '';
  $('toast').hidden = !t;
}

function draw() {
  if (drag?.row) return; // Drawn when the trick is let go.
  const f = document.activeElement, id = f?.id, a = f?.dataset?.a, v = f?.dataset?.v, at = id && 'selectionStart' in f ? f.selectionStart : null;
  document.body.classList.toggle('first', S.view === 'videos' && isNew() && !S.later);
  $('main').innerHTML = VIEW[S.view]();
  drawNav(); drawToast();
  mountPlayers();
  if (S.view === 'library') loadLibrary();
  const again = id ? $(id) : a && [...document.querySelectorAll(`[data-a="${a}"]:not([tabindex])`)].find((x) => x.dataset.v === v);
  again?.focus({ preventScroll: true });
  if (again && at != null) try { again.setSelectionRange(at, at); } catch { /* Date boxes have no cursor. */ }
}

/* Videos are kept across redraws, so they don't restart when something else on the page changes. */
const players = new Map();
function slowLabel(b, video) { const slow = video.playbackRate < 1; b.setAttribute('aria-pressed', slow); b.textContent = slow ? 'Full speed' : 'Half speed'; }
function mountPlayers() {
  const spots = [...document.querySelectorAll('[data-player]')], key = (el) => el.dataset.mode + el.dataset.player, used = new Set(spots.map(key));
  for (const [k, el] of players) {
    if (used.has(k)) continue;
    const video = el.querySelector('video');
    if (video) { video.removeAttribute('src'); video.load(); } // Stops the download.
    players.delete(k);
  }
  for (const spot of spots) {
    const kept = players.get(key(spot));
    if (!kept) { players.set(key(spot), spot); fillPlayer(spot); continue; }
    const video = kept.querySelector('video'), playing = kept.dataset.on === '1';
    spot.replaceWith(kept);
    if (playing) play(video);
    const b = kept.parentElement.querySelector('[data-a="slow"]');
    if (b) slowLabel(b, video);
  }
}

/* macOS (in Low Power Mode, for example) only lets a video start by itself once you have clicked or typed
   for that same player. So the Videos pages share one player, and a refused start waits for your next key or click. */
const sorter = newVideo(true);
let refused = null;
function play(video) { video.play().catch((e) => { if (e.name === 'NotAllowedError') refused = video; }); }
for (const e of ['keydown', 'pointerup']) addEventListener(e, () => { const v = refused; refused = null; if (v?.isConnected && v.paused) play(v); }, true);

function newVideo(loop) {
  const video = document.createElement('video');
  Object.assign(video, { controls: true, loop: true, muted: loop, playsInline: true, preload: 'none' });
  const box = () => video.closest('.player');
  const wait = (text) => { const w = box()?.querySelector('.wait'); if (w) { w.textContent = text; w.hidden = !text; } };
  video.addEventListener('play', () => { if (box()) box().dataset.on = '1'; if (video.readyState < 2) wait(GETTING); });
  video.addEventListener('pause', () => { if (box() && video.isConnected) box().dataset.on = '0'; });
  for (const e of ['loadeddata', 'playing']) video.addEventListener(e, () => wait(''));
  video.addEventListener('error', () => { if (video.getAttribute('src')) box()?.broken?.(); });
  return video;
}

/* Playing a video makes Photos download all of it from iCloud. So nothing is asked for until you have stayed on
   a video for a moment, and a long one only after you click, with its size shown first. */
const MB_PER_SECOND = 1.3; // Measured on iPhone 1080p clips.
function fillPlayer(el) {
  const id = encodeURIComponent(el.dataset.player), loop = el.dataset.mode === 'loop', seconds = Number(el.dataset.seconds);
  const video = loop ? sorter : newVideo(false);
  el.innerHTML = '<span class="wait" hidden></span>';
  el.prepend(video);
  video.pause();
  video.removeAttribute('src'); video.load();
  video.poster = `/thumb?id=${id}`;
  const mine = () => el.isConnected && players.get(el.dataset.mode + el.dataset.player) === el;
  const say = (text) => { const w = el.querySelector('.wait'); w.textContent = text; w.hidden = !text; };
  const button = (html, then) => {
    const b = document.createElement('button');
    b.className = 'start'; b.type = 'button'; b.innerHTML = `<b>${html}</b>`;
    b.onclick = () => { b.remove(); then(); };
    el.append(b);
  };
  let tries = 0;
  // The player gives up after a minute without an answer. So it gets the video only once all of it is on this Mac.
  const get = async () => {
    const since = Date.now();
    if (!PC) say(GETTING);
    for (let r = {}; !r.ready;) {
      try { r = await ask('/api/ready?id=' + id); } catch { return mine() && failed(); }
      if (!mine()) return;
      if (!r.ready) say(`Still getting it${PC ? '' : ' from iCloud'}, ${Math.round((Date.now() - since) / 1000)} seconds so far…`);
    }
    video.src = `/video?id=${id}`; play(video);
  };
  const failed = () => { say('');
    if (PC) return button('This PC can’t play this video here.<br><span class="s">Click to open it in your video player</span>', () => { ask('/api/video/open', { photo: el.dataset.player }).catch((e) => problem(e.message)); failed(); });
    button('Photos couldn’t get this video from iCloud.<br><span class="s">Click to try again</span>', () => { tries = 0; get(); }); };
  el.broken = () => (tries++ ? failed() : get());
  if (seconds <= LONG) { setTimeout(() => { if (mine()) loop ? get() : video.src = `/video?id=${id}`; }, 400); return; }
  const gb = (seconds * MB_PER_SECOND) / 1000;
  button(`Play ${length(seconds)} video<br><span class="s">About ${gb < 1 ? Math.round(gb * 10) * 100 + ' MB' : gb.toFixed(1) + ' GB'} to get from iCloud${free ? `.<br>This Mac has ${free.toFixed(1)} GB free` : ''}</span>`, get);
}
// A picture that can't be loaded becomes a plain grey tile.
addEventListener('error', (e) => { if (e.target.matches?.('.v img, .tutorial img')) e.target.remove(); }, true);

/* ---------- Picking a trick by name ---------- */

const WHO = { by: () => S.draft, bb: () => S.bulk }; // The boxes for who taught you.
/** People named before that fit what is typed, most used first. The same name in other capitals counts as one. */
function people(typed) {
  const said = typed.trim().toLowerCase(), all = Map.groupBy(db.videos.map((v) => v.by.trim()).filter(Boolean), (n) => n.toLowerCase());
  const hits = [...all].filter(([k]) => said && k !== said && k.includes(said));
  return hits.sort(([a, x], [b, y]) => b.startsWith(said) - a.startsWith(said) || y.length - x.length || a.localeCompare(b)).slice(0, 7).map(([k, n]) => n.find((x) => x !== k) ?? n[0]);
}
function suggest(input) {
  const list = $(input.id + '-list'), words = input.value.toLowerCase().split(/\s+/).filter(Boolean);
  if (WHO[input.id]) return showList(input, list, people(input.value).map((n) => [n, E(n)]));
  const rank = (t) => (t.en.toLowerCase().startsWith(words[0]) ? 0 : 1) + (t.status ? 0 : 2);
  const hits = words.length ? db.tricks.filter((t) => (t.en || t.zh) && !(input.id === 'mg' && t.id === S.trick) && (t.listed || !['nt', 'nx', 'mg'].includes(input.id)) && words.every((w) => `${t.en} ${t.zh}`.toLowerCase().includes(w))).sort((a, b) => rank(a) - rank(b)).slice(0, 7) : [];
  showList(input, list, hits.map((t) => [t.id, `${E(name(t))} <span class="m s">${t.en ? E(t.zh) : ''}</span><span class="m s">${STATUS[t.status] === 'Not started' ? t.type : STATUS[t.status]}</span>`]));
}
function showList(input, list, rows) {
  list.innerHTML = rows.map(([v, html], n) => `<li role="option" id="${input.id}-${n}" data-pick="${E(v)}" aria-selected="false">${html}</li>`).join('');
  list.hidden = !rows.length;
  if (rows.length) list.scrollIntoView({ block: 'nearest' });
  input.setAttribute('aria-expanded', !!rows.length);
  input.removeAttribute('aria-activedescendant');
}
function closeList(input) { const l = $(input.id + '-list'); if (l) l.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); }
/** What a trick box is filling in: one video, or many. */
const target = (id) => (id === 'tn' ? S.draft : id === 'bn' ? S.bulk : null);
async function picked(input, id) {
  closeList(input);
  if (WHO[input.id]) { Object.assign(WHO[input.id](), { by: input.value = id, carried: false }); return keepDraft(); }
  const t = T(id), d = target(input.id);
  if (input.form?.dataset.to != null) return add(input, { trick: id, status: input.form.dataset.to || 'practicing' });
  if (input.id === 'mg') { S.into = id; return draw(); }
  if (d) { d.trick = id; d.en = name(t); }
  input.value = name(t);
  if (d) { retype(d); keepDraft(); }
}

/* ---------- Dragging tricks within and between Working on and Up next ---------- */

let press = null, drag = null, quiet = false; // quiet: letting go of a dragged trick must not also open it.
const rowAfter = (row) => { let r = row.nextElementSibling; while (r && !r.matches('.row')) r = r.nextElementSibling; return r; };

function lift() {
  const { row, x, y } = press, r = row.getBoundingClientRect(), ghost = row.cloneNode(true);
  ghost.classList.add('ghost'); ghost.style.width = r.width + 'px'; ghost.inert = true;
  document.body.append(ghost); document.body.classList.add('dragging'); row.classList.add('lifted');
  drag = { row, ghost, dx: x - r.left, dy: y - r.top, from: row.parentElement.dataset.list, after: rowAfter(row), timer: setInterval(roll, 16) };
  quiet = true;
}
/** Near the top or bottom edge the page scrolls along, so a list further down can be reached. */
function roll() {
  const edge = 70, over = press.y < edge ? press.y - edge : Math.max(0, press.y - innerHeight + edge), was = scrollY;
  if (over) scrollBy(0, Math.max(-18, Math.min(18, over / 4)));
  if (scrollY !== was) settle();
}
/** Opens the gap where the trick would land. Above the "Up next" heading is Working on, below it Up next, so there is no dead spot. */
function settle() {
  const { row, ghost, dx, dy } = drag, main = $('main'), y = press.y - document.body.getBoundingClientRect().top;
  ghost.style.transform = `translate(${press.x - dx}px, ${press.y - dy}px)`;
  const list = main.querySelector(`[data-list=${y < main.querySelector('h2.next').offsetTop ? 'practicing' : 'next'}]`);
  const before = [...list.querySelectorAll('.row')].find((r) => r !== row && y < r.offsetTop + r.offsetHeight / 2) ?? null;
  if (row.parentElement === list && rowAfter(row) === before) return;
  const parts = [...main.querySelectorAll(':scope > :not(.list), .list .row')], tops = parts.map((p) => p.offsetTop);
  list.insertBefore(row, before);
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) parts.forEach((p, n) => { const d = tops[n] - p.offsetTop; if (d && p !== row) p.animate([{ transform: `translateY(${d}px)` }, { transform: 'none' }], { duration: 140, easing: 'ease-out' }); });
}
async function letGo(keep) {
  const d = drag;
  press = null;
  if (!d) return;
  clearInterval(d.timer);
  const { id } = d.row.dataset, status = d.row.parentElement?.dataset.list, before = rowAfter(d.row), was = T(id);
  drag = { ...d, row: null };
  if (keep && was && status && (status !== d.from || before !== d.after)) {
    if ((await act('trick/move', { id, status, before: before?.dataset.id ?? null })) && status !== d.from) moved(id, was);
  }
  d.ghost.remove(); document.body.classList.remove('dragging'); drag = null;
  draw();
}
addEventListener('pointerdown', (e) => {
  const row = e.target.closest('.list .row');
  if (row && !drag && e.button === 0 && !e.ctrlKey && e.pointerType !== 'touch') press = { row, x: e.clientX, y: e.clientY };
});
addEventListener('pointermove', (e) => {
  if (!press) return;
  if (!(e.buttons & 1)) { quiet = false; return letGo(false); } // Let go where Diabord couldn't see it.
  if (!drag) {
    if (Math.hypot(e.clientX - press.x, e.clientY - press.y) < 5) return; // Still a click.
    if (!press.row.isConnected) { press = null; return; }
    lift();
  }
  Object.assign(press, { x: e.clientX, y: e.clientY });
  settle();
});
addEventListener('pointerup', () => { setTimeout(() => { quiet = false; }); letGo(true); });
addEventListener('pointercancel', () => { quiet = false; letGo(false); });
addEventListener('dragstart', (e) => { if (e.target.closest?.('.list')) e.preventDefault(); }); // The browser's own dragging of pictures.
addEventListener('click', (e) => { if (quiet) { e.preventDefault(); e.stopPropagation(); } }, true);
addEventListener('keydown', (e) => { if (e.key === 'Escape' && drag?.row) { e.preventDefault(); e.stopPropagation(); letGo(false); } }, true);

/* ---------- What the buttons do ---------- */

let busy = false;
/** Runs one change at a time, so a double click never saves twice. */
async function once(fn) { if (busy) return; busy = true; try { return await fn(); } finally { busy = false; } }

/* What is typed for a video is remembered until it is saved, even when you leave it or quit. */
let drafts = {};
try { drafts = JSON.parse(localStorage.drafts ?? '{}'); } catch { /* Starts empty. */ }
function keepDraft(drop) {
  if (drop) for (const p of drop) delete drafts[p]; else if (S.view === 'video') { drafts[S.cur] = S.draft; if ($('unsaved')) $('unsaved').hidden = false; } else return;
  try { localStorage.drafts = JSON.stringify(drafts); } catch { /* Full: still kept until you quit. */ }
}

function open(photo) {
  const v = db.videos.find((x) => x.photo === photo), t = v?.trick && T(v.trick);
  S.view = 'video'; S.cur = photo;
  S.draft = drafts[photo] ? { ...drafts[photo] } : t ? { trick: t.id, en: name(t), by: v.by, note: v.note } : { by: S.by, carried: true };
  if (S.draft.trick && !T(S.draft.trick)) S.draft.trick = null;
}
/** After a change to the open video, moves on to the next one in the list. */
function onward(wasNamed) {
  const at = S.list.indexOf(S.cur), rest = S.list.slice(at + 1).map((p) => db.videos.find((v) => v.photo === p)).filter((v) => v && !v.hidden && (wasNamed || !v.trick));
  if (rest[0]) open(rest[0].photo); else S.view = S.home;
}
const save = (kind) => once(async () => {
  const v = db.videos.find((x) => x.photo === S.cur);
  if (S.view !== 'video' || !v) return;
  const { en, trick, by, note } = S.draft, named = !!v.trick;
  const r = await act('video/save', { photos: [v.photo], kind, en, trick, by: kind === 'me' && S.draft.carried ? '' : by, note, type: typeOf(S.draft) }); // Last teacher's name was only a suggestion.
  if (!r) return;
  keepDraft([v.photo]);
  Object.assign(S, { last: r.id, by: by ?? '', toast: { text: r.message, undo: { cur: v.photo } } }); // The same person usually teaches several in a row.
  if (S.view !== 'video' || S.cur !== v.photo) { // You went somewhere else while it was saving, so stay there.
    if (['video', 'trick'].includes(S.view)) { drawNav(); drawToast(); } else draw();
    return;
  }
  if (!named) onward(false); else open(v.photo);
  draw();
  if (S.view !== 'video') scrollTo(0, scrolls[S.view] ?? 0);
  $('tn')?.focus();
});

const setTrick = (o) => act('trick/update', { id: S.trick, ...o });
/** Says which list a trick is on now, and how to put it back. */
function moved(id, was) {
  const { status } = T(id), text = status ? STATUS[status] : was.status === 'next' ? 'Taken off Up next' : 'Not working on';
  S.toast = { text: `${text}: ${name(T(id))}.`, undo: { id, status: was.status, was: { learned_on: was.learned_on, moved_at: was.moved_at, place: was.place } } };
}
async function setStatus(id, status) {
  const was = T(id);
  if (was.status !== status && (await act('trick/update', { id, status }))) moved(id, was);
}
/** Adds what is typed or picked in one of the "+" boxes. The box is free for the next one at once, also while a slow computer is still saving. */
let adding = Promise.resolve();
function add(input, what) {
  const box = input.id, said = input.value, next = () => addNow(box, said, what);
  S[box] = ''; draw();
  return adding = adding.then(next, next); // One after the other.
}
async function addNow(box, said, what) {
  const before = db.tricks, r = await act('trick/add', what), was = r && before.find((t) => t.id === r.id);
  if (!r) { S[box] = [S[box], said].filter(Boolean).join(', '); draw(); } // Not saved: what you typed comes back.
  else {
    if (was?.status && was.status === T(r.id).status) S.toast = { text: `Already in ${STATUS[was.status]}: ${name(was)}.` };
    else if (was?.status) moved(r.id, was);
    draw();
  }
  if (document.activeElement === document.body) $(box)?.focus(); // Unless you went on to something else.
}
const DO = {
  view(v) {
    if (v !== 'videos') S.sel = null;
    Object.assign(S, { view: v, toast: null, shown: {} });
    look();
  },
  back() { S.shown = {}; if (S.from === 'video') open(S.cur); else S.view = S.from; },
  trick(v) { if (S.view !== 'trick') S.from = S.view; Object.assign(S, { view: 'trick', trick: v, toast: null, shown: {}, into: null, merging: false, sure: false }); },
  tick: (v) => setStatus(v, T(v).status === 'learned' ? 'practicing' : 'learned'),
  star: (v) => setStatus(v, T(v).status === 'practicing' ? '' : 'practicing'),
  plan: (v) => setStatus(v, T(v).status === 'next' ? '' : 'next'),
  drop: (v) => setStatus(v, ''),
  setStatus: (v) => setStatus(S.trick, v),
  setType: (v) => setTrick({ type: v }),
  type(v) { S.type = v; },
  vf(v) { S.vf = v; },
  newType(v) {
    const d = S.view === 'video' ? S.draft : S.bulk;
    d.type = v;
    keepDraft();
    if (!known(d)) S.newType = localStorage.newType = v; // The next new trick is often the same type.
  },
  chip(v) { Object.assign(S.draft, { trick: v, en: name(T(v)), type: null }); keepDraft(); },
  show(v) { const [kind, id] = v.split('|'); S.shown[kind] = id; },
  video(v) { S.home = 'videos'; S.list = S.view === 'videos' ? shownVideos().map((x) => x.photo) : [v]; open(v); S.toast = null; },
  go(v) { const p = S.list[S.list.indexOf(S.cur) + Number(v)]; if (p) open(p); S.toast = null; },
  async hide() { const p = S.cur, r = await act('video/hide', { photos: [p] }); if (r) { S.toast = { text: r.message, undo: { cur: p } }; onward(!!S.draft.trick); } },
  async clear() { const p = S.cur, r = await act('video/clear', { photos: [p] }); if (r) { keepDraft([p]); S.toast = { text: r.message, undo: { cur: p } }; open(p); } },
  show1: (v) => act('video/show', { photos: [v] }),
  library() { openLibrary(); S.view = 'library'; S.toast = null; S.sel = null; },
  retryLibrary() { S.library.failed = false; },
  fromLibrary(v) { S.list = [v]; S.home = 'library'; open(v); S.toast = null; },
  async addVideo(v) { if (await act('video/add', { photo: v, day: S.library.videos.find((x) => x.id === v).day })) DO.fromLibrary(v); },
  select(v) { S.sel = v ? new Set() : null; S.bulk = { by: S.by }; S.toast = null; },
  chooseAll() { for (const v of shownVideos()) S.sel.add(v.photo); },
  saveMany: (kind) => once(async () => {
    const { en, trick, by } = S.bulk;
    if (!en?.trim() && !trick) { problem('Type which trick they are first.'); return $('bn').focus(); }
    const r = await act('video/save', { photos: [...S.sel], kind, en, trick, type: typeOf(S.bulk), ...(by?.trim() && { by }) });
    if (r) keepDraft(S.sel);
    if (r) Object.assign(S, { sel: null, last: r.id, by: by ?? '', toast: { text: r.message, undo: {} } });
  }),
  async hideMany() { const r = await act('video/hide', { photos: [...S.sel] }); if (r) Object.assign(S, { sel: null, toast: { text: r.message, undo: {} } }); },
  async undo() {
    const u = S.toast?.undo;
    if (!u) return;
    if (u.id ? !(await act('trick/update', { id: u.id, status: u.status, was: u.was })) : !(await act('undo'))) return;
    S.toast = null;
    if (u.cur) open(u.cur);
  },
  shut() { S.toast = null; },
  theme: (theme) => act('settings/save', { theme }),
  longest: async (v) => { if (await act('settings/save', { longest: Number(v) })) look(true); },
  album: () => act('settings/save', { album: !options().album }),
  async cloud() {
    if (!await act('settings/save', { cloud: !options().cloud }) || !options().cloud) return;
    ask('/api/cloud', {}).then(async (r) => { update(r.state); await released(); if (S.view === 'settings') draw(); }).catch(() => {}); // Your Mac may ask first, so nothing waits for this.
  },
  showData: () => ask('/api/data/show', {}).catch((e) => problem(e.message)),
  retry() { access = null; return look(true); },
  addFolder: () => ask('/api/folders/add', {}).then((r) => { places = r.places; access = 'authorized'; look(true); }).catch((e) => problem(e.message)),
  removeFolder: (folder) => ask('/api/folders/remove', { folder }).then((r) => { places = r.places; look(true); }).catch((e) => problem(e.message)),
  allow() { S.asked = true; ask('/api/allow', {}).then(() => { looked = 0; look(); }).catch((e) => { problem(e.message); if (isNew()) { S.asked = false; draw(); } }); }, // The button comes back, to try again.
  later() { Object.assign(S, { later: true, view: 'practice' }); },
  photosSettings: () => ask('/api/photos/settings', {}).catch((e) => problem(e.message)),
  merging(v) { Object.assign(S, { merging: !!v, into: null, sure: false }); },
  async merge() { const r = await act('trick/merge', { id: S.trick, into: S.into }); if (r) Object.assign(S, { trick: r.id, merging: false, into: null }); },
  async remove() { if (!S.sure) S.sure = true; else if (await act('trick/delete', { id: S.trick })) S.view = S.from === 'video' ? 'videos' : S.from; },
};

let lastChosen = null, scrolls = {};
function choose(photo, range) {
  const shown = shownVideos().map((v) => v.photo), a = shown.indexOf(lastChosen), b = shown.indexOf(photo);
  if (range && a >= 0) for (const p of shown.slice(Math.min(a, b), Math.max(a, b) + 1)) S.sel.add(p);
  else if (!S.sel.delete(photo)) S.sel.add(photo);
  lastChosen = photo;
}

addEventListener('click', async (e) => {
  const li = e.target.closest('[data-pick]');
  if (li) return picked($(li.parentElement.id.slice(0, -5)), li.dataset.pick);
  for (const i of document.querySelectorAll('[aria-expanded=true]')) if (i !== e.target) closeList(i);
  const b = e.target.closest('[data-a]');
  if (!b || b.disabled) return;
  const { a, v } = b.dataset;
  if (a === 'slow') {
    const video = (players.get('watch' + v) ?? players.get('loop' + v))?.querySelector('video');
    video.playbackRate = video.defaultPlaybackRate = video.playbackRate < 1 ? 1 : 0.5;
    return slowLabel(b, video);
  }
  if (a === 'tutorial') {
    const f = document.createElement('iframe');
    Object.assign(f, { src: `https://www.youtube-nocookie.com/embed/${v}?autoplay=1&rel=0&playsinline=1`, allow: 'autoplay; fullscreen; encrypted-media', allowFullscreen: true, title: 'Tutorial', referrerPolicy: 'strict-origin-when-cross-origin' });
    return $('tutorial').replaceChildren(f);
  }
  await flush();
  if (a === 'save') return save(v);
  const was = S.view;
  scrolls[was] = scrollY;
  if (a === 'choose') choose(v, e.shiftKey); else await DO[a](v);
  draw();
  // Coming back to a list returns to the same place in it.
  if (S.view !== was || a === 'view') scrollTo(0, (a === 'view' && was !== 'video') || a === 'library' || ['video', 'trick'].includes(S.view) ? 0 : scrolls[S.view] ?? 0);
  // Back to the name box, so typing and Return keep working. Someone using Tab stays on the type buttons.
  if (a !== 'newType' || e.detail) (S.view === 'video' ? $('tn') : a === 'newType' ? $('bn') : null)?.focus({ preventScroll: true });
  if (a === 'merging' && v) $('mg').focus();
});
// Keeps the text box focused while a suggestion is clicked, and stops shift-click from selecting text.
addEventListener('mousedown', (e) => { if (e.target.closest('[data-pick]') || (e.shiftKey && e.target.closest('[data-a=choose]'))) e.preventDefault(); });

addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = e.target.querySelector('input'), said = input.value.trim(), link = /https?:\/\/\S+/.exec(said)?.[0] ?? '', en = said.replace(link, '').trim();
  if (!said) return; // Also after a second Return: the box is empty by then.
  if (link && !en && !youtube(link)) { problem('Type a name in front of the link.'); return input.focus(); }
  await add(input, { en, link, type: guessType(en), status: e.target.dataset.to });
});

addEventListener('input', (e) => {
  const t = e.target, { d, x } = t.dataset;
  if (t.closest('.form')) queueMicrotask(keepDraft);
  if (t.role === 'combobox') {
    const to = target(t.id);
    if (WHO[t.id]) Object.assign(WHO[t.id](), { by: t.value, carried: false });
    if (to) { to.en = t.value; to.trick = null; retype(to); }
    if (t.form?.dataset.to != null) S[t.id] = t.value;
    if (t.id === 'mg') S.into = null;
    suggest(t);
  } else if (d) S.draft[d] = t.value;
  else if (x) {
    T(S.trick)[x] = t.value;
    typed.set(S.trick, { ...typed.get(S.trick), [x]: t.value });
    clearTimeout(typedTimer); typedTimer = setTimeout(flush, 500);
    if (x === 'link') { $('go').hidden = !safeLink(t.value); $('go').href = safeLink(t.value); }
  } else if (t.id === 'jump') { clearTimeout(jumpTimer); jumpTimer = setTimeout(jump, 700); }
  else if (t.id === 'q') { S.q = t.value; $('results').innerHTML = trickList(); }
  else if (t.id === 'vq') { S.vq = t.value; $('results').innerHTML = videoGrid(); }
});

addEventListener('change', async (e) => {
  if (e.target.id === 'xl') { await flush(); return draw(); } // Shows the tutorial for a new link.
  if (e.target.id === 'jump') jump();
});

/** Shows the videos from the day in the date box. Leaves the box itself alone, so typing can go on. */
let jumpTimer;
function jump() {
  clearTimeout(jumpTimer);
  const box = $('jump'), day = box?.value;
  if (!box || box.validity.badInput || (day && !/^[12]\d{3}-/.test(day)) || day === (S.library.day || db.today)) return; // Nothing new, or half a year.
  openLibrary(day);
  $('library').innerHTML = ''; $('tail').innerHTML = libraryTail();
  scrollTo(0, 0);
  loadLibrary();
}

addEventListener('keydown', (e) => {
  if (e.isComposing || e.keyCode === 229) return; // Still choosing Chinese characters.
  const t = e.target;
  if (t.role === 'combobox' && !$(t.id + '-list').hidden) {
    const items = [...$(t.id + '-list').children], on = items.findIndex((i) => i.ariaSelected === 'true');
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = (on + (e.key === 'ArrowDown' ? 1 : on < 0 ? 0 : -1) + items.length) % items.length;
      items.forEach((i, k) => i.setAttribute('aria-selected', k === n));
      return t.setAttribute('aria-activedescendant', items[n].id);
    }
    if (e.key === 'Escape') { e.preventDefault(); return closeList(t); }
    if (e.key === 'Enter' && on >= 0 && !e.metaKey && !e.ctrlKey) { e.preventDefault(); return picked(t, items[on].dataset.pick); }
    if (e.key === 'Tab') closeList(t);
  }
  if (S.view !== 'video' || e.repeat || document.fullscreenElement) return;
  const usual = db.videos.find((v) => v.photo === S.cur)?.kind ?? 'how';
  if (e.key === 'Escape') { e.preventDefault(); DO.view(S.home); draw(); scrollTo(0, scrolls[S.home] ?? 0); }
  else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); save(usual === 'how' ? 'me' : 'how'); }
  else if (e.key === 'Enter' && t.closest('.form') && t.tagName === 'INPUT') { e.preventDefault(); save(usual); }
});

addEventListener('focus', () => { look(); });
addEventListener('pagehide', () => { flush(); });
window.finish = flush; // The app waits for this before it quits.
window.openSettings = () => document.querySelector('nav [data-v=settings]').click(); // "Settings…" in the Mac app's menu, Ctrl and comma on Windows.

/* ---------- Start ---------- */
try {
  const s = await ask('/api/state');
  access = s.photos; places = s.places ?? null; update(s);
  if (!db.videos.some((v) => v.trick) && !db.tricks.some((t) => t.status)) S.view = 'videos'; // Nothing to work on yet. Also shows the first screen.
  draw(); look();
  if (db.restored) problem('Your data was missing or damaged, so Diabord brought back its newest good copy. Check your last few changes.');
} catch (e) { problem('Diabord couldn’t load: ' + e.message); }
