// A computer screen shows everything at once, and nothing moves during a take.
import test from 'node:test';
import assert from 'node:assert/strict';
import { site, browser, idle, recording } from './help.js';

const boxes = page => page.evaluate(() => Object.fromEntries(['picture', 'tracks', 'head', 'foot', 'strip', 'noteText', 'record', 'listen', 'next', 'meter', 'live', 'plan', 'more', 'exportTop', 'editOpen', 'undo', 'zoomIn'].map(id => {
  const e = document.getElementById(id), r = e.getBoundingClientRect();
  return [id, { shown: e.checkVisibility({ visibilityProperty: true }), x: r.left, y: r.top, r: r.right, b: r.bottom, all: e.scrollWidth <= e.clientWidth + 1 || !/BUTTON/.test(e.tagName) }];
})));
const apart = (a, b) => a.r <= b.x + 1 || b.r <= a.x + 1 || a.b <= b.y + 1 || b.b <= a.y + 1;

test('everything in sight at four sizes, still during a take, keys', { timeout: 80000 }, async t => {
  const s = await site(); t.after(() => s.close());
  const { page, errors } = await browser(t);
  await page.goto(s.url); await page.click('#tryDemo'); await page.waitForSelector('#booth', { state: 'visible' });
  for (const [width, height] of [[1024, 768], [1280, 720], [1440, 900], [1920, 1080]]) {
    const at = `${width} x ${height}: `;
    await page.setViewportSize({ width, height }); await page.waitForTimeout(250);
    const b = await boxes(page);
    for (const [id, x] of Object.entries(b)) assert.ok(x.shown && x.all && x.x >= -1 && x.y >= -1 && x.r <= width + 1 && x.b <= height + 1, at + id + JSON.stringify(x));
    const areas = ['picture', 'tracks', 'head', 'foot', 'strip', 'noteText'];
    areas.forEach((p, i) => areas.slice(i + 1).forEach(q => assert.ok(apart(b[p], b[q]), at + p + ' lies over ' + q)));
    assert.ok(b.picture.b - b.picture.y > height * 0.6, at + 'the film is large');
    await page.keyboard.press('Space'); await recording(page); await page.waitForTimeout(700);
    const now = await boxes(page);
    for (const id in b) { if (id !== 'live') assert.deepEqual(now[id], b[id], at + id + ' moves during a take'); }
    assert.equal(await page.isVisible('#text .word'), true);
    assert.ok(await page.evaluate(() => parseFloat(getComputedStyle(document.getElementById('text')).fontSize)) >= 36, at + 'words are large');
    await page.keyboard.press('Escape'); await idle(page);
  }
  assert.equal(await page.locator('#takes li').count(), 0);
  await page.keyboard.press('Space'); await recording(page); await page.waitForTimeout(1500); await page.keyboard.press('Space'); await idle(page);
  await page.keyboard.press('p'); await page.waitForSelector('body[data-state=take]'); await page.keyboard.press('p'); await idle(page);
  await page.keyboard.press('ArrowDown'); assert.equal(await page.textContent('#strip .at'), '2');
  await page.keyboard.press('ArrowUp'); assert.equal(await page.textContent('#strip .at'), '1');
  // To the size of a phone and back: the notes return to their box.
  await page.setViewportSize({ width: 390, height: 664 }); await page.waitForTimeout(200);
  assert.equal(await page.isVisible('#side'), false);
  await page.click('#notes'); assert.equal(await page.isVisible('#notesBox #noteText'), true);
  await page.setViewportSize({ width: 1280, height: 720 }); await page.waitForTimeout(200);
  assert.equal(await page.isVisible('#side #noteText'), true);
  assert.equal(await page.evaluate(() => !!document.querySelector('dialog[open]')), false);
  assert.deepEqual(errors, []);
});
