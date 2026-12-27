// Clicks through every screen of Diabord with made-up videos and a throwaway data folder: npm run test:ui [folder for screenshots]
// On a Mac in WebKit. On Windows in Edge, the engine inside the Windows app. DIABORD_ON=windows tries the Windows version on a Mac, in Chrome.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { createServer } from '../../server/index.js';
import { PC } from '../../server/db.js';
import { connectPhotos } from '../../server/photos.js';
import { day, fakePhotos, video } from '../fake-photos.js';
import { openChromium } from './chromium.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'diabord-ui-')), shots = process.argv[2], bin = path.join(dir, 'web'), sample = PC ? path.join(import.meta.dirname, '../windows/player.mp4') : path.join(dir, 'sample.mp4');
if (shots) fs.mkdirSync(shots, { recursive: true });
if (!PC) execFileSync('swiftc', ['-o', bin, path.join(import.meta.dirname, 'web.swift')], { stdio: ['ignore', 'ignore', 'inherit'] });
if (!PC) execFileSync(bin, ['sample', sample]);

const days = {};
for (let n = 0; n < 150; n++) days[day(n)] = [0, 1, 2].map((k) => video(`v${n}-${k}`, day(n), `1${5 + k}:10`, n === 3 && k === 0 ? 400 : 5));
const photos = await fakePhotos({ days, sample });
let app;
const start = async (port = 0) => {
  app = createServer({ dir: path.join(dir, 'data'), port, key: app?.key, photos: connectPhotos(photos.link), album: false, albumDelay: 1e6, oldest: day(200), drive: path.join(dir, 'drive'),
    rate: async (f) => f.map(() => 0.01) });
  return app.listen();
};
const port = await start();
for (let n = 0; n < 6; n++) { const { created, ...v } = days[day(n)][0]; app.store.addVideo({ ...v, day: day(n), at: created }, n !== 5); }

/** WebKit in a small window, driven line by line. */
function openWebKit() {
  const p = spawn(bin, [], { stdio: ['pipe', 'pipe', 'ignore'] }), waiting = [];
  createInterface({ input: p.stdout }).on('line', (l) => waiting.shift()(JSON.parse(l)));
  return { send: (o) => new Promise((ok) => { waiting.push(ok); p.stdin.write(JSON.stringify(o) + '\n'); }), close: () => p.stdin.end() };
}
const { send, close: closeBrowser } = PC ? await openChromium(dir) : openWebKit();
const OFF = PC ? 'unavailable' : 'denied'; // How it looks when Diabord can't get at any video.
const TOOLS = `
  const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)], wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (f, what) => { for (let n = 0; n < 100; n++) { const v = f(); if (v) return v; await wait(50); } throw new Error('never happened: ' + (what ?? f)); };
  const settle = async (ms) => { await wait(ms); for (let n = 0; n < 100 && window.saving; n++) await wait(50); }; // On a busy computer a save takes longer.
  const click = async (s) => { (await until(() => $(s), s)).click(); await settle(130); };
  const type = async (s, text) => { const e = await until(() => $(s), s); e.focus(); e.value = text; e.dispatchEvent(new InputEvent('input', { bubbles: true })); await wait(40); };
  const key = async (k, o = {}) => { document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...o })); await settle(160); };
  const text = (s) => $(s)?.textContent.replace(/\\s+/g, ' ').trim() ?? '', saved = async () => (await fetch('/api/state')).json();
  const screen = (v) => click('nav [data-v=' + v + ']');
`;
const js = async (code) => {
  const r = await send({ js: `${TOOLS}\nreturn JSON.stringify((await (async () => { ${code} })()) ?? null)` });
  if (r.error) throw new Error(r.error);
  return JSON.parse(r.value);
};
const load = async (to = port, key = app.key) => {
  await send({ url: `http://127.0.0.1:${to}/open?key=${key}` });
  for (let n = 0; n < 60; n++) { await new Promise((r) => setTimeout(r, 100)); try { if (await js(`return !!$('nav button') && !window.errs`)) break; } catch { /* Still loading. */ } }
  await js(`window.saving = 0; const go = window.fetch; window.fetch = async (...a) => { const save = /^\\/api\\/(settings|trick|video)/.test(a[0]) && a[1]; if (save) saving++; try { return await go(...a); } finally { if (save) setTimeout(() => saving--, 30); } };
    window.errs = []; addEventListener('error', (e) => e.message && errs.push(e.message)); addEventListener('unhandledrejection', (e) => errs.push(String(e.reason)));`);
};
let failed = 0, passed = 0;
async function step(what, fn) {
  try {
    await fn();
    const errs = await js('return window.errs.splice(0)');
    assert.deepEqual(errs, [], 'errors on the page');
    passed++; console.log('✔ ' + what);
  } catch (e) { failed++; console.log(`✖ ${what}\n    ${e.message.replaceAll('\n', '\n    ')}`); if (shots) await send({ shot: path.join(shots, `failed-${failed}.png`) }); }
}
const shot = async (n) => { if (shots) { await js('await wait(350)'); await send({ shot: path.join(shots, n + '.png') }); } };
await load();

await step('Working on starts empty, and a typed trick is added to it', async () => {
  assert.equal(await js(`const v = text('h1'); await screen('practice'); return v`), 'VideosAdd a video', 'it opens on Videos while there is nothing to work on');
  assert.match(await js(`return text('main')`), /Nothing yet/);
  await js(`await type('#nt', 'Genocide'); $('#nt').form.requestSubmit(); await until(() => $('.row'))`);
  assert.deepEqual(await js(`const t = (await saved()).tricks.find((t) => t.en === 'Genocide'); return [t.status, t.listed, $$('.row').length]`), ['practicing', 1, 1]);
  await shot('working-on');
});
await step('ticking moves a trick to Learned, and undo brings it back', async () => {
  await js(`await click('.row .tick')`);
  assert.equal(await js(`return $$('.row').length`), 0);
  await js(`await click('[data-a=undo]')`);
  assert.equal(await js(`return $$('.row').length`), 1);
  await js(`await click('.row .tick'); await screen('learned')`);
  assert.match(await js(`return text('main')`), /Genocide.*learned/);
  await shot('learned');
});
await step('Up next: plan tricks, start one, undo, and take one off', async () => {
  const rows = () => js(`return $$('.row').map((r) => r.querySelector('b').textContent + (r.closest('[data-list=next]') ? '' : ' *'))`);
  await js(`await screen('practice'); for (const n of ['Plan one', 'Plan two']) { await type('#nx', n); $('#nx').form.requestSubmit(); await until(() => $$('.row b').some((b) => b.textContent === n)); await wait(50); }`);
  assert.deepEqual(await rows(), ['Plan one', 'Plan two']);
  assert.equal(await js(`return text('h2.next')`), 'Up next2');
  await shot('up-next');
  await js(`await click('[data-list=next] [data-a=star]')`);
  assert.deepEqual(await rows(), ['Plan one *', 'Plan two']);
  await js(`await click('[data-a=undo]')`);
  assert.deepEqual(await rows(), ['Plan one', 'Plan two']);
  await js(`await click('.end [data-a=drop]')`);
  assert.deepEqual([await rows(), await js(`return text('#toast span')`)], [['Plan two'], 'Taken off Up next: Plan one.']);
  await js(`await type('#nx', 'Plan two'); $('#nx').form.requestSubmit(); await settle(200)`);
  assert.deepEqual([await rows(), await js(`return text('#toast span')`)], [['Plan two'], 'Already in Up next: Plan two.']);
  await js(`await type('#nx', 'plan on'); $('#nx-list li').click(); await settle(200)`);
  assert.deepEqual([await rows(), await js(`return document.activeElement.id`)], [['Plan two', 'Plan one'], 'nx']);
});
const mouse = async (kind, x, y) => { await send({ mouse: kind, x: String(x), y: String(y) }); await new Promise((r) => setTimeout(r, 30)); };
/** Presses on one trick and drags it to a spot, in small steps like a hand would. "to" is a trick, or a point. */
const spot = (n, part = 0.5) => js(`const r = $$('.row').find((r) => r.querySelector('b').textContent === ${JSON.stringify(n)}).getBoundingClientRect(); return [r.left + 120, r.top + r.height * ${part}]`);
const drag = async (from, to, { hold } = {}) => {
  const [x, y] = await spot(from), [tx, ty] = to;
  await mouse('down', x, y);
  for (let n = 1; n <= 8; n++) await mouse('drag', x + ((tx - x) * n) / 8, y + ((ty - y) * n) / 8);
  if (hold) await hold();
  await mouse('up', tx, ty);
  await js('await settle(250)');
};
await step('tricks can be dragged between Working on and Up next, into any order', async () => {
  const lists = () => js(`return ['practicing', 'next'].map((l) => $$('[data-list=' + l + '] .row b').map((b) => b.textContent).join(', '))`);
  /** Waits for it: on a busy computer a save takes a moment. */
  const are = async (want, why) => { let got; for (let n = 0; n < 50; n++) { got = await lists(); if (String(got) === String(want)) break; await js('await wait(100)'); } assert.deepEqual(got, want, why); };
  await js(`for (const n of ['Now one', 'Now two']) { await type('#nt', n); $('#nt').form.requestSubmit(); await until(() => $$('.row b').some((b) => b.textContent === n)); await wait(50); }`);
  await are(['Now two, Now one', 'Plan two, Plan one']);
  await drag('Now two', await spot('Plan two', 0.8), { hold: async () => { await shot('dragging'); assert.equal(await js(`return $$('.ghost').length`), 1); } });
  await are(['Now one', 'Plan two, Now two, Plan one']);
  assert.deepEqual([await lists(), await js(`return [text('#toast span'), text('h1'), $$('.ghost, .lifted, .dragging').length]`)], [['Now one', 'Plan two, Now two, Plan one'], ['Up next: Now two.', 'Working on', 0]]);
  await js(`await click('[data-a=undo]')`);
  await are(['Now two, Now one', 'Plan two, Plan one']);
  await drag('Plan one', await spot('Now two', 0.1));
  await are(['Plan one, Now two, Now one', 'Plan two']);
  await drag('Plan one', await spot('Now one', 0.9));
  await are(['Now two, Now one, Plan one', 'Plan two']);
  await drag('Plan two', await spot('Now two', 0.9));
  await are(['Now two, Plan two, Now one, Plan one', '']);
  assert.match(await js(`return getComputedStyle($('.hint')).display`), /block/);
  const [hx, hy] = await js(`const r = $('.hint').getBoundingClientRect(); return [r.left + 60, r.top + 10]`);
  await drag('Plan two', [hx, hy]); await drag('Plan one', [hx, hy + 60]);
  await are(['Now two, Now one', 'Plan two, Plan one']);
  const before = await js(`return (await saved()).tricks.filter((t) => t.place).map((t) => [t.en, t.status, t.place]).sort()`);
  await drag('Now one', await spot('Plan one', 0.9), { hold: () => js(`await key('Escape')`) });
  assert.deepEqual([await lists(), await js(`return $$('.ghost').length + text('h1')`)], [['Now two, Now one', 'Plan two, Plan one'], '0Working on'], 'Escape puts it back');
  assert.deepEqual(await js(`return (await saved()).tricks.filter((t) => t.place).map((t) => [t.en, t.status, t.place]).sort()`), before);
  await load();
  await are(['Now two, Now one', 'Plan two, Plan one'], 'the order is saved');
});
await step('a plain click still opens a trick, and Up next beside one moves it without dragging', async () => {
  const [x, y] = await spot('Now one');
  await mouse('down', x, y); await mouse('drag', x + 2, y + 1); await mouse('up', x + 2, y + 1);
  assert.equal(await js(`return (await until(() => $('#xn'), 'the trick page')).value`), 'Now one');
  await js(`await click('[data-a=back]'); await click('[data-list=practicing] [data-a=plan]')`);
  assert.deepEqual(await js(`return $$('.list .row').map((r) => r.closest('.list').dataset.list + ' ' + r.querySelector('b').textContent)`), ['practicing Now one', 'next Plan two', 'next Plan one', 'next Now two']);
});
await step('a click counts even if the page is redrawn while the button is down', async () => {
  photos.access = OFF; await load(); await js(`await wait(300)`);
  photos.access = 'authorized';
  const [x, y] = await spot('Now one');
  await mouse('down', x, y);
  await js(`dispatchEvent(new Event('focus')); await wait(400)`); // Diabord looks in Photos again, and has something new to show.
  await mouse('up', x, y);
  assert.equal(await js(`return (await until(() => $('#xn'), 'the trick page')).value`), 'Now one');
  await js(`await click('[data-a=back]')`);
});
await step('dragging near the edge scrolls to a list further down', async () => {
  await js(`const t = (await saved()).tricks.filter((t) => t.series).slice(20, 34); for (const { id } of t) { await fetch('/api/trick/update', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Diabord': '1' }, body: JSON.stringify({ id, status: 'practicing' }) }); }`);
  await load();
  const [x, y] = await spot('Now one', 0.5).then(() => js(`const r = $('.row').getBoundingClientRect(); return [r.left + 120, r.top + 30]`)), first = await js(`return text('.row b')`);
  await mouse('down', x, y); await mouse('drag', x, y + 40); await mouse('drag', x, 810);
  await js(`await until(() => scrollY + innerHeight >= document.documentElement.scrollHeight - 2 && $('[data-list=next] .lifted'), 'scrolled to the end')`);
  await shot('dragging-far');
  await mouse('up', x, 810); await js('await wait(250)');
  assert.equal(await js(`return $$('[data-list=next] .row b').at(-1).textContent`), first);
  await js(`for (const t of (await saved()).tricks.filter((t) => ['next', 'practicing'].includes(t.status) && !t.en.startsWith('Plan'))) await fetch('/api/trick/update', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Diabord': '1' }, body: JSON.stringify({ id: t.id, status: '' }) });`);
  await load();
});
await step('Up next can be set in Tricks and on a trick page', async () => {
  await js(`await screen('tricks'); await click('[data-a=plan][data-v=A2]'); await wait(200)`);
  assert.deepEqual(await js(`return [(await saved()).tricks.find((t) => t.id === 'A2').status, text('[data-a=plan][data-v=A2]'), getComputedStyle($('[data-a=plan][data-v=A2]')).opacity]`), ['next', 'Up next ✓', '1']);
  await shot('up-next-in-tricks');
  await js(`await click('[data-a=plan][data-v=A2]'); await click('.lib [data-a=trick][data-v=A2]'); await click('[data-a=setStatus][data-v=next]')`);
  assert.deepEqual(await js(`return [(await saved()).tricks.find((t) => t.id === 'A2').status, text('[data-a=setStatus][aria-pressed=true]')]`), ['next', 'Up next']);
  await js(`await click('[data-a=setStatus][data-v=""]'); await screen('practice'); await click('.end [data-a=drop]'); await click('.end [data-a=drop]')`);
  assert.deepEqual(await js(`return $$('.row').length`), 0);
});
await step('Tricks searches English and Chinese, filters by type and stars', async () => {
  await js(`await screen('tricks'); await type('#q', '雙鈴')`);
  const zh = (await js(`return (await saved()).tricks.find((t) => t.zh && t.id === 'A1').zh`));
  assert.ok(await js(`await type('#q', ${JSON.stringify(zh)}); return $$('.lib').length`) >= 1);
  assert.match(await js(`await type('#q', 'zzzz'); return text('#results')`), /No tricks match/);
  await js(`await type('#q', ''); await click('.lib [data-a=star][data-v=A1]')`);
  assert.equal(await js(`return (await saved()).tricks.find((t) => t.id === 'A1').status`), 'practicing');
  await shot('tricks');
});
await step('a trick page keeps edits, even when left right after typing', async () => {
  await js(`await click('.lib [data-a=trick][data-v=A1]'); await type('#xnote', 'keep the string short'); await type('#xz', '測試'); $('[data-a=back]').click(); await wait(400)`);
  assert.deepEqual(await js(`const t = (await saved()).tricks.find((t) => t.id === 'A1'); return [t.note, t.zh]`), ['keep the string short', '測試']);
  await js(`await click('.lib [data-a=trick][data-v=A1]'); await click('[data-a=setType][data-v="3D"]'); await click('[data-a=setStatus][data-v=learned]')`);
  assert.deepEqual(await js(`const t = (await saved()).tricks.find((t) => t.id === 'A1'); return [t.type, t.status, $('#xnote').value]`), ['3D', 'learned', 'keep the string short']);
  await js(`await type('#xl', 'javascript:alert(1)')`);
  assert.equal(await js(`return $('#go').hidden`), true);
  await js(`await type('#xl', 'https://youtu.be/UeUol1_HHkg'); await wait(700)`);
  await shot('trick');
});
await step('a video plays by itself, muted, and half speed works', async () => {
  await js(`await screen('videos'); await click('[data-v="v0-0"]'); await until(() => $('video')?.currentTime > 0, 'playing')`);
  assert.deepEqual(await js(`await click('[data-a=slow]'); return [$('video').muted, $('video').playbackRate, text('[data-a=slow]')]`), [true, 0.5, 'Full speed']);
  await js(`await click('[data-a=slow]')`);
  await shot('video');
});
await step('naming a video someone taught you saves everything and moves on to the next one', async () => {
  await js(`await type('#tn', 'Infinite sun'); await click('[data-a=newType][data-v="1D"]'); await type('#by', 'Mei'); await type('#cm', 'left hand first'); $('#cm').focus(); await key('Enter'); await until(() => text('.crumb').includes('2 of'))`);
  assert.deepEqual(await js(`const s = await saved(), v = s.videos.find((v) => v.photo === 'v0-0'), t = s.tricks.find((t) => t.id === v.trick); return [v.kind, v.by, v.note, t.en, t.type, t.listed]`), ['how', 'Mei', 'left hand first', 'Infinite sun', '1D', 1]);
});
await step('the last teacher is suggested, but not saved on a video of you', async () => {
  assert.equal(await js(`return $('#by').value`), 'Mei');
  await js(`await type('#tn', 'Solo'); await click('[data-a=save][data-v=me]')`);
  assert.equal(await js(`return (await saved()).videos.find((v) => v.photo === 'v1-0').by`), '');
  await js(`await click('[data-a=undo]')`);
});
await step('names used before come up while typing, with the keyboard and the mouse', async () => {
  assert.deepEqual(await js(`await type('#by', 'me'); const l = $$('#by-list li').map((x) => x.textContent); await key('ArrowDown'); await key('Enter'); return [l, $('#by').value, $('#by-list').hidden]`), [['Mei'], 'Mei', true]);
  assert.equal(await js(`await type('#tn', 'infinite su'); $('#tn-list li').click(); await wait(80); return $('#tn').value`), 'Infinite sun');
});
await step('what is typed but not saved is still there after leaving, and after a reload', async () => {
  await js(`await type('#cm', 'half written'); await click('[data-a=go][data-v="1"]')`);
  assert.equal(await js(`return $('#cm').value`), '');
  assert.deepEqual(await js(`await click('[data-a=go][data-v="-1"]'); return [$('#cm').value, $('#tn').value, $('#unsaved').hidden]`), ['half written', 'Infinite sun', false]);
  await load();
  assert.equal(await js(`await screen('videos'); await click('[data-v="v1-0"]'); return $('#cm').value`), 'half written');
  await shot('unsaved');
  await js(`await key('Escape')`);
});
await step('a video of you keeps its name in Videos and stays out of Tricks', async () => {
  await js(`await click('[data-v="v1-0"]'); await type('#tn', 'Park practice'); await type('#by', ''); await click('[data-a=save][data-v=me]')`);
  assert.deepEqual(await js(`const s = await saved(), v = s.videos.find((v) => v.photo === 'v1-0'), t = s.tricks.find((t) => t.id === v.trick); return [t.en, v.kind, t.listed, v.note]`), ['Park practice', 'me', 0, 'half written']);
  assert.equal(await js(`await screen('tricks'); return text('#results').includes('Park practice') || !text('#results').includes('Infinite sun')`), false);
  assert.match(await js(`await type('#q', 'park'); const r = text('#results'); await type('#q', ''); await screen('videos'); return r + text('#results')`), /No tricks match.*Park practice/);
});
await step('taking a video out by mistake: undo, and later bringing it back with its name', async () => {
  await js(`await click('[data-v="v0-0"]'); await click('[data-a=hide]')`);
  assert.equal(await js(`return (await saved()).videos.find((v) => v.photo === 'v0-0').hidden`), 1);
  await js(`await click('[data-a=undo]')`);
  assert.deepEqual(await js(`const v = (await saved()).videos.find((v) => v.photo === 'v0-0'); return [v.hidden, v.by, v.note]`), [0, 'Mei', 'left hand first']);
  await js(`await click('[data-a=hide]'); await screen('videos'); $('details').open = true; await click('[data-a=show1][data-v="v0-0"]')`);
  assert.deepEqual(await js(`const v = (await saved()).videos.find((v) => v.photo === 'v0-0'); return [v.hidden, v.by, v.note]`), [0, 'Mei', 'left hand first']);
});
await step('search finds videos by person, trick and date, and the filters work', async () => {
  const n = (q) => js(`await type('#vq', ${JSON.stringify(q)}); return $$('#results .grid button').length`);
  assert.deepEqual([await n('mei'), await n('park'), await n('nobody'), await n(day(2))], [1, 1, 0, 1]);
  await n('');
  assert.deepEqual(await js(`const o = []; for (const f of ['how', 'me', 'name', 'maybe', 'all']) { await click('[data-a=vf][data-v=' + f + ']'); o.push($$('#results .grid button').length); } return o`), [1, 1, 3, 1, 5]);
  await shot('videos');
});
await step('naming several videos at once, and undoing it', async () => {
  await js(`await click('[data-a=select]'); await click('[data-a=choose][data-v="v2-0"]'); await click('[data-a=choose][data-v="v4-0"]'); await type('#bn', 'Suicide'); await type('#bb', 'Jun')`);
  await shot('several');
  await js(`await click('[data-a=saveMany][data-v=how]')`);
  assert.deepEqual(await js(`return (await saved()).videos.filter((v) => v.by === 'Jun').map((v) => v.photo)`), ['v2-0', 'v4-0']);
  await js(`await click('[data-a=undo]')`);
  assert.equal(await js(`return (await saved()).videos.filter((v) => v.by === 'Jun').length`), 0);
});
await step('Add a video scrolls through everything, adds one and comes back to the same place', async () => {
  await js(`await screen('videos'); await click('[data-a=library]'); await until(() => $$('.wall button').length > 60)`);
  await shot('add-a-video');
  await js(`scrollTo(0, 900); await wait(150); await click('[data-v="v20-1"]'); await until(() => $('#tn'))`);
  assert.equal(await js(`return (await saved()).videos.some((v) => v.photo === 'v20-1')`), true);
  assert.deepEqual(await js(`await click('.crumb .lk'); await wait(250); return [Math.abs(scrollY - 900) < 5, text('.wall [data-v="v20-1"] u')]`), [true, '✓']);
  assert.deepEqual(await js(`for (let n = 0; n < 150 && !text('#tail').includes('all of them'); n++) { scrollTo(0, 1e7); await wait(80); } const i = $$('.wall button').map((b) => b.dataset.v); return [i.length, new Set(i).size]`), [450, 450]);
});
await step('going to another screen while a video is being saved stays there', async () => {
  await js(`const real = window.fetch; window.fetch = async (u, o) => { if (u === '/api/video/save') { window.fetch = real; await wait(500); } return real(u, o); };
    await screen('videos'); await click('[data-v="v3-0"]'); await type('#tn', 'Slow save'); await click('[data-a=save][data-v=how]'); await screen('learned')`);
  assert.deepEqual(await js(`await until(() => /Slow save/.test(text('#toast')), 'saved'); return [text('h1'), (await saved()).tricks.some((t) => t.en === 'Slow save')]`), ['Learned', true]);
  await js(`await click('[data-a=undo]')`);
});
await step('merging two tricks keeps the videos and notes', async () => {
  await js(`await screen('videos'); await click('[data-v="v2-0"]'); await type('#tn', 'Inf sun'); await type('#by', 'Jun'); await click('[data-a=save][data-v=how]'); await screen('tricks'); (await until(() => [...$$('.lib [data-a=trick]')].find((b) => b.textContent.includes('Inf sun')), 'the new trick')).click(); await wait(150); await type('#xnote', 'from Jun'); await click('[data-a=merging]'); await type('#mg', 'infinite sun'); await key('ArrowDown'); await key('Enter'); await click('[data-a=merge]')`);
  assert.deepEqual(await js(`const s = await saved(), t = s.tricks.find((t) => t.en === 'Infinite sun'); return [s.videos.filter((v) => v.trick === t.id).length, t.note, s.tricks.some((t) => t.en === 'Inf sun')]`), [2, 'from Jun', false]);
});
await step('deleting a trick asks twice, and one with videos cannot be deleted', async () => {
  await js(`await screen('learned'); await click('.row [data-a=trick]:not([tabindex])')`);
  const name = await js(`return $('#xn').value`);
  await js(`await click('[data-a=remove]')`);
  assert.equal(await js(`return (await saved()).tricks.some((t) => t.en === ${JSON.stringify(name)})`), true);
  await js(`await click('[data-a=remove]')`);
  assert.equal(await js(`return (await saved()).tricks.some((t) => t.en === ${JSON.stringify(name)})`), false);
  assert.equal(await js(`await screen('tricks'); [...$$('.lib [data-a=trick]')].find((b) => b.textContent.includes('Infinite sun')).click(); await wait(150); return !!$('[data-a=remove]')`), false);
});
await step('names with quotes, tags and emoji are kept exactly and never run', async () => {
  const odd = `<img src=x onerror="errs.push('ran')"> "quote" 's 🪀 & 扯鈴`;
  await js(`await screen('videos'); await click('[data-v="v4-0"]'); await type('#tn', ${JSON.stringify(odd)}); await type('#cm', ${JSON.stringify(odd)}); await click('[data-a=save][data-v=how]'); await screen('videos'); await screen('tricks'); await wait(200)`);
  assert.deepEqual(await js(`const s = await saved(), v = s.videos.find((v) => v.photo === 'v4-0'); return [v.note, s.tricks.find((t) => t.id === v.trick).en]`), [odd, odd]);
});
await step('Settings: a theme changes every color at once, is kept, and does not flash after a reload', async () => {
  const look = () => js(`return [document.documentElement.dataset.theme, getComputedStyle(document.body).backgroundColor, text('.themes [aria-pressed=true]')]`);
  await js(`await screen('settings'); await click('[data-a=theme][data-v=dark]')`);
  assert.deepEqual(await look(), ['dark', 'rgb(31, 32, 35)', 'Dark']);
  await shot('settings-dark');
  for (const v of ['practice', 'videos', 'tricks', 'learned']) { await js(`await screen('${v}')`); await shot(v + '-dark'); }
  await load();
  assert.equal(await js(`return document.documentElement.dataset.theme + (await (await fetch('/')).text()).includes('data-theme="dark"')`), 'darktrue');
  await js(`openSettings(); await wait(100); await click('[data-a=theme][data-v=light]')`);
  assert.deepEqual(await look(), ['light', 'rgb(255, 255, 255)', 'Light']);
  await shot('settings');
});
await step('Settings: the practice album and the longest video are saved', async () => {
  if (PC) assert.deepEqual(await js(`await click('[data-a=longest][data-v="360"]'); return [!!$('[data-a=album]'), (await saved()).settings.longest, text('[data-a=longest][aria-pressed=true]')]`), [false, 360, '6 min']);
  else assert.deepEqual(await js(`await click('[data-a=album]'); await click('[data-a=longest][data-v="360"]'); const s = (await saved()).settings; return [$('[data-a=album]').ariaChecked, s.album, s.longest, text('[data-a=longest][aria-pressed=true]')]`), ['true', true, 360, '6 min']);
  assert.match(await js(`return text('main')`), /Last copy made today at/);
  await js(`${PC ? '' : `await click('[data-a=album]');`} await click('[data-a=theme][data-v=auto]')`);
});
await step('Settings: the copy in iCloud Drive is made at once, and says when iCloud Drive is off', async () => {
  if (PC) return assert.deepEqual(await js(`return [$$('[data-a=cloud]').length, text('main').includes('iCloud Drive'), /Saved on this PC only/.test(text('main'))]`), [0, false, true]); // Only on a Mac.
  const says = (what) => js(`await until(() => ${what}.test(text('main')), '${what}'); const s = $('[data-a=cloud]'); return [s.ariaChecked, s.closest('.set').previousElementSibling.querySelector('b').textContent]`);
  assert.deepEqual(await says(String.raw`/in case this Mac breaks\.\s*$/`), ['false', 'Saved on this Mac only']);
  await js(`await click('[data-a=cloud]')`);
  assert.deepEqual(await says('/iCloud Drive is off on this Mac/'), ['true', 'Saved on this Mac only']);
  await js(`await click('[data-a=cloud]')`);
  fs.mkdirSync(path.join(dir, 'drive'));
  await js(`await click('[data-a=cloud]')`);
  assert.deepEqual(await says(String.raw`/in case this Mac breaks\. Last copy made today at/`), ['true', 'Saved on this Mac']);
  await shot('settings-cloud');
  assert.equal(fs.readdirSync(path.join(dir, 'drive/Diabord')).filter((f) => f.endsWith('.db')).length, 1);
  await js(`await click('[data-a=cloud]')`);
  assert.equal(await js(`return (await saved()).settings.cloud`), false);
});
await step('double clicking Save saves once', async () => {
  const before = await js(`return (await saved()).tricks.length`);
  await js(`await screen('videos'); await click('[data-v="v20-1"]'); await type('#tn', 'Only once'); const b = $('[data-a=save][data-v=how]'); b.click(); b.click(); await settle(300)`);
  assert.equal(await js(`return (await saved()).tricks.length`), before + 1);
});
await step('if the server stops, nothing typed is lost and it is saved once the server is back', async () => {
  await js(`await screen('tricks'); await click('.lib [data-a=trick][data-v=A2]')`);
  await app.close();
  await js(`await type('#xnote', 'typed while it was off'); await wait(900)`);
  assert.match(await js(`return text('#alert')`), /Not saved/);
  await shot('server-off');
  await start(port);
  await js(`await until(() => $('#alert').hidden, 'saved again'); await wait(100)`).catch(async () => js(`await until(() => $('#alert').hidden, 'saved again')`));
  assert.equal(await js(`return (await saved()).tricks.find((t) => t.id === 'A2').note`), 'typed while it was off');
});
await step('while a slow computer saves, the next trick can be typed, and one that is not saved comes back', async () => {
  await js(`await screen('practice'); window.fast = window.fetch; window.fetch = async (...a) => { if (a[0] === '/api/trick/add') await wait(300); return fast(...a); };`);
  assert.deepEqual(await js(`for (const n of ['Quick one', 'Quick two']) { await type('#nt', n); $('#nt').form.requestSubmit(); $('#nt').form.requestSubmit(); } await type('#nt', 'Quick th');
    const names = () => $$('.row b').map((b) => b.textContent).filter((n) => n.startsWith('Quick')); await until(() => names().length === 2, 'both'); await wait(400); return [names(), $('#nt').value, document.activeElement.id]`), [['Quick two', 'Quick one'], 'Quick th', 'nt']);
  await js(`window.fetch = (...a) => (a[0] === '/api/trick/add' ? wait(100).then(() => { throw new TypeError('no server'); }) : fast(...a));`);
  assert.deepEqual(await js(`$('#nt').form.requestSubmit(); await until(() => !$('#alert').hidden, 'the message'); return [$('#nt').value, document.activeElement.id]`), ['Quick th', 'nt']);
  await js(`window.fetch = fast; $('#nt').form.requestSubmit(); await until(() => $$('.row b').some((b) => b.textContent === 'Quick th'), 'the third'); await settle(50)`);
  assert.deepEqual(await js(`return [$('#nt').value, $('#alert').hidden]`), ['', true]);
});
await step('a trick dragged while the server is stopped goes back to its place, and Diabord says so', async () => {
  await js(`await screen('practice'); while ($('.list [data-a=drop]')) await click('.list [data-a=drop]'); while ($('.list [data-a=star]')) await click('.list [data-a=star]'); for (const n of ['Last one', 'First one']) { await type('#nt', n); $('#nt').form.requestSubmit(); await until(() => $$('.row b').some((b) => b.textContent === n)); await wait(50); }`);
  const lists = () => js(`return ['practicing', 'next'].map((l) => $$('[data-list=' + l + '] .row b').map((b) => b.textContent).join(', '))`);
  const [x, y] = await js(`const r = $('h2.next').getBoundingClientRect(); return [r.left + 120, r.bottom + 40]`);
  await app.close();
  await drag('First one', [x, y]);
  assert.deepEqual([await lists(), await js(`return $$('.ghost, .lifted, .dragging').length`)], [['First one, Last one', ''], 0]);
  assert.match(await js(`return text('#alert')`), /Not saved/);
  await start(port);
  await drag('First one', [x, y]);
  await js(`await until(() => $('#alert').hidden, 'the message leaving')`);
  assert.deepEqual(await lists(), ['Last one', 'First one']);
});
await step('after a restart and reload every video, name and note is the same', async () => {
  const pick = `const s = await saved(); return JSON.stringify([s.tricks, s.videos])`, before = await js(pick);
  await app.close(); await start(port); await load();
  assert.equal(await js(pick), before);
});
await step('the other videos of a trick are one click away, and Edit opens the one shown', async () => {
  await js(`await screen('tricks'); [...$$('.lib [data-a=trick]')].find((b) => b.textContent.includes('Infinite sun')).click(); await wait(150); await click('.film [data-a=show][data-v="how|v0-0"]')`);
  assert.deepEqual(await js(`return [$$('.film button').length, $('.player[data-mode=watch]').dataset.player]`), [2, 'v0-0']);
  assert.deepEqual(await js(`await click('[data-a=video][data-v="v0-0"]'); return [$('#tn').value, $('#by').value]`), ['Infinite sun', 'Mei']);
});
await step('quick picks fill in the name, and a name can be removed and put back', async () => {
  assert.equal(await js(`const c = await until(() => $('.chips button'), 'quick picks'), n = c.textContent; c.click(); await wait(130); return $('#tn').value === n && !$('#unsaved').hidden`), true);
  assert.deepEqual(await js(`await click('[data-a=clear]'); const v = (await saved()).videos.find((v) => v.photo === 'v0-0'); return [v.trick, $('#tn').value, $('#unsaved').hidden]`), [null, '', true]);
  assert.deepEqual(await js(`await click('[data-a=undo]'); const s = await saved(), v = s.videos.find((v) => v.photo === 'v0-0'); return [s.tricks.find((t) => t.id === v.trick)?.en, v.by, v.kind, $('#tn').value]`), ['Infinite sun', 'Mei', 'how', 'Infinite sun']);
});
await step('Command-Return saves it the other way: you, or someone teaching you', async () => {
  const kind = () => js(`await screen('videos'); await click('[data-v="v20-1"]'); $('#tn').focus(); await key('Enter', { metaKey: true }); return (await saved()).videos.find((v) => v.photo === 'v20-1').kind`);
  assert.deepEqual([await kind(), await kind()], ['me', 'how']);
});
await step('selecting: all shown, a row with Shift, nothing saved without a name, and taking several out', async () => {
  const chosen = () => js(`return text('.bulk b')`), hidden = () => js(`return (await saved()).videos.filter((v) => v.hidden).length`);
  await js(`await screen('videos'); await click('[data-a=vf][data-v=all]'); await click('[data-a=select]'); await click('[data-a=chooseAll]')`);
  const all = await js(`return $$('#results .grid button').length`);
  assert.equal(await chosen(), all + ' selected');
  await js(`await click('[data-a=saveMany][data-v=how]')`);
  assert.match(await js(`return text('#alert')`), /Type which trick they are first/);
  await js(`await click('[data-a=select]'); await click('[data-a=select]'); $$('[data-a=choose]')[0].click(); await wait(130); $$('[data-a=choose]')[2].dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true })); await wait(130)`);
  assert.equal(await chosen(), '3 selected');
  const before = await hidden();
  await js(`await click('[data-a=hideMany]')`);
  assert.equal(await hidden(), before + 3);
  await js(`await click('[data-a=undo]')`);
  assert.equal(await hidden(), before);
});
await step('a number in a search is a day: “Dec 2” does not find every 2D trick from December', async () => {
  const days = [0, 1, 2, 3, 4, 20].map((n) => new Date(day(n) + 'T12:00')), d = days[1], mon = d.toLocaleDateString('en-US', { month: 'short' });
  await js(`await screen('videos'); await click('[data-v="v1-0"]'); await click('[data-a=newType][data-v="2D"]'); await click('[data-a=save][data-v=me]'); await screen('videos')`);
  const found = (q) => js(`await type('#vq', ${JSON.stringify(q)}); return $$('#results .grid button').map((b) => b.dataset.v)`);
  assert.equal((await found(mon + ' 2')).length, days.filter((x) => x.getDate() === 2 && x.getMonth() === d.getMonth()).length);
  assert.ok((await found(`${mon} ${d.getDate()}`)).includes('v1-0'));
  await found('');
});
if (PC) await step('a long video plays right away, and one this PC can’t play opens in its own player', async () => {
  await js(`await screen('videos'); await click('[data-v="v3-0"]'); await until(() => $('video')?.currentTime > 0, 'the long one playing')`);
  photos.broken = ['v4-0'];
  await js(`await screen('videos'); await click('[data-v="v4-0"]'); await until(() => /can’t play this video here/.test(text('.player')), 'saying it failed')`);
  photos.broken = []; photos.log.length = 0;
  await js(`$('.player .start').click(); await wait(300)`);
  assert.ok(photos.log.includes('POST /open'));
});
else await step('a long video says how large it is and waits for a click, and one iCloud can’t give says so', async () => {
  await js(`await screen('videos'); await click('[data-v="v3-0"]')`);
  assert.match(await js(`await until(() => $('.player .start')); await wait(500); return text('.player') + ' ' + !!$('video')?.currentTime`), /Play 6:40 video.*(MB|GB) to get from iCloud.*false/);
  await js(`$('.player .start').click(); await until(() => $('video')?.currentTime > 0, 'the long one playing')`);
  photos.broken = ['v4-0'];
  await js(`await screen('videos'); await click('[data-v="v4-0"]'); await until(() => /couldn’t get this video/.test(text('.player')), 'saying it failed')`);
  await js(`$('.player .start').click(); await until(() => /still can’t get this video.*Quit Diabord and open it again/.test(text('.player')), 'saying what else helps')`);
  photos.broken = [];
  await js(`$('.player .start').click(); await until(() => $('video')?.currentTime > 0, 'playing after trying again')`);
});
await step('a video says where it is kept, on its own page and with its trick, and a refusal is shown', async () => {
  const label = PC ? 'Show in File Explorer' : 'Show in Photos'; photos.located = [];
  await js(`await screen('videos'); await click('[data-v="v1-0"]')`);
  assert.equal(await js(`return text('[data-a=locate]')`), label);
  await js(`await click('[data-a=locate]'); await until(() => $('.sort'), 'staying on the page')`);
  photos.notShown = 'macOS doesn’t let Diabord open Photos.';
  await js(`await click('[data-a=locate]'); await until(() => /doesn’t let Diabord open Photos/.test(text('#alert')), 'saying why')`);
  photos.notShown = '';
  await js(`await click('.form [data-a=trick]'); await until(() => $('.pair [data-a=locate]')); await click('.pair [data-a=locate]'); await until(() => $('#alert').hidden, 'the message going away')`);
  assert.deepEqual([photos.located.length, photos.located[0], await js(`return text('.pair [data-a=locate]')`)], [3, 'v1-0', label]);
});
await step('if the videos can’t be reached any more while Diabord is open, the video says to open Diabord again', async () => {
  photos.broken = ['v4-0']; photos.swaps = true;
  await js(`await screen('videos'); await click('[data-v="v4-0"]'); await until(() => /${PC ? 'Close it and open it again' : 'Quit Diabord and open it again'}/.test(text('.player')), 'saying what to do')`);
  photos.broken = []; photos.swaps = false; photos.access = 'authorized';
  await js(`$('.player .start').click(); await until(() => $('video')?.currentTime > 0, 'playing again')`);
  await load();
});
if (PC) await step('if Diabord can’t get at the folders it says so, and works again once it can', async () => {
  photos.access = OFF; await load();
  assert.match(await js(`await screen('videos'); return await until(() => /can’t get at your videos/.test(text('main')) && text('main'), 'the message')`), /Close it and open it again/);
  photos.access = 'authorized'; await load();
  assert.equal(await js(`await screen('videos'); return /can’t get at your videos/.test(text('main'))`), false);
  await js(`await click('[data-a=library]'); await until(() => $$('.wall button').length > 20, 'the videos coming back')`);
});
else await step('without Photos access it says so everywhere, and works again once it is back', async () => {
  photos.access = 'denied';
  await load(); // It asks again after a minute, or when it opens.
  await js(`await screen('videos'); await until(() => $('[data-a=retry]'), 'the message')`);
  assert.match(await js(`return text('main')`), /Photos access is off/);
  await js(`await click('[data-a=library]'); await until(() => $('[data-a=retryLibrary]'), 'trying again in Add a video')`);
  await js(`await screen('settings'); await until(() => /Privacy & Security, Photos.\\s*Off/.test(text('main')), 'Off in Settings')`);
  photos.access = 'authorized';
  await js(`await screen('videos'); if ($('[data-a=retry]')) await click('[data-a=retry]'); await until(() => !$('[data-a=retry]'), 'the message leaving')`);
  await js(`await click('[data-a=library]'); if ($('[data-a=retryLibrary]')) await click('[data-a=retryLibrary]'); await until(() => $$('.wall button').length > 20, 'the videos coming back')`);
});
await step('Add a video goes to a day, and opens one that is already here', async () => {
  const jump = (d) => `const j = $('#jump'); j.value = '${d}'; j.dispatchEvent(new Event('change', { bubbles: true }));`;
  assert.equal(await js(`${jump(day(60))} await until(() => $('.wall [data-v="v60-0"]'), 'that day'); return !!$('.wall [data-v="v59-0"]')`), false);
  await js(`${jump('')} await click('.wall [data-a=fromLibrary][data-v="v0-0"]')`);
  assert.deepEqual(await js(`return [$('#tn').value, text('.crumb .lk')]`), ['Infinite sun', '‹ All videos']);
});
await step('a link needs a name, a tutorial opens inside the trick, and merging can be called off', async () => {
  const n = await js(`return (await saved()).tricks.length`);
  await js(`await screen('tricks'); await type('#nt', 'https://example.com/lesson'); $('#nt').form.requestSubmit(); await wait(250)`);
  assert.match(await js(`return text('#alert')`), /Type a name in front of the link/);
  await js(`await type('#nt', 'With a page https://example.com/lesson'); $('#nt').form.requestSubmit(); await until(() => text('#results').includes('With a page'), 'the new trick')`);
  assert.deepEqual(await js(`const s = await saved(), t = s.tricks.find((t) => t.en === 'With a page'); return [s.tricks.length, t?.link]`), [n + 1, 'https://example.com/lesson']);
  await js(`await click('.lib [data-a=trick][data-v=A3]'); await click('[data-a=tutorial]')`);
  assert.match(await js(`return $('#tutorial iframe').src`), /^https:\/\/www\.youtube-nocookie\.com\/embed\/[\w-]{11}\?/);
  assert.equal(await js(`await click('[data-a=merging]'); await click('[data-a=merging][data-v=""]'); return !$('#mg') && $('#xn').value.length > 0`), true);
});
await step('every screen fits a narrow and a medium window', async () => {
  for (const width of ['430', '720']) {
    await send({ width });
    for (const go of [`await screen('practice')`, `await screen('settings')`, `await screen('tricks')`, `await screen('learned')`, `await screen('videos')`, `await click('[data-a=library]'); await wait(200)`, `await screen('videos'); await click('[data-v="v0-0"]')`, `await click('[data-a=trick]')`]) {
      const over = await js(`await wait(60); ${go}; return [innerWidth, document.documentElement.scrollWidth]`);
      assert.ok(over[1] <= over[0] && over[0] <= Number(width), `${go} is ${over[1]} wide in a window of ${over[0]}`);
    }
    await shot('width-' + width);
  }
  await send({ width: '1160' });
});

await step('Go to a day: a date can be typed', async () => {
  await js(`await screen('videos'); await click('[data-a=library]'); await until(() => $$('.wall button').length > 20)`);
  const [x, y] = await js(`const r = $('#jump').getBoundingClientRect(); return [r.left + 8, r.top + r.height / 2]`), d = day(70), [yy, mm, dd] = d.split('-');
  await mouse('down', x, y); await mouse('up', x, y);
  for (const k of PC ? mm + dd + yy : `${mm}\t${dd}\t${yy}`) { await send({ keys: k }); await js('await wait(60)'); }
  assert.equal(await js(`return $('#jump').value`), d);
  assert.equal(await js(`await until(() => $('.wall [data-v="v70-0"]') && !$('.wall [data-v="v69-0"]'), 'that day'); return $('#jump').value`), d);
});

/* ---------- The first minute: someone who has never opened Diabord ---------- */

/** Opens a Diabord without data, for a Mac with these videos. */
const others = [];
async function fresh(days, o = {}) {
  const photos = await fakePhotos({ days, access: 'undetermined', sample }), app = createServer({ dir: path.join(dir, 'new-' + others.length), port: 0, photos: connectPhotos(photos.link), albumDelay: 1e6, pace: 200, rate: async (f) => f.map(() => 0.9), ...o });
  others.push({ app, photos });
  await load(await app.listen(), app.key);
  return photos;
}
const some = Object.fromEntries([3, 40, 400].map((n) => [day(n), [0, 1].map((k) => video(`f${n}-${k}`, day(n), `1${5 + k}:10`, 5))]));
await step('the first screen says what Diabord does, and asks nothing before the click', async () => {
  const photos = await fresh(some);
  assert.deepEqual(await js(`return [text('h1'), $$('.hello button').map((b) => b.textContent), getComputedStyle($('nav')).display]`), ['Keep every trick you’re taught', PC ? ['Add a folder', 'Look for videos', 'Not now'] : ['Look in Photos', 'Not now'], 'none']);
  await js(`await wait(1300); for (let n = 0; n < 5; n++) { dispatchEvent(new Event('focus')); await wait(30); }`);
  photos.log.length = 0; await js('await wait(2100)');
  assert.ok(photos.log.length <= 4, 'coming back to the window does not make it ask more often: ' + photos.log.length);
  assert.ok(!photos.log.includes('POST /ask'));
  await shot('first');
  await send({ width: '430' });
  assert.ok(await js(`await wait(100); return document.documentElement.scrollWidth <= innerWidth`));
  await shot('first-narrow');
  await send({ width: '1160' });
  await js(`document.documentElement.dataset.theme = 'dark'`);
  await shot('first-dark');
  await js(`delete document.documentElement.dataset.theme`);
  assert.deepEqual(await js(`const real = window.fetch; window.fetch = (u, o) => (u === '/api/allow' ? Promise.reject(new Error('Try again')) : real(u, o));
    await click('[data-a=allow]'); await until(() => !$('#alert').hidden, 'the problem'); window.fetch = real; const say = text('#alert'); $('#alert').hidden = true; return [say, !!$('[data-a=allow]')]`), ['Try again', true], 'after a problem the button is back');
  photos.thinks = 700;
  await js(`$('[data-a=allow]').click(); await until(() => ${PC ? '/Looking through your videos/' : '/is asking now/'}.test(text('.hello')), 'saying what happens')`);
  await shot('first-asking');
});
await step('after allowing, every diabolo video shows up, and one can be named right away', async () => {
  await js(`await until(() => $$('#results .grid button').length === 6, 'the videos')`);
  assert.match(await js(`return text('#how') + text('#toast')`), /Click a video and type which trick it shows.*Found 6 new videos/);
  assert.equal(await js(`return getComputedStyle($('nav')).display`), 'flex');
  await shot('first-videos');
  await js(`await click('#results .grid button'); await type('#tn', 'Sun'); await key('Enter'); await screen('videos')`);
  assert.deepEqual(await js(`return [(await saved()).videos.filter((v) => v.trick).length, !!$('#how')]`), [1, false]);
});
await step('a long search shows how far it is, and what it found so far', async () => {
  let go, part = 0;
  const held = new Promise((r) => { go = r; });
  const many = Object.fromEntries(Array.from({ length: 80 }, (_, n) => [day(n * 3), [video('m' + n, day(n * 3), '15:10', 5)]]));
  await fresh(many, { rate: async (f) => { if (part++) await held; return f.map((_, n) => (n % 3 ? 0.9 : 0.01)); } });
  await js(`await click('[data-a=allow]'); await until(() => $$('#results .grid button').length === 20, 'the first ones')`);
  assert.equal(await js(`return text('#far')`), `Looking through ${PC ? 'your videos' : 'Photos'}, 30 of 80`);
  await shot('first-looking');
  await js(`await click('#results .grid button'); await type('#tn', 'Named while it looks')`);
  go();
  await js('await wait(900)');
  assert.equal(await js(`return $('#tn').value`), 'Named while it looks', 'typing is left alone');
  assert.deepEqual(await js(`await screen('videos'); return [$$('#results .grid button').length, !!$('#far')]`), [53, false]);
});
await step('nothing found: it says so, and offers to add one by hand', async () => {
  await fresh(some, { rate: async (f) => f.map(() => 0.01) });
  await js(`await click('[data-a=allow]'); await until(() => /No diabolo videos found/.test(text('.empty')), 'saying so')`);
  assert.match(await js(`return text('.empty')`), /looked at the pictures of all 6 videos/);
  assert.equal(await js(`return !!$('#vq')`), false);
  await shot('first-nothing');
  await js(`await click('.empty [data-a=library]'); await until(() => $$('.wall button').length === 6); await click('.wall button'); await type('#tn', 'By hand'); await click('[data-a=save][data-v=how]'); await screen('videos')`);
  assert.equal(await js(`return $$('#results .grid button').length`), 1);
});
await step('only unsure ones found: it says so, and shows them', async () => {
  await fresh(some, { rate: async (f) => f.map(() => 0.3) });
  await js(`await click('[data-a=allow]'); await until(() => /isn’t sure yet/.test(text('.empty')), 'saying so')`);
  assert.match(await js(`return text('.empty')`), /6 videos might show a diabolo/);
  await shot('first-unsure');
  assert.equal(await js(`await click('.empty [data-a=vf]'); return $$('#results .grid button').length`), 6);
});
await step('no videos in Photos at all: it explains iCloud', async () => {
  await fresh({});
  await js(`await click('[data-a=allow]'); await until(() => ${PC ? '/There are no videos in these folders.*iCloud for Windows/' : '/There are no videos in Photos/'}.test(text('.empty')), 'saying so')`);
  await shot('first-empty');
});
if (PC) await step('Not now, and looking later', async () => {
  await fresh(some);
  assert.deepEqual(await js(`await click('[data-a=later]'); const a = [text('h1'), getComputedStyle($('nav')).display]; await screen('videos'); return [...a, $$('.hello button').map((b) => b.textContent)]`), ['Working on', 'flex', ['Add a folder', 'Look for videos']]);
  await js(`await click('[data-a=allow]'); await until(() => $$('#results .grid button').length === 6, 'the videos')`);
});
else await step('Don’t Allow, only some videos, and Not now', async () => {
  let photos = await fresh(some);
  photos.answer = 'denied';
  await js(`await click('[data-a=allow]'); await until(() => $('[data-a=photosSettings]'), 'the way back in')`);
  assert.match(await js(`return text('.toast')`), /so Diabord can’t look for videos/);
  await shot('first-denied');
  photos = await fresh(some, { rate: async (f) => f.map(() => 0.01) });
  photos.answer = 'limited';
  await js(`await click('[data-a=allow]'); await until(() => /only see the videos you picked/.test(text('.empty')), 'saying so')`);
  await fresh(some);
  assert.deepEqual(await js(`await click('[data-a=later]'); const a = [text('h1'), getComputedStyle($('nav')).display]; await screen('settings'); a.push(/Not asked yet/.test(text('main'))); await screen('videos'); return [...a, $$('.hello button').map((b) => b.textContent)]`), ['Working on', 'flex', true, ['Look in Photos']]);
  await shot('first-later');
  await js(`await click('[data-a=allow]'); await until(() => $$('#results .grid button').length === 6, 'the videos')`);
});
if (!PC) await step('someone with videos already is asked again without the first screen', async () => {
  const { app: a, photos } = others[1]; // Has everything it found. A changed app makes macOS forget what you chose.
  Object.assign(photos, { access: 'undetermined', thinks: 600 });
  photos.log.length = 0;
  await load(a.server.address().port, a.key);
  assert.deepEqual(await js(`return [text('h1'), !!$('.hello')]`), ['VideosAdd a video', false]);
  await js(`await screen('videos'); await until(() => /macOS is asking/.test(text('main')), 'the note')`);
  await js(`await until(() => !/macOS is asking/.test(text('main')), 'the note leaving')`);
  assert.equal(photos.log.filter((l) => l === 'POST /ask').length, 1);
});

console.log(`\n${passed} passed, ${failed} failed`);
for (const o of others) { await o.app.close(); o.photos.close(); }
await closeBrowser(); await app.close(); photos.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
process.exit(failed ? 1 : 0);
