// The boxes for writing: they fill the room above the keyboard, or lie on the phrase. One word and very long texts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { site, engines, menu, PHONE } from './help.js';

const LONG = 'a much longer phrase than the one that stood here, with far more words in it than there is time for, and then it goes on and on about the weather '.repeat(6).trim() + ' until the last word';
const lines = page => page.evaluate(() => new Promise(ok => { const q = indexedDB.open('voicebooth'); q.onsuccess = () => { const r = q.result.transaction('state').objectStore('state').get('demo'); r.onsuccess = () => { q.result.close(); ok(Object.values(r.result?.blocks || {}).find(b => b.lines)?.lines || null); }; }; }));
/** A keyboard covers the page and leaves h pixels. 0: no keyboard. */
const keyboard = (page, h) => page.evaluate(h => { window.left = h; visualViewport.dispatchEvent(new Event('resize')); }, h);
const fake = page => page.addInitScript(() => { const real = Object.getOwnPropertyDescriptor(VisualViewport.prototype, 'height').get; Object.defineProperty(visualViewport, 'height', { configurable: true, get() { return window.left || real.call(this); } }); });
const look = (page, box, text, side) => page.evaluate(([box, text, side]) => {
  const r = id => { const x = document.getElementById(id).getBoundingClientRect(); return { x: x.left, y: x.top, w: x.width, h: x.height, r: x.right, b: x.bottom }; }, e = document.getElementById(text);
  const keys = [...document.querySelectorAll(`#${box} button`)].filter(b => !b.hidden).map(b => { const x = b.getBoundingClientRect(); return { id: b.id || 'cancel', x: x.left, y: x.top, r: x.right, b: x.bottom, w: x.width, h: x.height, on: b.contains(document.elementFromPoint(x.left + x.width / 2, x.top + x.height / 2)) }; });
  const g = document.getElementById('gauge').getBoundingClientRect();
  return { box: r(box), text: r(text), side: r(side), keys, gauge: box === 'change' ? g.bottom : 0, size: parseFloat(getComputedStyle(e).fontSize), all: e.scrollHeight, seen: e.clientHeight, wide: document.documentElement.scrollWidth > innerWidth || e.scrollWidth > e.clientWidth + 1 };
}, [box, text, side]);
/** Everything in the room that is left, nothing over anything, and the words have what the side leaves. */
function full(v, w, h, what) {
  assert.ok(v.box.y === 0 && Math.abs(v.box.h - h) < 1 && Math.abs(v.box.w - w) < 1, what + ' fills the room ' + JSON.stringify(v.box));
  for (const k of v.keys) assert.ok(k.on && k.b <= h && k.y >= 0 && k.r <= w && k.w > 43.5 && k.h > 43.5, what + ' button ' + JSON.stringify(k));
  assert.ok(v.gauge <= h && v.text.b <= h && v.side.b <= h && !v.wide, what + ' ends in the room');
  if (v.side.x > v.text.x + 50) assert.ok(v.text.r <= v.side.x && v.text.h >= h - 20 && v.text.w >= w - 380, what + ' words beside the bar ' + JSON.stringify(v.text));
  else assert.ok(v.text.b <= v.side.y && v.text.h >= h - v.side.h - 80 && v.text.h > 90, what + ' words above the bar ' + JSON.stringify([v.text, v.side]));
}

for (const [name, start] of Object.entries(engines())) {
  test(name + ', phone: the boxes fill the room above the keyboard', { skip: !start, timeout: 90000 }, async t => {
    const s = await site(); t.after(() => s.close());
    const { page, errors } = await start(t, name === 'firefox' ? { viewport: PHONE.viewport, hasTouch: true } : PHONE);
    await fake(page); await page.goto(s.url); await page.tap('#tryDemo'); await page.waitForSelector('#text .stress', { state: 'visible' }); await page.waitForTimeout(300);
    for (const [w, h, left] of [[390, 664, 330], [360, 560, 290], [320, 500, 240], [430, 780, 430], [780, 340, 140], [568, 300, 108]]) {
      await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(150);
      const at = `${name} ${w} x ${h}`;
      await page.locator('.phrase').nth(1).tap(); await page.waitForSelector('#change', { state: 'visible' });
      assert.equal(await page.evaluate(() => document.activeElement.id), 'changeText');
      const before = await look(page, 'change', 'changeText', 'changeSide'); full(before, w, h, at + ' no keyboard');
      await keyboard(page, left);
      const after = await look(page, 'change', 'changeText', 'changeSide'); full(after, w, left, at + ' keyboard'); assert.ok(after.all <= after.seen, at + ' the phrase fits');
      if (name !== 'firefox') assert.deepEqual([after.size, after.text.x, after.text.y, after.text.w], [before.size, before.text.x, before.text.y, before.text.w], at + ': the words do not move when the keyboard comes');
      await page.fill('#changeText', 'Boat.'); full(await look(page, 'change', 'changeText', 'changeSide'), w, left, at + ' one word'); assert.ok(after.size >= 24, 'large ' + after.size);
      await page.fill('#changeText', LONG); const long = await look(page, 'change', 'changeText', 'changeSide'); full(long, w, left, at + ' long'); assert.equal(long.size, 20); assert.ok(long.all > long.seen);
      assert.ok(await page.evaluate(() => { const e = document.getElementById('changeText'); e.scrollTop = 1e6; return e.scrollTop + e.clientHeight >= e.scrollHeight - 2; }), 'the end can be reached');
      await page.tap('#changeCancel'); await keyboard(page, 0);
      // The whole part.
      await page.tap('#more'); await page.tap('#edit'); await page.waitForSelector('#editor', { state: 'visible' });
      full(await look(page, 'editor', 'editText', 'editSide'), w, h, at + ' part'); await keyboard(page, left);
      full(await look(page, 'editor', 'editText', 'editSide'), w, left, at + ' part, keyboard');
      await page.fill('#editText', LONG); full(await look(page, 'editor', 'editText', 'editSide'), w, left, at + ' part, long');
      await page.tap('#editor [data-close]'); await keyboard(page, 0);
    }
    assert.equal(await lines(page), null); assert.deepEqual(errors, []);
  });

  test(name + ', computer: the box lies on the phrase; no line breaks', { skip: !start, timeout: 90000 }, async t => {
    const s = await site(); t.after(() => s.close());
    const { page, errors } = await start(t, { viewport: { width: 1280, height: 720 } });
    await page.goto(s.url); await page.click('#tryDemo'); await page.waitForSelector('#text .stress', { state: 'visible' }); await page.waitForTimeout(300);
    const open = async k => { await page.locator('button.phrase').nth(k).dblclick(); await page.waitForSelector('#change', { state: 'visible' }); };
    for (const [width, height] of [[1000, 560], [1280, 720], [1440, 900]]) {
      await page.setViewportSize({ width, height }); await page.waitForTimeout(150);
      const at = `${name} ${width} x ${height}`, rows = await page.locator('button.phrase').count();
      for (const k of [0, 1, rows - 1]) {
        const row = await page.locator('button.phrase').nth(k).evaluate(e => { const r = e.getBoundingClientRect(), c = getComputedStyle(e), x = document.createRange(); x.selectNodeContents(e); return { x: r.left, y: r.top, w: r.width, h: r.height, size: parseFloat(c.fontSize), inside: e.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight), lines: new Set([...e.querySelectorAll('span')].map(s => Math.round(s.getBoundingClientRect().top))).size }; });
        await open(k);
        const v = await look(page, 'change', 'changeText', 'changeSide');
        assert.ok(Math.abs(v.text.x - row.x) < 1 && Math.abs(v.text.y - row.y) < 1 && Math.abs(v.text.w - row.w) < 1 && v.text.h >= row.h - 1 && v.size === row.size, `${at}, phrase ${k + 1}: ${JSON.stringify([row, v.text, v.size])}`);
        assert.ok(v.all <= v.seen, at + ' all words are seen'); for (const b of v.keys) assert.ok(b.on, at + ' button ' + JSON.stringify(b));
        await page.fill('#changeText', LONG); const long = await look(page, 'change', 'changeText', 'changeSide'), roll = await page.locator('#roll').boundingBox();
        assert.ok(long.text.h > row.h && long.text.y >= roll.y - 1 && Math.max(long.text.b, long.side.b) <= roll.y + roll.height + 1, at + ' long text stays in the tracks'); for (const b of long.keys) assert.ok(b.on, at + ' long, button ' + JSON.stringify(b));
        await page.keyboard.press('Escape');
      }
    }
    // Line breaks: pasted ones become spaces, and the caret stays behind them. Enter saves in both boxes.
    await open(1); await page.evaluate(() => { const e = document.getElementById('changeText'); e.value = 'It has\n\n  no\r\nsail,'; e.setSelectionRange(12, 12); e.dispatchEvent(new Event('input', { bubbles: true })); });
    assert.deepEqual(await page.evaluate(() => { const e = document.getElementById('changeText'); return [e.value, e.value.slice(0, e.selectionEnd)]; }), ['It has no sail,', 'It has no']);
    await page.keyboard.press('Enter'); assert.equal(await page.isVisible('#change'), false); assert.equal((await lines(page))[1], 'It has no sail,');
    await menu(page, 'edit'); const v = await look(page, 'editor', 'editText', 'editSide'); assert.ok(v.text.h > 380 && v.text.w > 680 && v.all <= v.seen && v.keys.every(k => k.on), JSON.stringify(v));
    await page.evaluate(() => { const e = document.getElementById('editText'); e.value = 'A paper boat sets off\nacross the bath. It has no mast,\r\n\r\nonly a _crease_.'; e.dispatchEvent(new Event('input', { bubbles: true })); });
    assert.equal(await page.inputValue('#editText'), 'A paper boat sets off across the bath. It has no mast, only a _crease_.');
    await page.focus('#editText'); await page.keyboard.press('Enter'); await page.waitForSelector('#editor', { state: 'hidden' }); assert.equal((await lines(page))[1], 'It has no mast,');
    // A keyboard that sends only the line break.
    await open(1); assert.equal(await page.evaluate(() => { const x = new InputEvent('beforeinput', { inputType: 'insertLineBreak', cancelable: true, bubbles: true }); document.getElementById('changeText').dispatchEvent(x); return x.defaultPrevented; }), true); assert.equal(await page.isVisible('#change'), false);
    assert.deepEqual(errors, []);
  });
}
