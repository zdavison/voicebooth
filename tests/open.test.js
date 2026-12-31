// Opening must never wait without end: other tabs, slow answers, a film that tells nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { site, browser } from './help.js';

const opened = (page, timeout = 9000) => page.waitForSelector('#booth', { state: 'visible', timeout });
const note = (page, re) => page.waitForFunction(s => new RegExp(s).test(document.getElementById('startError').textContent), re.source, { timeout: 5000 });
/** A tab that holds the storage of the first version and does not let go, as that version did. */
async function oldTab(ctx, url) {
  const old = await ctx.newPage();
  await old.goto(url + 'style.css');
  await old.evaluate(() => new Promise(ok => {
    const q = indexedDB.open('voicebooth', 1);
    q.onupgradeneeded = () => { q.result.createObjectStore('projects', { keyPath: 'id' }); q.result.createObjectStore('state', { keyPath: 'id' }); q.result.createObjectStore('takes', { keyPath: 'id' }).createIndex('project', 'project').objectStore.put({ id: 'a', project: 'demo', block: 'x', wav: new ArrayBuffer(50), number: 1, text: 'x', made: 1 }); };
    q.onsuccess = () => { window.held = q.result; ok(); };
  }));
  return old;
}

test('an older tab holds the storage: a message, then the demo opens by itself, with the old takes', { timeout: 40000 }, async t => {
  const s = await site(); t.after(() => s.close());
  const { page, ctx, errors } = await browser(t), old = await oldTab(ctx, s.url);
  await page.goto(s.url);
  await note(page, /another tab/);
  await page.click('#tryDemo'); await note(page, /another tab/);
  await page.click('#tryDemo'); await note(page, /another tab/);
  assert.equal(await page.evaluate(() => document.body.classList.contains('loading')), false);
  await old.close();
  await opened(page);
  assert.equal(await page.evaluate(async () => (await (await import(document.querySelector('script[type=module]').src.replace('app.js', 'store.js'))).takesOf('demo')).length), 1);
  assert.deepEqual(errors, []);
});

test('an older tab holds the storage: open without saving', { timeout: 40000 }, async t => {
  const s = await site(); t.after(() => s.close());
  const { page, ctx } = await browser(t);
  await oldTab(ctx, s.url);
  await page.goto(s.url);
  await page.click('#tryDemo'); await note(page, /another tab/);
  await page.click('#startError >> text=Open without saving');
  await opened(page);
  assert.match(await page.textContent('#message'), /cannot be stored/);
});

test('slow answers: visible, can be cancelled, and the next try works', { timeout: 40000 }, async t => {
  const s = await site(); t.after(() => s.close());
  const { page } = await browser(t);
  await page.goto(s.url);
  await page.route('**/demo.voicebooth', () => {});          // never answers
  await page.click('#tryDemo');
  await page.waitForSelector('#opening', { state: 'visible', timeout: 3000 });
  await page.click('#openStop');
  await page.waitForSelector('#opening', { state: 'hidden' });
  await page.unroute('**/demo.voicebooth');
  // A film that never tells its size.
  await page.evaluate(() => { Object.defineProperty(document.getElementById('video'), 'src', { set() {}, get: () => '' }); });
  await page.click('#tryDemo'); await opened(page);
});

test('an old index.html from the cache with the new program: the page loads itself fresh', { timeout: 30000 }, async t => {
  const s = await site(); t.after(() => s.close());
  const { page, errors } = await browser(t);
  let old = 0;
  await page.route(u => u.pathname === new URL(s.url).pathname, async r => {
    if (old++) return r.continue();
    const a = await r.fetch(); await r.fulfill({ response: a, body: (await a.text()).replace(/v=\d+/g, 'v=7').replace('id="tracks"', 'id="gone"') });
  });
  await page.goto(s.url);
  await page.waitForFunction(() => !!document.getElementById('tracks'));
  await page.click('#tryDemo'); await opened(page);
  assert.ok(old >= 2); assert.deepEqual(errors, []);
});
