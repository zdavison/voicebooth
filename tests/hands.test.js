// Comping with the hands: drag, tap, cuts, undo, zoom, playhead, other take while it plays. What counts is the decision the page keeps.
import test from 'node:test';
import assert from 'node:assert/strict';
import { site, engines, idle, recording, PHONE, unfit } from './help.js';

/** The decision for the first part, with the numbers of the takes: [cuts, takes]. */
const kept = page => page.evaluate(() => new Promise(ok => { const q = indexedDB.open('voicebooth'); q.onsuccess = () => {
  const tx = q.result.transaction(['state', 'takes']), all = tx.objectStore('takes').getAll(), st = tx.objectStore('state').get('demo');
  tx.oncomplete = () => { q.result.close(); const n = Object.fromEntries(all.result.map(t => [t.id, t.number])), key = all.result[0].block, v = st.result.blocks[key]; ok(v.comp ? [v.comp.cuts.map(c => +c.toFixed(2)), v.comp.takes.map(id => n[id])] : [[], [n[v.chosen]]]); };
}; }));
const near = (a, b, d = 0.12) => Math.abs(a - b) <= d;
async function takes(page, n, tap, ms = 1500) {
  for (let i = 0; i < n; i++) { if (tap) await page.tap('#record'); else await page.keyboard.press('Space'); await recording(page); await page.waitForTimeout(ms + i * 150); if (tap) await page.tap('#record'); else await page.keyboard.press('Space'); await idle(page); }
  await page.waitForTimeout(500);
}
/** The middle of a lane and the height of a time, from the numbers on the screen. */
const lane = (page, name) => page.evaluate(name => { const r = document.querySelector('#lanes ' + name).getBoundingClientRect(), c = document.getElementById('wave').getBoundingClientRect(); return { x: r.x + r.width / 2, top: c.y, h: c.height }; }, name);
const row = (page, k) => page.evaluate(k => { const r = document.querySelectorAll('button.phrase')[k].getBoundingClientRect(); return { top: r.top, bottom: r.bottom, x: r.x + r.width / 2, y: r.y + r.height / 2 }; }, k);

for (const [name, open] of Object.entries(engines())) {
  test(name + ', mouse: drag, cuts, undo, zoom, playhead, take while it plays', { skip: !open, timeout: 90000 }, async t => {
    const s = await site(); t.after(() => s.close());
    const { page, errors } = await open(t, { viewport: { width: 1280, height: 720 } });
    await page.goto(s.url); await page.click('#tryDemo'); await page.waitForSelector('#text .stress', { state: 'visible' }); await page.waitForTimeout(400);
    await takes(page, 3, false, 2600);
    assert.deepEqual(await kept(page), [[], [3]], 'the latest take');
    const L = await lane(page, '[data-take="1"]'), R1 = await row(page, 1), last = await page.locator('button.phrase').count() - 1;
    // Drag over the second phrase in take 1.
    await page.mouse.move(L.x, R1.top + 4); await page.mouse.down(); await page.mouse.move(L.x, R1.y, { steps: 3 }); await page.mouse.move(L.x, R1.bottom - 4, { steps: 3 }); await page.mouse.up();
    const a = await kept(page);
    assert.deepEqual(a[1], [3, 1, 3]);
    assert.match(await page.textContent('#lanes .result'), /3 pieces/);
    // The upper cut goes down with the mouse, to the next gap between two words.
    const R = await lane(page, '.result');
    await page.mouse.move(R.x, R1.top); await page.mouse.down(); await page.mouse.move(R.x, R1.top + 20, { steps: 3 }); await page.mouse.move(R.x, R1.y, { steps: 4 }); await page.mouse.up();
    const b = await kept(page);
    assert.ok(b[0][0] > a[0][0] + 0.05 && b[0][1] === a[0][1], JSON.stringify([a, b]));
    await page.keyboard.press('Control+z'); assert.deepEqual(await kept(page), a);
    await page.keyboard.press('Control+z'); assert.deepEqual(await kept(page), [[], [3]]);
    await page.keyboard.press('Control+Shift+z'); assert.deepEqual(await kept(page), a);
    await page.click('#redo'); assert.deepEqual(await kept(page), b);
    // A cut pushed over the next one takes the piece away.
    await page.click('#undo');
    await page.mouse.move(R.x, R1.top); await page.mouse.down(); await page.mouse.move(R.x, R1.y, { steps: 4 }); await page.mouse.move(R.x, R1.bottom + 60, { steps: 4 }); await page.mouse.up();
    assert.deepEqual(await kept(page), [[], [3]]);
    // Phrase, then the number of a take. Then the whole part with a click on a name.
    await page.locator('button.phrase').nth(last).click(); await page.keyboard.press('2');
    assert.deepEqual((await kept(page))[1], [3, 2]);
    await page.keyboard.press('Escape'); await page.click('#lanes [data-take="1"]'); assert.deepEqual(await kept(page), [[], [1]]);
    await page.click('#message button'); assert.deepEqual((await kept(page))[1], [3, 2]);
    // Playhead by hand; the film follows. Cut there, and another take for the piece.
    await page.click('#undo');
    const T = await page.evaluate(() => { const r = document.getElementById('wave').getBoundingClientRect(); return { x: r.x + 20, y: r.y, h: r.height }; });
    await page.mouse.move(T.x, T.y + T.h * 0.3); await page.mouse.down(); await page.mouse.move(T.x, T.y + T.h * 0.6, { steps: 5 }); await page.mouse.up();
    const head = await page.evaluate(() => { const [m, s] = document.querySelector('#now b').textContent.split(':'); return m * 60 + +s; });
    await page.waitForFunction(h => Math.abs(document.getElementById('video').currentTime - h) < 0.15, head, { timeout: 3000 });
    await page.keyboard.press('c'); const c = await kept(page); assert.ok(near(c[0][0], head, 0.6) && c[1].length === 2, JSON.stringify([c, head]));
    await page.click('#undo');
    // Zoom keeps the playhead in sight.
    const tall = () => page.evaluate(() => document.getElementById('sheet').offsetHeight), h0 = await tall();
    await page.click('#zoomIn'); await page.keyboard.press('+'); assert.ok(await tall() > h0 * 1.7);
    const y = await page.evaluate(() => document.querySelector('#now').getBoundingClientRect().top); assert.ok(y > T.y - 2 && y < T.y + T.h + 2);
    await page.click('#fitFilm'); assert.equal(await page.locator('.nr').count(), 3); await page.click('#fitPart'); assert.ok(near(await tall(), h0, 2));
    // Another take while it plays: it goes on, not from the start.
    await page.keyboard.press('Home'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('ArrowUp');
    await page.keyboard.press('p'); await page.waitForSelector('body[data-state=take]'); await page.waitForTimeout(700);
    const time = () => page.evaluate(() => +document.querySelector('#now b').textContent.split(':')[1]), t1 = await time();
    await page.keyboard.press('2'); await page.waitForTimeout(250);
    assert.equal(await page.getAttribute('body', 'data-state'), 'take'); assert.ok(await time() >= t1, 'goes on'); assert.deepEqual(await kept(page), [[], [2]]);
    await page.keyboard.press('Escape'); await idle(page);
    // The example instead of the takes.
    await page.click('#lanes .guide'); assert.equal(await page.getAttribute('#lanes .guide', 'aria-pressed'), 'true');
    // Everything is still there after loading again.
    await page.reload(); await page.waitForSelector('#text .stress', { state: 'visible' }); await page.waitForTimeout(300); await page.keyboard.press('ArrowUp'); await page.waitForSelector('#lanes .take'); assert.equal(await page.getAttribute('#lanes [data-take="2"]', 'aria-pressed'), 'true');
    // One take alone, without choosing it.
    await page.click('#lanes .hear >> nth=0'); await page.waitForSelector('body[data-state=take]'); await page.keyboard.press('Escape'); await idle(page); assert.deepEqual(await kept(page), [[], [2]]);
    // Takes from before there were tracks have no wave and no times: both are made again.
    const old = drop => page.evaluate(drop => new Promise(ok => { const q = indexedDB.open('voicebooth'); q.onsuccess = () => { const tx = q.result.transaction('takes', 'readwrite'), st = tx.objectStore('takes'), all = st.getAll(); let n = 0; all.onsuccess = () => { for (const t of all.result) { if (t.wave && t.times) n++; if (drop) { delete t.wave; delete t.times; st.put(t); } } }; tx.oncomplete = () => { q.result.close(); ok(n); }; }; }), drop);
    assert.equal(await old(true), 3); await page.reload(); await page.waitForSelector('#text .stress', { state: 'visible' });
    for (let i = 0; i < 40 && await old() < 3; i++) await page.waitForTimeout(150);
    assert.equal(await old(), 3); assert.deepEqual(await kept(page), [[], [2]]);
    assert.deepEqual(errors, []);
  });

  test(name + ', phone: five takes, phrase by tap, cut by finger', { skip: !open, timeout: 90000 }, async t => {
    const s = await site(); t.after(() => s.close());
    const { page, errors } = await open(t, name === 'firefox' ? { viewport: PHONE.viewport, hasTouch: true } : PHONE);
    await page.goto(s.url); await page.tap('#tryDemo'); await page.waitForSelector('#text .stress', { state: 'visible' }); await page.waitForTimeout(400);
    await takes(page, 5, true);
    assert.match(await page.textContent('#toTakes'), /5 takes/);
    // A finger. Chromium gets real touches, with its own scrolling; the others pointer events, as this tool cannot touch and move there.
    const cdp = name === 'chromium' && await page.context().newCDPSession(page);
    const finger = async (points, { hold = 0, id = 1, up = true } = {}) => {
      const [first, ...rest] = points, last = points.at(-1), steps = rest.flatMap((q, i) => { const p = points[i]; return [1, 2, 3, 4].map(k => [p[0] + (q[0] - p[0]) * k / 4, p[1] + (q[1] - p[1]) * k / 4]); });
      if (cdp) {
        const send = (type, p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p[0], y: p[1] }] : [] });
        await send('touchStart', first); if (hold) await page.waitForTimeout(hold);
        for (const p of steps) { await send('touchMove', p); await page.waitForTimeout(16); }
        await send('touchEnd');
      } else {
        const send = (type, p) => page.evaluate(([type, x, y, id]) => { const e = document.elementFromPoint(x, y) || document.body; e.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', isPrimary: id === 1, bubbles: true, clientX: x, clientY: y })); }, [type, ...p, id]);
        await send('pointerdown', first); if (hold) await page.waitForTimeout(hold);
        for (const p of steps) await send('pointermove', p);
        if (up) await send('pointerup', last);
      }
      await page.waitForTimeout(60);
    };
    const onTakes = () => page.evaluate(() => document.body.classList.contains('comp'));
    // Swipes between the two screens; none from the edge, none while recording.
    await finger([[300, 250], [120, 256]]); assert.equal(await onTakes(), true, 'swipe to the takes');
    const S = await row(page, 0);
    await finger([[S.x - 30, S.y], [S.x + 160, S.y + 5]]); assert.equal(await onTakes(), false, 'swipe back over the script');
    await finger([[386, 250], [180, 250]]); assert.equal(await onTakes(), false, 'the edge belongs to the phone');
    await finger([[200, 200], [190, 420]]); assert.equal(await onTakes(), false, 'down is not a swipe');
    await page.tap('#record'); await recording(page); await finger([[300, 250], [120, 256]]); assert.equal(await page.getAttribute('body', 'data-state'), 'rec'); assert.equal(await onTakes(), false); await page.waitForTimeout(900); await page.tap('#record'); await idle(page);
    await page.tap('#toTakes'); await page.waitForSelector('#lanes .take'); await page.waitForTimeout(250);
    if (cdp) assert.deepEqual(await unfit(page), []);
    // The screen scrolls down for time; script, names and buttons stay.
    const top = () => page.evaluate(() => document.getElementById('roll').scrollTop), lanes = () => page.evaluate(() => document.querySelector('#lanes .result').getBoundingClientRect().top), y0 = await lanes(), L6 = await lane(page, '[data-take="6"]');
    const before = await kept(page);
    await page.tap('#zoomIn'); await page.tap('#zoomIn');
    if (cdp) { await finger([[L6.x, 420], [L6.x, 300]]); await page.waitForTimeout(400); } else await page.evaluate(() => { document.getElementById('roll').scrollTop = 100; });
    assert.ok(await top() > 20, 'a finger over a wave scrolls'); assert.equal(await lanes(), y0); assert.deepEqual(await kept(page), before, 'and changes nothing');
    // Part, place and chosen phrase stay when the screen changes.
    const r1 = await row(page, 1); assert.ok(r1.bottom - r1.top >= 52, 'a phrase is large enough');
    await page.touchscreen.tap(r1.x, r1.top + 20); await page.waitForSelector('button.phrase[aria-pressed=true]');
    const place = await top(); await page.tap('#toRecord'); await page.tap('#toTakes');
    assert.equal(await page.locator('button.phrase[aria-pressed=true]').count(), 1); assert.ok(near(await top(), place, 2));
    await page.tap('#lanes [data-take="5"]'); assert.deepEqual((await kept(page))[1], [6, 5, 6]);
    await page.tap('#zoomOut'); await page.tap('#zoomOut'); const r2 = await row(page, 1);
    await page.touchscreen.tap(r2.x, r2.y); await page.waitForFunction(() => !document.querySelector('button.phrase[aria-pressed=true]'));
    // Sideways the lanes come first, then the screen.
    assert.equal(await page.isVisible('#lanes [data-take="1"]'), false);
    const mid = (await row(page, 1)).y;
    for (let i = 0; i < 6 && !await page.isVisible('#lanes [data-take="1"]'); i++) await finger([[340, mid], [215, mid + 3]]);
    assert.equal(await page.isVisible('#lanes [data-take="1"]'), true); assert.equal(await onTakes(), true);
    await finger([[230, mid], [350, mid + 3]]); assert.equal(await onTakes(), true, 'the lanes go back first');
    await finger([[340, mid], [180, mid + 3]]);
    // Hold and move: a stretch in take 1.
    await page.evaluate(() => { document.getElementById('roll').scrollTop = 0; }); await page.waitForTimeout(500);
    const M = await lane(page, '[data-take="1"]'), r0 = await row(page, 0);
    await finger([[M.x, r0.top + 6], [M.x, r0.y], [M.x, r0.bottom - 8]], { hold: 450 });
    assert.deepEqual((await kept(page))[1], [1, 5, 6]); assert.ok(await top() < 3, 'no scrolling meanwhile');
    // A cut goes with the finger at once.
    const R = await lane(page, '.result'), q = await row(page, 1), was = await kept(page), low = Math.min(q.bottom, await page.evaluate(() => document.getElementById('roll').getBoundingClientRect().bottom) - 4);
    await finger([[R.x, q.top + 2], [R.x, q.y], [R.x, low - 30]]);
    const now = await kept(page); assert.ok(now[0][0] > was[0][0], JSON.stringify([was, now]));
    // Two fingers zoom.
    const tall = () => page.evaluate(() => document.getElementById('sheet').offsetHeight), h0 = await tall();
    if (cdp) { const two = (type, a, b) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: a ? [{ x: R.x, y: a, id: 0 }, { x: R.x + 20, y: b, id: 1 }] : [] }); await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: R.x, y: 300, id: 0 }] }); await two('touchStart', 300, 360); for (let k = 1; k < 6; k++) await two('touchMove', 300, 360 + k * 20); await two('touchEnd'); }
    else { await finger([[R.x, 300]], { up: false }); await finger([[R.x + 20, 360], [R.x + 20, 460]], { id: 2 }); await page.evaluate(() => dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, pointerType: 'touch' }))); }
    assert.ok(await tall() > h0 * 1.3, 'two fingers zoom'); assert.deepEqual(await kept(page), now);
    await page.tap('#undo'); assert.deepEqual(await kept(page), was);
    // The way back of the phone goes from the takes to recording.
    await page.goBack(); await page.waitForFunction(() => !document.body.classList.contains('comp')); assert.equal(await page.isVisible('#booth'), true);
    assert.deepEqual(errors, []);
  });
}
