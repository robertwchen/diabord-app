// Diabord's rules about names, lists and searching. Nothing here draws, saves or asks anything, so a test can try all of it.
// The iPhone app has the same rules in ios/Diabord/Rules.swift. Both must pass every case in test/rules.json.
// book is what the server's state() gives: { today, tricks: the last moved first, videos: the newest first }.

export const TYPES = ['1D', '2D', '3D', 'Vertax'];
export const KIND = { how: 'Taught to me', me: 'Me' };

export const words = (s) => s.toLowerCase().split(/\s+/).filter(Boolean);

/* ---------- Dates ---------- */

const formats = {}; // Making one of these is slow, and with thousands of videos dates are written thousands of times.
export const date = (day, o) => (formats[JSON.stringify(o)] ??= new Intl.DateTimeFormat('en-US', o)).format(new Date(day + 'T12:00'));
/** "Oct 10", with the year if it is another one. */
export const short = (book, day) => date(day, { month: 'short', day: 'numeric', ...(day.slice(0, 4) !== book.today.slice(0, 4) && { year: 'numeric' }) });

/* ---------- Tricks ---------- */

/** Its videos, newest first. */
export const clips = (book, t, kind) => book.videos.filter((v) => v.trick === t.id && (!kind || v.kind === kind));

/** Its English name, else its Chinese one, else who taught it. */
export function name(book, t) {
  if (t.en || t.zh) return t.en || t.zh;
  const by = clips(book, t).find((v) => v.by)?.by;
  return by ? `${by}’s trick` : 'No name yet';
}

/** The trick with exactly this name, in small or capital letters. A Chinese name counts only when one trick has it. */
export function named(tricks, said) {
  const s = (said ?? '').trim().toLowerCase();
  if (!s) return undefined;
  const zh = tricks.filter((t) => t.zh.toLowerCase() === s);
  return tricks.find((t) => t.en.toLowerCase() === s) ?? (zh.length === 1 ? zh[0] : undefined);
}

/** The type a name says it is, if it does. */
export const guessType = (s) => (/vertax|直立/i.test(s) ? 'Vertax' : /\b3d(ia)?\b|三鈴/i.test(s) ? '3D' : /\b2d(ia)?\b|雙鈴|2 diabolo/i.test(s) ? '2D' : /\b1d(ia)?\b|單鈴/i.test(s) ? '1D' : undefined);

/** The YouTube video a link points to. */
export const youtube = (link) => /^https:\/\/(?:(?:www\.|m\.)?youtube\.com\/(?:watch\?(?:[^#]*&)?v=|shorts\/)|youtu\.be\/)([\w-]{11})(?![\w-])/.exec(link)?.[1];

/** The trick that has this YouTube video already. */
export const linked = (tricks, link) => { const id = youtube(link); return id && tricks.find((t) => youtube(t.link) === id); };

/** What is typed in an "Add a trick" box: a name, a link, or both. */
export function nameAndLink(said) {
  const link = /https?:\/\/\S+/.exec(said)?.[0] ?? '';
  return { en: said.replace(link, ' ').trim().replace(/\s+/g, ' '), link };
}

/** One of your lists in its own order. Learned has the newest first. */
export function list(book, status) {
  const l = book.tricks.filter((t) => t.status === status);
  return status === 'learned' ? l.sort((a, b) => (a.learned_on < b.learned_on ? 1 : a.learned_on > b.learned_on ? -1 : 0)) : l.sort((a, b) => a.place - b.place);
}

/** Tricks for the page Tricks: [{ title, learned, of, tricks }]. Learned ones have their own page, so they are only counted here, until you search. */
export function sets(book, search = '', type = '') {
  const w = words(search), all = book.tricks.filter((t) => t.listed && (!type || t.type === type));
  const found = all.filter((t) => {
    if (!w.length) return t.status !== 'learned';
    const text = [name(book, t), t.zh, t.note, t.series, t.type, ...clips(book, t).flatMap((v) => [v.by, v.note])].join(' ').toLowerCase();
    return w.every((x) => text.includes(x));
  });
  const YOURS = 'Your tricks', title = (t) => t.series || YOURS, order = (g) => (g === YOURS ? '0' : g.startsWith('Series') ? '1' + g : '2' + g);
  const every = Map.groupBy(all, title), shown = Map.groupBy(found, title);
  return [...(w.length ? shown : every).keys()].sort((a, b) => (order(a) < order(b) ? -1 : 1)).map((g) => ({
    title: g, learned: every.get(g).filter((t) => t.status === 'learned').length, of: every.get(g).length,
    tricks: (shown.get(g) ?? []).sort((a, b) => (!a.series ? 0 : a.id < b.id ? -1 : 1)),
  }));
}

/* ---------- While you type ---------- */

/** Tricks that fit what is typed. The ones that start with it and the ones on your lists come first.
    except: a trick to leave out. listed: leaves out the ones that are only the name of a video of yourself. */
export function suggest(book, said, { except, listed } = {}) {
  const w = words(said), rank = (t) => (t.en.toLowerCase().startsWith(w[0]) ? 0 : 1) + (t.status ? 0 : 2);
  if (!w.length) return [];
  return book.tricks.filter((t) => (t.en || t.zh) && t.id !== except && (t.listed || !listed) && w.every((x) => `${t.en} ${t.zh}`.toLowerCase().includes(x))).sort((a, b) => rank(a) - rank(b));
}

/** People named before that fit what is typed, most used first. The same name in other capitals counts as one. */
export function people(book, said) {
  const s = said.trim().toLowerCase(), all = Map.groupBy(book.videos.map((v) => v.by.trim()).filter(Boolean), (n) => n.toLowerCase());
  return [...all].filter(([k]) => k !== s && k.includes(s))
    .sort(([a, x], [b, y]) => b.startsWith(s) - a.startsWith(s) || y.length - x.length || (a < b ? -1 : 1))
    .map(([k, l]) => l.find((n) => n !== k) ?? l[0]);
}

/* ---------- Videos ---------- */

/** Whether the finder should look at a video. Longer ones can still be added by hand, and shorter ones are accidental taps. */
export const wanted = ({ longest, earlier }, v) => v.seconds >= 1.5 && v.seconds <= (earlier && v.day < earlier.before ? Math.max(longest, earlier.longest) : longest);

const near = (a, b) => Math.abs(Date.parse(a.at) - Date.parse(b.at)) < 30 * 60e3; // Filmed in the same session.

/** How many of these videos, newest first, to look at together. A session is judged as a whole, so it isn't cut in two. */
export function together(videos, least = 30, most = 90) {
  let n = Math.min(least, videos.length);
  while (n > 0 && n < Math.min(most, videos.length) && near(videos[n], videos[n - 1])) n++;
  return n;
}

/** What to make of the finder's scores, 0 to 1: "sure", "maybe" or null. See finder/model.json for how often this is right.
    known: videos that show a diabolo. Whatever was filmed in the same session as one of those is a maybe. */
export function judge(videos, scores, known) {
  const sure = known.concat(videos.filter((_, n) => scores[n] >= 0.5));
  return videos.map((v, n) => (scores[n] >= 0.5 ? 'sure' : scores[n] >= 0.1 || sure.some((s) => near(s, v)) ? 'maybe' : null));
}

/** Videos that match the search box and the filter: all, name (no name yet), how, me, or maybe (the finder wasn't sure). */
export function findVideos(book, search = '', filter = 'all') {
  const w = words(search.replaceAll(',', ' ')), tricks = new Map(book.tricks.map((t) => [t.id, t]));
  return book.videos.filter((v) => {
    if (v.hidden || (filter === 'maybe') !== !v.sure) return false;
    if ((filter === 'name' && v.trick) || (KIND[filter] && v.kind !== filter)) return false;
    if (!w.length) return true;
    const t = tricks.get(v.trick), day = date(v.day, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
    const text = [t ? `${name(book, t)} ${t.zh} ${t.type} ${t.note}` : 'no name yet', v.by, v.note, KIND[v.kind], day, short(book, v.day)].join(' ').toLowerCase().replaceAll(',', '');
    // A lone number is a day, so "Oct 2" doesn't find Oct 20, or every 2D trick in October. 2026-10 is a month.
    return w.every((x) => (/^\d{4}-\d\d/.test(x) ? v.day.startsWith(x) : /^\d{1,2}$/.test(x) ? new RegExp(`(^|[^\\p{L}\\d])${x}([^\\p{L}\\d]|$)`, 'u').test(text) : text.includes(x)));
  });
}
