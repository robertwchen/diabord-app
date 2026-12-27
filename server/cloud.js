// Keeps a second copy of the data in iCloud Drive, for when something happens to this Mac. Only when it is turned on in Settings.
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { copies, spare, when } from './db.js';

/** iCloud Drive on this Mac. None when the data is in a folder of its own, so made-up data from a test never gets there. */
export const DRIVE = process.env.DIABORD_CLOUD ?? (process.platform === 'darwin' && !process.env.DIABORD_DATA ? path.join(os.homedir(), 'Library/Mobile Documents/com~apple~CloudDocs') : null);

const HELP = `These are copies of what you typed in Diabord: tricks, people, notes and dates. Your videos are not in here. They are in Photos.

To get everything back, on this Mac or a new one:

1. Get Diabord from https://github.com/robertwchen/diabord-app, open it once and quit it.
2. In Finder, choose Go, Go to Folder, and paste this: ~/Library/Application Support/Diabord/data
3. If there is a file called diabord.db, rename it to old.db.
4. Copy the newest file from here to that folder, and rename the copy to diabord.db.
5. Open Diabord.
`;

/** Nothing here makes anyone wait: iCloud Drive can be slow, and macOS may stop at a question first. */
export function connectCloud(dir, drive, on) {
  const to = path.join(drive, 'Diabord');
  let last = null, trouble = '', running = Promise.resolve();

  async function copy() {
    if (!on()) return;
    const newest = copies(dir).at(-1);
    if (!newest) return;
    const name = path.basename(newest), next = path.join(to, 'next.tmp'); // Gets its real name last, so a copy that was cut short is never used.
    await fs.access(drive); // iCloud Drive itself is never made here: without it, this would be an ordinary folder that goes nowhere.
    await fs.mkdir(to, { recursive: true });
    const there = await fs.readdir(to);
    if (!there.includes(name)) {
      await fs.copyFile(newest, next);
      if (!(await fs.readFile(next)).equals(await fs.readFile(newest))) throw new Error('the copy could not be read back');
      await fs.rename(next, path.join(to, name));
    }
    last = when(name);
    if (!there.includes('How to get it back.txt')) await fs.writeFile(path.join(to, 'How to get it back.txt'), HELP);
    for (const f of spare([...new Set([...there, name])], 10, 30)) await fs.rm(path.join(to, f));
  }

  return {
    /** Copies the newest backup, if it isn't there yet. Never fails: what went wrong is in state(). */
    copy: () => (running = running.then(copy).then(() => { trouble = ''; }, (e) => {
      trouble = { ENOENT: 'off', EPERM: 'denied', EACCES: 'denied' }[e.code] ?? 'failed';
      console.error('iCloud Drive:', e.message);
    })),
    state: () => ({ last, trouble }),
  };
}
