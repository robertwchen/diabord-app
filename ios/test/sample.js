// Makes a small data file the way the Mac app does, and the copy for the iPhone from it.
import { execFileSync } from 'node:child_process';
import { openStore } from '../../server/db.js';

const s = openStore(process.env.DIABORD_DATA);
s.addVideo({ id: 'A/L0/001', day: '2026-12-20', at: '2026-12-20T18:00:00Z', seconds: 9.02, width: 1080, height: 1920 }, true);
s.addVideo({ id: 'B/L0/001', day: '2026-12-20', at: '2026-12-20T18:05:00Z', seconds: 4, width: 1080, height: 1920 }, false);
s.act('video/save', { photos: ['A/L0/001'], kind: 'how', en: 'Elevator', by: '小美', note: 'Tilt first', type: '3D' });
s.act('trick/update', { id: 'D4', status: 'practicing' });
s.close();
execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', new URL('../copy-for-iphone.js', import.meta.url).pathname]);
