// What a phone does to a page: locks, takes the microphone, drops the page, refuses. Chromium, not a real phone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { recording, say, unfit, start, demo, tapTake } from './help.js';

test('interruptions: finished takes stay, a cut-off take is marked and stays out of the film', { timeout: 90000 }, async t => {
  const { page, errors } = await start(t);
  await demo(page);
  await tapTake(page, 1500);
  // The screen locks while recording.
  await page.tap('#record'); await recording(page); await page.waitForTimeout(1500);
  await page.evaluate(() => window.hide(true));
  await page.waitForFunction(() => document.querySelectorAll('#takes li').length === 2);
  assert.match(await page.textContent('li[data-take="2"]'), /Cut off\. The screen locked/);
  assert.equal(await page.getAttribute('li[data-take="1"] .use', 'aria-pressed'), 'true');
  assert.match(await page.textContent('#message'), /Cut off/);
  await page.waitForFunction(() => window.track.readyState === 'ended');
  await page.evaluate(() => window.hide(false));
  // A call takes the microphone: the next block has only a cut-off take, so it still counts as open.
  await page.tap('#parts'); await page.tap('#partsList li:nth-child(2) button');
  await page.tap('#record'); await recording(page); await page.waitForTimeout(1500);
  await page.evaluate(() => window.track.dispatchEvent(new Event('mute')));
  await say(page, /The phone took the microphone away/);
  assert.equal(await page.locator('#takes [aria-pressed=true]').count(), 0);
  assert.equal(await page.locator('#strip .has').count(), 1);
  assert.equal(await page.isVisible('#next'), false);
  // The phone drops the page and loads it again.
  await page.reload(); await page.waitForSelector('#booth', { state: 'visible' });
  assert.match(await page.textContent('#where'), /2 \/ 3/);
  assert.match(await page.textContent('#takes'), /Cut off/);
  // Back closes a box first, then ends a recording and keeps it marked, then leaves.
  await page.tap('#more'); await page.goBack(); await page.waitForSelector('#menu', { state: 'hidden' });
  await page.tap('#record'); await recording(page); await page.waitForTimeout(1300);
  await page.goBack(); await say(page, /You went back/);
  await page.goBack(); await page.waitForSelector('#start', { state: 'visible' });
  await page.waitForFunction(() => /4 takes/.test(document.getElementById('recent').textContent));
  await page.goForward(); await page.waitForTimeout(400);
  assert.equal(await page.isVisible('#start'), true);
  await page.tap('text=Paper boat'); await page.waitForSelector('#booth', { state: 'visible' });
  assert.deepEqual(errors, []);
});

test('sharing refused falls back to a download, cancelling does nothing', { timeout: 60000 }, async t => {
  const { page } = await start(t, { init: () => { window.how = 'AbortError'; navigator.canShare = () => true; navigator.share = async () => { throw new DOMException('no', window.how); }; } });
  await demo(page); await tapTake(page, 1500);
  await page.tap('#more'); await page.tap('#exportOpen'); await page.waitForSelector('#exportShare:enabled');
  assert.match(await page.textContent('#exportList'), /Parts 2, 3 have no take/);
  await page.tap('#exportShare'); await page.waitForTimeout(300);
  assert.match(await page.textContent('#exportDone'), /MB/);
  await page.evaluate(() => { window.how = 'NotAllowedError'; });
  const [d] = await Promise.all([page.waitForEvent('download'), page.tap('#exportShare')]);
  assert.match(d.suggestedFilename(), /\.zip$/);
  assert.match(await page.textContent('#exportDone'), /cannot send it from here/);
});

test('microphone refused on an iPhone and on Android: where to allow it', { timeout: 60000 }, async t => {
  for (const [userAgent, words] of [['Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1', /Safari, Microphone/], ['Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36', /Chrome, Permissions, Microphone/]]) {
    const { page } = await start(t, { options: { userAgent } });
    await demo(page); await page.evaluate(() => { window.refuse = true; });
    await page.tap('#record'); await say(page, words);
    assert.deepEqual(await unfit(page), []);
    assert.equal(await page.getAttribute('body', 'data-state'), 'idle');
  }
});

test('takes from the first version of the storage move over', { timeout: 40000 }, async t => {
  const { page } = await start(t);
  await page.goto(page.url() + 'style.css');
  await page.evaluate(() => new Promise(ok => { indexedDB.deleteDatabase('voicebooth').onsuccess = () => {
    const q = indexedDB.open('voicebooth', 1);
    q.onupgradeneeded = () => { q.result.createObjectStore('projects', { keyPath: 'id' }); q.result.createObjectStore('state', { keyPath: 'id' }); q.result.createObjectStore('takes', { keyPath: 'id' }).createIndex('project', 'project').objectStore.put({ id: 'a', project: 'p', wav: new ArrayBuffer(50), number: 1 }); };
    q.onsuccess = () => { q.result.close(); ok(); };
  }; }));
  await page.goto(page.url().replace('style.css', ''));
  const got = await page.evaluate(async () => { const s = await import('./app/store.js'); return [(await s.takesOf('p'))[0], (await s.get('sounds', 'a')).byteLength]; });
  assert.deepEqual(got, [{ id: 'a', project: 'p', number: 1 }, 50]);
});
