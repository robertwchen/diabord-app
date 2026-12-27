// The download page, docs/index.html: every computer gets the right download, and every link leads somewhere.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const docs = path.join(import.meta.dirname, '../docs'), page = fs.readFileSync(path.join(docs, 'index.html'), 'utf8'), readme = fs.readFileSync(path.join(docs, '../README.md'), 'utf8');
const computer = new Function(`${/function computer\([\s\S]*?\n}/.exec(page)[0]}; return computer`)();

test('the page knows a Mac, a Windows PC and a phone', () => {
  for (const [on, touch, agent] of [
    ['mac', 0, 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15'],
    ['mac', 0, 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36'],
    ['windows', 0, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0'],
    ['windows', 10, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:146.0) Gecko/20100101 Firefox/146.0'], // A PC with a touch screen.
    ['phone', 5, 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1'],
    ['phone', 5, 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15'], // An iPad.
    ['phone', 5, 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36'],
    ['', 0, 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36'],
  ]) assert.equal(computer(agent, touch), on, agent);
});

test('the page and the README offer the same downloads, sizes and steps', () => {
  const get = (text) => [...new Set(text.match(/https:\/\/github\.com\/robertwchen\/diabord-app\/releases\/latest\/download\/[\w.-]+/g))].sort();
  assert.equal(get(page).length, 2);
  assert.deepEqual(get(page), get(readme));
  for (const [at, text] of [['page', page], ['README', readme]]) assert.match(text, /<img src="(docs\/)?icon\.png"[^>]*> ?Diabord<\/(p|h1)>/, `the name beside the icon: ${at}`);
  for (const same of ['macOS 14 or newer, 60 MB', 'Windows 10 or 11, 180 MB']) assert.ok(page.includes(same) && readme.includes(same), same);
  const said = page.replace(/<\/?b>/g, '**').replaceAll('&amp;', '&');
  for (const step of readme.match(/Your Mac refuses the first time.*|Windows warns you, because.*/g)) assert.ok(said.includes(step), step);
});

test('every picture and every place on the page is there', () => {
  for (const [, link] of page.matchAll(/(?:src|srcset|href)="([^"]+)"/g)) {
    if (link.startsWith('#')) assert.match(link, /^#(mac|windows)$/);
    else if (!link.startsWith('http')) assert.ok(fs.existsSync(path.join(docs, link)), link);
    else if (link.includes('/blob/main/')) assert.ok(fs.existsSync(path.join(docs, '..', link.split('/blob/main/')[1])), link);
  }
  const pictures = (text) => [...text.matchAll(/(?:src|srcset)="(?:docs\/)?([\w-]+\.png)"/g)].map((m) => m[1]).filter((f) => f !== 'icon.png'), wanted = ['working-on-dark.png', 'working-on.png', 'taught-to-me-dark.png', 'taught-to-me.png'];
  for (const [name, text] of [['page', page], ['README', readme]]) assert.deepEqual(pictures(text), wanted, name);
  for (const f of wanted) assert.ok(fs.existsSync(path.join(docs, f)), f);
  assert.ok(fs.existsSync(path.join(docs, /diabord-app\/([\w-]+\.png)/.exec(page)[1])), 'the picture in a message');
});
