// All of Diabord's data: one SQLite file. Videos stay in Apple Photos, or in your folders on Windows; only their IDs, dates and sizes are kept here.
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Windows, where videos come from folders. DIABORD_ON=windows tries that version on a Mac, and DIABORD_ON=mac the other way around. */
export const PC = (process.env.DIABORD_ON ?? (process.platform === 'win32' ? 'windows' : 'mac')) === 'windows';
/** Where Diabord keeps everything. Tests use a folder of their own. */
export const DATA = process.env.DIABORD_DATA ?? (process.platform === 'win32' ? path.join(process.env.APPDATA, 'Diabord', 'data') : path.join(os.homedir(), 'Library/Application Support/Diabord/data'));
const LIBRARY = JSON.parse(fs.readFileSync(new URL('./library.json', import.meta.url)));
export const TYPES = ['1D', '2D', '3D', 'Vertax'];
export const STATUSES = ['', 'next', 'practicing', 'learned']; // From not started to done.
const LISTS = ['next', 'practicing']; // The two lists you put in your own order.
const KINDS = ['how', 'me'];
export const THEMES = ['auto', 'light', 'dark'];
export const LENGTHS = [120, 360, 600]; // Seconds. The longest new video to look at.
/** What a new user starts with. cloud: also keep a copy in iCloud Drive. earlier: another limit for videos filmed before a day, as { before, longest }. whole: look through all of Photos, not only the last 90 days. */
const SETTINGS = { theme: 'auto', longest: 120, album: false, cloud: false, earlier: null, whole: true };
const VERSION = 1; // Of the data. Goes up when an older Diabord could no longer read it.

export class BadRequest extends Error {}
const need = (ok, why) => { if (!ok) throw new BadRequest(why); };
const text = (v, max = 5000) => {
  if (v == null) return '';
  need(typeof v === 'string' && v.length <= max, 'text is too long or not text');
  return v.trim();
};
const oneOf = (v, list, what) => { need(list.includes(v), `unknown ${what}`); return v; };

export function today() {
  const d = new Date();
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
}

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS trick (
    id TEXT PRIMARY KEY, en TEXT NOT NULL DEFAULT '', zh TEXT NOT NULL DEFAULT '', type TEXT NOT NULL,
    series TEXT NOT NULL DEFAULT '', importance TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT '',
    learned_on TEXT, note TEXT NOT NULL DEFAULT '', link TEXT NOT NULL DEFAULT '',
    own INTEGER NOT NULL DEFAULT 1, moved_at TEXT NOT NULL DEFAULT '',
    added INTEGER NOT NULL DEFAULT 0, -- added = 1: put in Tricks by hand, not made by naming a video.
    place REAL); -- Where it is in Working on or Up next, lowest first.
  -- Every diabolo video. trick is empty until it is named. sure = 0 means the finder was not certain.
  CREATE TABLE IF NOT EXISTS video (
    photo TEXT PRIMARY KEY, day TEXT NOT NULL, at TEXT NOT NULL, seconds REAL NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL,
    sure INTEGER NOT NULL DEFAULT 1, hidden INTEGER NOT NULL DEFAULT 0,
    trick TEXT REFERENCES trick(id), kind TEXT CHECK (kind IN ('how','me')),
    by_whom TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', in_album INTEGER NOT NULL DEFAULT 0,
    shared TEXT NOT NULL DEFAULT '', -- Apple's ID for it that is the same on every device. photo is good on this Mac only.
    CHECK ((trick IS NULL) = (kind IS NULL)));
  CREATE INDEX IF NOT EXISTS video_trick ON video(trick);
  -- Videos the finder has already looked at, so it never looks twice.
  CREATE TABLE IF NOT EXISTS checked (photo TEXT PRIMARY KEY);
  CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);`;

/** A copy of the data is named after its day and time. Older ones have no time, and come first on their day. */
const COPY = /^diabord-(\d{4}-\d\d-\d\d)(?:-(\d{6}))?\.db$/;
const inOrder = (names) => names.filter((f) => COPY.test(f)).map((f) => f.slice(0, -3)).sort().map((f) => f + '.db');
/** Every copy next to the data, oldest first. */
export function copies(dir) {
  const d = path.join(dir, 'backups');
  return fs.existsSync(d) ? inOrder(fs.readdirSync(d)).map((f) => path.join(d, f)) : [];
}

/** When a copy was made, as "2026-12-26 18:05", or null. */
export function when(file) {
  const [, day, time] = COPY.exec(path.basename(file)) ?? [];
  return day ? `${day} ${time ? `${time.slice(0, 2)}:${time.slice(2, 4)}` : '12:00'}` : null;
}
/** Which copies in a folder can go: all but the newest ones, and the last one of each day for some days. Never names any other file. */
export function spare(names, newest, days) {
  const list = inOrder(names), last = new Map(list.map((f) => [COPY.exec(f)[1], f]));
  const keep = new Set([...list.slice(-newest), ...[...last.values()].slice(-days)]);
  return list.filter((f) => !keep.has(f));
}

/** Whether a data file can be read in full. Throws when that can't be told, for example because the disk is full. */
function healthy(file) {
  let db;
  try {
    db = new DatabaseSync(file);
    return db.prepare('PRAGMA quick_check').get().quick_check === 'ok' && !!db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'trick'").get();
  } catch (e) {
    if (e.errcode === 11 || e.errcode === 26) return false; // Damaged, or not a database.
    throw e;
  } finally { db?.close(); }
}

/** If the data is missing or damaged, brings back the newest good copy. The damaged file is kept next to it, never deleted. */
function rescue(dir, file) {
  const list = copies(dir).reverse();
  if (!list.length || (fs.existsSync(file) && healthy(file))) return null;
  for (const copy of list) {
    const next = file + '.new';
    fs.copyFileSync(copy, next);
    if (!healthy(next)) { fs.rmSync(next); continue; }
    const aside = path.join(dir, `damaged-${Date.now()}.db`);
    for (const end of ['', '-wal', '-shm']) if (fs.existsSync(file + end)) fs.renameSync(file + end, aside + end);
    fs.renameSync(next, file);
    return path.basename(copy);
  }
  return null;
}

/** Diabord used to keep its data next to its code. The first time after that, this copies all of it to the new place and compares every file.
    The old folder is only read. If anything goes wrong Diabord doesn't open, rather than opening empty. */
export function bringData(from, to) {
  if (fs.existsSync(to) || !fs.existsSync(from)) return false;
  const next = to + '.new'; // Gets its real name last, so a copy that was cut short is never used.
  fs.rmSync(next, { recursive: true, force: true });
  fs.mkdirSync(next, { recursive: true, mode: 0o700 });
  fs.cpSync(from, next, { recursive: true, preserveTimestamps: true });
  for (const f of fs.readdirSync(from, { recursive: true })) {
    if (fs.statSync(path.join(from, f)).isFile() && !fs.readFileSync(path.join(from, f)).equals(fs.readFileSync(path.join(next, f)))) throw new Error(`${f} was not copied right`);
  }
  fs.renameSync(next, to);
  return true;
}

export function openStore(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = path.join(dir, 'diabord.db');
  const restored = rescue(dir, file);
  const db = new DatabaseSync(file);
  const version = db.prepare('PRAGMA user_version').get().user_version;
  if (version > VERSION) { db.close(); throw new Error('Your data comes from a newer Diabord. Get the newest version to open it. Nothing was changed.'); }
  // Every change is on the disk itself before Diabord says "Saved", so a crash or power cut can't undo it.
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA synchronous = FULL; PRAGMA fullfsync = ON; PRAGMA busy_timeout = 3000;');

  const get = (sql, ...a) => db.prepare(sql).get(...a);
  const all = (sql, ...a) => db.prepare(sql).all(...a);
  const run = (sql, ...a) => db.prepare(sql).run(...a);
  const tx = (fn) => {
    db.exec('BEGIN IMMEDIATE');
    try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) {
      try { db.exec('ROLLBACK'); } catch { /* SQLite has already done it, for example when the disk is full. */ }
      throw (e.errcode & 255) === 13 ? new BadRequest(`this ${PC ? 'PC' : 'Mac'}’s disk is full. Make some room and try again`) : e;
    }
  };

  const used = !!get("SELECT 1 FROM sqlite_master WHERE name = 'trick'");

  // Version 1 kept saved videos in "clip" and had Landed and Solid. Keeps a full copy before changing anything.
  if (get("SELECT 1 FROM sqlite_master WHERE name = 'clip'")) {
    const copies = path.join(dir, 'backups');
    fs.mkdirSync(copies, { recursive: true });
    const copy = path.join(copies, 'before-version-2.db');
    if (!fs.existsSync(copy)) run('VACUUM INTO ?', copy);
    tx(() => {
      db.exec('ALTER TABLE trick RENAME COLUMN landed_on TO learned_on');
      db.exec(SCHEMA);
      db.exec(`UPDATE trick SET status = 'learned' WHERE status IN ('landed', 'solid');
        INSERT INTO video (photo, trick, kind, day, at, seconds, width, height, by_whom, note, in_album)
          SELECT photo, trick, kind, day, at, seconds, width, height, by_whom, note, in_album FROM clip;
        DROP TABLE clip; DROP TABLE skipped; DELETE FROM meta WHERE key = 'library';
        DELETE FROM trick WHERE own = 0 AND status = '' AND note = '' AND id NOT IN (SELECT trick FROM video);
        UPDATE trick SET own = 1;`);
    });
  }
  db.exec(SCHEMA);

  if (!get("SELECT 1 FROM pragma_table_info('trick') WHERE name = 'added'")) db.exec('ALTER TABLE trick ADD COLUMN added INTEGER NOT NULL DEFAULT 0');
  if (!get("SELECT 1 FROM pragma_table_info('video') WHERE name = 'shared'")) db.exec("ALTER TABLE video ADD COLUMN shared TEXT NOT NULL DEFAULT ''");
  // Before the lists could be reordered: Working on had the newest first, Up next the oldest first. Keeps exactly that order.
  if (!get("SELECT 1 FROM pragma_table_info('trick') WHERE name = 'place'")) {
    tx(() => {
      db.exec('ALTER TABLE trick ADD COLUMN place REAL');
      const old = (status) => all('SELECT id FROM trick WHERE status = ? ORDER BY moved_at DESC, rowid', status);
      for (const list of [old('practicing'), old('next').reverse()]) list.forEach((t, n) => run('UPDATE trick SET place = ? WHERE id = ?', n + 1, t.id));
    });
  }

  // Data from before there were settings keeps the rules that used to be fixed in the code.
  if (!get("SELECT 1 FROM meta WHERE key = 'settings'")) {
    const kept = used ? { album: true, earlier: { before: '2026-12-18', longest: 360 }, whole: false } : {};
    run("INSERT INTO meta VALUES ('settings', ?)", JSON.stringify({ ...SETTINGS, ...kept }));
  }
  // Settings from before "whole" belong to someone whose older videos were already gone through.
  const settings = () => ({ ...SETTINGS, whole: false, ...JSON.parse(get("SELECT value FROM meta WHERE key = 'settings'").value) });

  // Loaded once, so edits and deletions are never overwritten later.
  if (!get("SELECT 1 FROM meta WHERE key = 'library'")) {
    tx(() => {
      for (const t of LIBRARY) {
        run(`INSERT INTO trick (id, en, zh, type, series, importance, link, own) VALUES (?,?,?,?,?,?,?,0)
          ON CONFLICT(id) DO UPDATE SET series = excluded.series, importance = excluded.importance, own = 0,
            link = CASE link WHEN '' THEN excluded.link ELSE link END`,
          t.id, t.en, t.zh, t.type, t.series, t.importance, t.link);
      }
      run("INSERT INTO meta VALUES ('library', '2')");
    });
  }

  if (version !== VERSION) db.exec(`PRAGMA user_version = ${VERSION}`);

  let copied = -1; // How many changes there had been at the last backup.
  let undo = null; // How to put back the last change to videos.

  const trick = (id) => { const t = get('SELECT * FROM trick WHERE id = ?', String(id)); need(t, 'no such trick'); return t; };
  const video = (photo) => { const v = get('SELECT * FROM video WHERE photo = ?', String(photo)); need(v, 'no such video'); return v; };
  const videos = (list) => {
    need(Array.isArray(list) && list.length && list.length <= 500, 'pick a video first');
    return [...new Set(list)].map(video);
  };

  /** An existing trick with exactly this name. Chinese names count only when one trick has that name. */
  function named(name) {
    const en = get("SELECT * FROM trick WHERE en <> '' AND lower(en) = lower(?)", name);
    if (en || !name) return en;
    const zh = all('SELECT * FROM trick WHERE zh = ?', name);
    return zh.length === 1 ? zh[0] : undefined;
  }

  /** A place in front of the trick `before`, or at the end if that is null. Left out: where new ones go, on top of Working on or at the end of Up next. */
  function placeFor(id, status, before = status === 'practicing' ? undefined : null) {
    const list = all('SELECT id, place FROM trick WHERE status = ? AND id <> ? ORDER BY place, rowid', status, id);
    const at = before === undefined ? 0 : before === null ? list.length : list.findIndex((t) => t.id === before);
    need(at >= 0, 'that list has changed');
    const above = list[at - 1]?.place, below = list[at]?.place;
    if (above == null || below == null) return above != null ? above + 1 : below != null ? below - 1 : 1;
    if (below - above > 1e-6) return (above + below) / 2; // Between the two, so nothing else has to change.
    list.forEach((t, n) => run('UPDATE trick SET place = ? WHERE id = ?', n < at ? n + 1 : n + 2, t.id));
    return at + 1;
  }

  /** Moves a trick to another list. Undo passes what it was, so it gets its old place and the day it was learned back. */
  function setStatus(id, status, was) {
    oneOf(status, STATUSES, 'status');
    if (trick(id).status === status && !was) return;
    const day = text(was?.learned_on, 10), at = text(was?.moved_at, 40);
    need(!day || /^\d{4}-\d\d-\d\d$/.test(day), 'that is not a day');
    need(was?.place == null || Number.isFinite(was.place), 'that is not a place');
    run('UPDATE trick SET status = ?, learned_on = ?, moved_at = ?, place = ? WHERE id = ?', status,
      status === 'learned' ? day || today() : null, was ? at : new Date().toISOString(), LISTS.includes(status) ? was?.place ?? placeFor(id, status) : null, id);
  }

  function create(en, type) {
    const id = 'u-' + randomUUID();
    run('INSERT INTO trick (id, en, type) VALUES (?,?,?)', id, en, oneOf(type, TYPES, 'type'));
    return id;
  }

  /** The trick a form refers to: picked from the list, typed by name, or new. */
  function resolve(b) {
    if (b.trick) return { id: trick(b.trick).id, made: false };
    const en = text(b.en, 200), found = named(en);
    return found ? { id: found.id, made: false } : { id: create(en, b.type), made: true };
  }

  const count = (n) => (n === 1 ? 'Saved' : `Saved ${n} videos`);
  const actions = {
    'trick/add'(b) {
      need(text(b.en, 200) || b.trick, 'type a trick name');
      const { id, made } = resolve(b), link = text(b.link, 2000);
      if (link && (made || !trick(id).link)) run('UPDATE trick SET link = ? WHERE id = ?', link, id);
      run('UPDATE trick SET added = 1 WHERE id = ?', id);
      if (b.status !== '') setStatus(id, b.status ?? 'practicing');
      return { id };
    },
    'trick/update'(b) {
      const { id } = trick(b.id);
      if ('en' in b) run('UPDATE trick SET en = ? WHERE id = ?', text(b.en, 200), id);
      if ('zh' in b) run('UPDATE trick SET zh = ? WHERE id = ?', text(b.zh, 200), id);
      if ('note' in b) run('UPDATE trick SET note = ? WHERE id = ?', text(b.note), id);
      if ('link' in b) run('UPDATE trick SET link = ? WHERE id = ?', text(b.link, 2000), id);
      if ('type' in b) run('UPDATE trick SET type = ? WHERE id = ?', oneOf(b.type, TYPES, 'type'), id);
      if ('status' in b) setStatus(id, b.status, b.was);
    },
    /** Drops a trick somewhere in Working on or Up next: in front of the trick `before`, or at the end. */
    'trick/move'(b) {
      oneOf(b.status, LISTS, 'list');
      const { id } = trick(b.id), place = placeFor(id, b.status, b.before ?? null);
      setStatus(id, b.status);
      run('UPDATE trick SET place = ? WHERE id = ?', place, id);
    },
    'trick/merge'(b) {
      const from = trick(b.id), into = trick(b.into);
      need(from.id !== into.id, 'pick a different trick');
      const further = STATUSES.indexOf(from.status) > STATUSES.indexOf(into.status) ? from : into;
      run('UPDATE video SET trick = ? WHERE trick = ?', into.id, from.id);
      run('UPDATE trick SET zh = ?, status = ?, learned_on = ?, moved_at = ?, place = ?, note = ?, link = ?, added = max(added, ?) WHERE id = ?',
        into.zh || from.zh, further.status, further.learned_on, further.moved_at, further.place,
        [into.note, from.note].filter(Boolean).join('\n'), into.link || from.link, from.added, into.id);
      run('DELETE FROM trick WHERE id = ?', from.id);
      return { id: into.id };
    },
    'trick/delete'(b) {
      const t = trick(b.id);
      need(!get('SELECT 1 FROM video WHERE trick = ? AND hidden = 0', t.id), 'move its videos first');
      run("UPDATE video SET trick = NULL, kind = NULL WHERE trick = ?", t.id); // Only ones that were taken out.
      run('DELETE FROM trick WHERE id = ?', t.id);
    },

    /** Names one or many videos: which trick, who is in it, who taught it, a comment. */
    'video/save'(b) {
      const list = videos(b.photos), kind = oneOf(b.kind, KINDS, 'kind');
      const { id, made } = resolve(b);
      for (const v of list) {
        run('UPDATE video SET trick = ?, kind = ?, by_whom = ?, note = ?, sure = 1, hidden = 0 WHERE photo = ?', id, kind,
          'by' in b ? text(b.by, 200) : v.by_whom, 'note' in b ? text(b.note) : v.note, v.photo);
      }
      const t = trick(id);
      undo = { before: list, made: made ? id : null, was: t };
      if (b.type) run('UPDATE trick SET type = ? WHERE id = ?', oneOf(b.type, TYPES, 'type'), id);
      return { id, message: `${count(list.length)} ${made && kind === 'me' ? 'as' : 'to'} ${made && t.en && kind === 'how' ? 'a new trick, ' : ''}${t.en || t.zh || 'a trick with no name yet'}.` };
    },
    /** Takes the name off again. The video goes back to "To name". */
    'video/clear'(b) {
      const list = videos(b.photos);
      for (const v of list) run("UPDATE video SET trick = NULL, kind = NULL, by_whom = '', note = '' WHERE photo = ?", v.photo);
      undo = { before: list };
      return { message: 'Moved back to “To name”.' };
    },
    /** Leaves videos out of Diabord. Photos is not touched, and the name, teacher and comment come back if the video does. */
    'video/hide'(b) {
      const list = videos(b.photos);
      for (const v of list) run('UPDATE video SET hidden = 1 WHERE photo = ?', v.photo);
      undo = { before: list };
      return { message: `${list.length === 1 ? 'Taken' : `${list.length} videos taken`} out of Diabord. Still in ${PC ? (list.length === 1 ? 'its folder' : 'their folders') : 'Photos'}.` };
    },
    'video/show'(b) { for (const v of videos(b.photos)) run('UPDATE video SET hidden = 0, sure = 1 WHERE photo = ?', v.photo); },
    'settings/save'(b) {
      const next = settings();
      if ('theme' in b) next.theme = oneOf(b.theme, THEMES, 'theme');
      if ('longest' in b) next.longest = oneOf(b.longest, LENGTHS, 'length');
      for (const k of ['album', 'cloud']) if (k in b) next[k] = oneOf(b[k], [true, false], 'choice');
      run("UPDATE meta SET value = ? WHERE key = 'settings'", JSON.stringify(next));
    },
    undo() {
      need(undo, 'nothing to undo');
      for (const v of undo.before) {
        run('UPDATE video SET trick = ?, kind = ?, by_whom = ?, note = ?, sure = ?, hidden = ? WHERE photo = ?',
          v.trick, v.kind, v.by_whom, v.note, v.sure, v.hidden, v.photo);
      }
      if (undo.made) run('DELETE FROM trick WHERE id = ?', undo.made);
      else if (undo.was) run('UPDATE trick SET type = ? WHERE id = ?', undo.was.type, undo.was.id);
      undo = null;
    },
  };

  /** Adds a video from Photos. Does nothing if it is already here. */
  function addVideo(v, sure) {
    run('INSERT OR IGNORE INTO video (photo, day, at, seconds, width, height, sure) VALUES (?,?,?,?,?,?,?)',
      v.id, v.day, v.at, v.seconds, v.width, v.height, sure ? 1 : 0);
  }

  return {
    file,
    state: () => ({
      today: today(),
      // listed = 0: only the name of a video of yourself, so it is left out of Tricks. It joins once someone teaches it to you, or you add, link or work on it.
      tricks: all(`SELECT *, own = 0 OR added OR status <> '' OR note <> '' OR link <> ''
        OR EXISTS (SELECT 1 FROM video WHERE trick = trick.id AND kind = 'how' AND hidden = 0) AS listed FROM trick ORDER BY moved_at DESC, rowid`),
      videos: all(`SELECT photo, iif(hidden, NULL, trick) AS trick, iif(hidden, NULL, kind) AS kind, day, at, seconds, width, height, sure, hidden,
        iif(hidden, '', by_whom) AS "by", iif(hidden, '', note) AS note FROM video ORDER BY at DESC`),
      restored,
      canUndo: !!undo,
      settings: settings(),
      copied: when(copies(dir).at(-1) ?? ''),
    }),
    settings,
    act(name, body) {
      need(Object.hasOwn(actions, name), 'unknown action');
      const before = undo;
      if (name !== 'undo') undo = null;
      try { return tx(() => actions[name](body ?? {})) ?? {}; } catch (e) { undo = before; throw e; }
    },
    addVideo,
    isNew: (photo) => !get('SELECT 1 FROM checked WHERE photo = ? UNION ALL SELECT 1 FROM video WHERE photo = ?', photo, photo),
    /** Saves what the finder thought: [{ video, found, sure }]. */
    checked(results) {
      tx(() => {
        for (const { video: v, found, sure } of results) {
          run('INSERT OR IGNORE INTO checked VALUES (?)', v.id);
          if (found) addVideo(v, sure);
        }
      });
    },
    /** Times of the videos known to show a diabolo. */
    sureTimes: () => all('SELECT at FROM video WHERE sure = 1 AND hidden = 0').map((r) => r.at),
    /** Every video as Photos knows it, taken out ones too. Named ones come first, so they win when Photos has fewer copies of a clip than before. */
    known: () => all('SELECT photo AS id, shared, at, seconds, width, height FROM video ORDER BY hidden, trick IS NULL, photo'),
    share: (ids) => tx(() => { for (const [photo, shared] of Object.entries(ids)) run('UPDATE video SET shared = ? WHERE photo = ?', shared, photo); }),
    /** On another Mac the same videos have other IDs. Gives each its new one, as [[old, new]]. */
    renamed(pairs) {
      tx(() => { for (const [from, to] of pairs) run('UPDATE video SET photo = ? WHERE photo = ?', to, from); });
      undo = null; // It still has the old IDs.
    },
    /** Teaching videos of tricks being worked on that are not in the Photos album yet. */
    forAlbum: () => all(`SELECT photo FROM video JOIN trick ON trick.id = video.trick
      WHERE kind = 'how' AND status = 'practicing' AND in_album = 0 AND hidden = 0`).map((r) => r.photo),
    inAlbum: (photo) => run('UPDATE video SET in_album = 1 WHERE photo = ?', photo),
    /** Copies the data if it changed since the last copy. Keeps the newest 48, and the last one of each of 60 days. */
    backup() {
      const changes = get('SELECT total_changes() AS n').n;
      if (changes === copied) return;
      const to = path.join(dir, 'backups'), next = path.join(to, 'next.db'), last = copies(dir).at(-1);
      fs.mkdirSync(to, { recursive: true });
      fs.rmSync(next, { force: true });
      run('VACUUM INTO ?', next);
      if (!healthy(next)) throw new Error('the backup could not be read back');
      if (last && fs.readFileSync(last).equals(fs.readFileSync(next))) fs.rmSync(next);
      else fs.renameSync(next, path.join(to, `diabord-${today()}-${new Date().toTimeString().slice(0, 8).replaceAll(':', '')}.db`));
      copied = changes;
      for (const f of spare(fs.readdirSync(to), 48, 60)) fs.rmSync(path.join(to, f));
    },
    close: () => db.close(),
  };
}
