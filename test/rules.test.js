// The cases in test/rules.json, on the rules the Mac and Windows app uses. The iPhone app passes the same ones: ios/test/cases.swift.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { BadRequest, openStore } from '../server/db.js';
import * as rules from '../public/rules.js';

const { cases } = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'rules.json'), 'utf8'));
const time = (on) => new Date(on.replace(' ', 'T')).toISOString();
const soon = () => new Promise((r) => setTimeout(r, 2)); // So no two moves have the same time.

for (const c of cases) test(c.case, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'diabord-rules-')), store = openStore(dir), state = () => store.state();
  const say = (t) => (t ? (t.own ? rules.name(state(), t) : t.id) : null), says = (l) => l.map(say);
  const id = (who) => { const t = state().tricks.find((x) => say(x) === who); assert.ok(t, `there is no trick “${who}”`); return t.id; };
  const fields = (all, want) => Object.fromEntries(Object.keys(want).map((k) => [k, all[k]]));

  const steps = {
    film: (s) => store.addVideo({ id: s.film, day: s.on.slice(0, 10), at: time(s.on), seconds: s.seconds ?? 9, width: 1080, height: 1920 }, s.sure ?? true),
    save({ save: photos, kind, name: en, by = '', note = '', type = rules.named(state().tricks, en)?.type }) { // As the page sends it.
      return store.act('video/save', { photos, kind, en, type, ...(photos.length === 1 ? { by, note } : by && { by }) });
    },
    add({ add, to }) { const { en, link } = rules.nameAndLink(add); return store.act('trick/add', { en, link, type: rules.guessType(en) ?? '2D', status: to }); },
    move: ({ move, to }) => store.act('trick/update', { id: id(move), status: to }),
    drag: ({ drag, to, before }) => store.act('trick/move', { id: id(drag), status: to, before: before && id(before) }),
    edit: ({ edit, ...what }) => store.act('trick/update', { id: id(edit), ...what }),
    merge: ({ merge, into }) => store.act('trick/merge', { id: id(merge), into: id(into) }),
    delete: (s) => store.act('trick/delete', { id: id(s.delete) }),
    clear: ({ clear }) => store.act('video/clear', { photos: clear }),
    hide: ({ hide }) => store.act('video/hide', { photos: hide }),
    show: ({ show }) => store.act('video/show', { photos: show }),
    undo: () => store.act('undo'),
  };
  const looks = {
    type: (q) => rules.guessType(q.type) ?? null,
    youtube: (q) => rules.youtube(q.youtube) ?? null,
    typed: (q) => { const { en, link } = rules.nameAndLink(q.typed); return [en, link]; },
    named: (q) => say(rules.named(state().tricks, q.named)),
    list: (q) => says(rules.list(state(), q.list)),
    trick: (q) => { const t = state().tricks.find((x) => x.id === id(q.trick)); return fields({ ...t, learned: t.learned_on === state().today }, q.is); },
    video: (q) => { const v = state().videos.find((x) => x.photo === q.video); return fields({ ...v, trick: say(state().tricks.find((t) => t.id === v.trick)) }, q.is); },
    suggest: (q) => says(rules.suggest(state(), q.suggest, { listed: q.listed, except: q.except && id(q.except) })),
    people: (q) => rules.people(state(), q.people),
    find: (q) => rules.findVideos(state(), q.find, q.in).map((v) => v.photo),
    tricks: (q) => rules.sets(state(), q.tricks, q.type).map((s) => (q.titles ? s.title : [s.title, s.learned, s.of, says(s.tricks)])),
    together: (q) => rules.together(q.together.map((on) => ({ at: time(on) })), q.least, q.most),
    judge: (q) => rules.judge(q.judge.map(([on]) => ({ at: time(on) })), q.judge.map(([, score]) => score), store.sureTimes().map((at) => ({ at }))),
    wanted: (q) => rules.wanted({ longest: q.longest, earlier: q.before ? { before: q.before, longest: q.earlier } : null }, { seconds: q.wanted, day: q.filmed ?? '2026-12-20' }),
  };
  const kind = (o, all) => { const k = Object.keys(o)[0]; assert.ok(Object.hasOwn(all, k), `unknown: ${JSON.stringify(o)}`); return all[k]; };

  try {
    for (const s of c.do ?? []) {
      const was = state(), what = JSON.stringify(s), step = kind(s, steps);
      if (s.refused) { assert.throws(() => step(s), BadRequest, what); assert.deepEqual(state(), was, what); continue; }
      const r = step(s);
      if (s.says) assert.equal(r.message.replace(/\.$/, ''), s.says, what);
      await soon();
    }
    for (const q of c.see) assert.deepEqual(kind(q, looks)(q), q.is, JSON.stringify(q));
  } finally { store.close(); fs.rmSync(dir, { recursive: true }); }
});
