// Writes your tricks and video names to one file for the iPhone app: npm run phone. Only reads your data, and never puts a video in the file.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { pathToFileURL } from 'node:url';
import { DATA } from '../server/db.js';

/** Everything the iPhone app needs, from a data file. */
export function copyForPhone(file, made = new Date()) {
  const db = new DatabaseSync(file, { readOnly: true }), yes = (o, ...keys) => { for (const k of keys) o[k] = !!o[k]; return { ...o, mac: true }; };
  try {
    return {
      diabord: 1,
      made: made.toISOString().slice(0, 19) + 'Z',
      tricks: db.prepare('SELECT id, en, zh, type, series, importance, status, learned_on, note, link, own, moved_at, added, place FROM trick ORDER BY rowid').all().map((t) => yes(t, 'own', 'added')),
      videos: db.prepare('SELECT photo AS id, day, at, seconds, width, height, sure, hidden, trick, kind, by_whom AS "by", note FROM video ORDER BY at').all().map((v) => yes(v, 'sure', 'hidden')),
      settings: JSON.parse(db.prepare("SELECT value FROM meta WHERE key = 'settings'").get()?.value ?? 'null'),
    };
  } finally { db.close(); }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const to = path.join(DATA, 'Diabord for iPhone.diabord'), copy = copyForPhone(path.join(DATA, 'diabord.db'));
  fs.writeFileSync(to, JSON.stringify(copy), { mode: 0o600 });
  console.log(`Wrote ${to}\n${copy.tricks.length} tricks and ${copy.videos.filter((v) => !v.hidden).length} videos (names and dates only). Send it to your iPhone with AirDrop and open it with Diabord.`);
  if (process.argv.includes('--show')) execFile('/usr/bin/open', ['-R', to]);
}
