// Other words for one phrase: the bar, saving, undo, recording only that phrase, old takes, reload, export.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { site, engines, idle, recording, PHONE, unfit, temp, ROOT, menu } from './help.js';

/** What the page keeps for the first part: {lines, cuts, takes (numbers), all: takes with number, only and text}. */
const kept = page => page.evaluate(() => new Promise(ok => { const q = indexedDB.open('voicebooth'); q.onsuccess = () => {
  const tx = q.result.transaction(['state', 'takes']), all = tx.objectStore('takes').getAll(), st = tx.objectStore('state').get('demo');
  tx.oncomplete = () => { q.result.close(); const n = Object.fromEntries(all.result.map(t => [t.id, t.number])), v = st.result.blocks[all.result[0].block];
    ok({ lines: v.lines || null, cuts: v.comp?.cuts || [], takes: v.comp ? v.comp.takes.map(id => n[id]) : [n[v.chosen]], all: all.result.map(t => [t.number, t.only ?? null, t.text]) }); };
}; }));
const text = (page, id) => page.evaluate(id => document.getElementById(id).textContent, id);
const NEW = 'It has a small captain,';
async function open(page, url, tap) { await page.goto(url); await (tap ? page.tap('#tryDemo') : page.click('#tryDemo')); await page.waitForSelector('#text .stress', { state: 'visible' }); await page.waitForTimeout(400); }

for (const [name, start] of Object.entries(engines())) {
  test(name + ', computer: rewrite, record the phrase, old takes, undo, export', { skip: !start, timeout: 90000 }, async t => {
    const s = await site(); t.after(() => s.close());
    const { page, errors } = await start(t, { viewport: { width: 1280, height: 720 } });
    await open(page, s.url);
    const take = async ms => { await page.keyboard.press('Space'); await recording(page); await page.waitForTimeout(ms); await page.keyboard.press('Space'); await idle(page); }, row = k => page.locator('button.phrase').nth(k);
    // Before any take the guide voice is the measure. There is nothing yet to record a phrase into.
    await row(1).dblclick(); await page.waitForSelector('#change', { state: 'visible' });
    assert.equal(await page.inputValue('#changeText'), 'It has no captain,'); assert.match(await text(page, 'changeFit'), /^1\.\d of 1\.\d s, fits$/); assert.equal(await page.isVisible('#changeRecord'), false);
    await page.keyboard.press('Escape'); assert.equal(await page.isVisible('#change'), false);
    await take(4500); await take(4200); await page.waitForTimeout(600);
    // The bar follows every key. Space and letters are only text here.
    await row(1).click(); await page.keyboard.press('e'); await page.waitForSelector('#change', { state: 'visible' });
    await page.keyboard.press('End'); await page.keyboard.type(' and nobody knows in 1954 why that is so');
    assert.match(await text(page, 'changeFit'), /^[\d.]+ of [\d.]+ s, too long$/); assert.match(await text(page, 'changePart'), /^Whole part: [\d.]+ of [\d.]+ s, too long$/); assert.equal(await text(page, 'changeSyl'), '20 syllables, was 5'); const room = (await text(page, 'changeFit')).split(' ')[2]; assert.equal(await page.getAttribute('body', 'data-state'), 'idle');
    await page.click('#changeWas'); assert.match(await text(page, 'changeFit'), /s, fits$/); assert.equal((await text(page, 'changeFit')).split(' ')[2], room, 'the time there is stays'); assert.equal(await text(page, 'changeSyl'), '5 syllables');
    await page.fill('#changeText', ''); assert.match(await text(page, 'changeFit'), /left out/);
    await page.fill('#changeText', NEW); await page.keyboard.press('Enter');
    let k = await kept(page); assert.deepEqual([k.lines[1], k.takes], [NEW, [2]]);
    assert.match(await text(page, 'message'), /old words/); assert.equal(await page.locator('.phrase.behind').count(), 1); assert.equal(await page.locator('#lanes .take small', { hasText: 'old words' }).count(), 2);
    // Undo and redo bring the words back, too.
    await page.keyboard.press('Control+z'); assert.match(await text(page, 'text'), /no captain/); assert.equal((await kept(page)).lines, null); assert.equal(await page.locator('.phrase.behind').count(), 0);
    await page.keyboard.press('Control+Shift+z'); assert.match(await text(page, 'text'), /small captain/);
    // A take with the old words is not used for the phrase without a question.
    await row(1).click(); if (await row(1).getAttribute('aria-pressed') !== 'true') await row(1).click();
    await page.keyboard.press('1'); assert.match(await text(page, 'message'), /Take 1 has the old words here/); assert.deepEqual((await kept(page)).takes, [2]);
    await page.click('#message button'); assert.deepEqual((await kept(page)).takes, [2, 1, 2]); await page.keyboard.press('Control+z');
    // Only this phrase: the film waits at its first word, the take goes to its place.
    await row(1).click(); await page.keyboard.press('r'); await recording(page);
    assert.equal(await page.locator('.phrase.aside').count(), 2); const at = await page.evaluate(() => document.getElementById('video').currentTime); assert.ok(at > 2.9 && at < 3.9, String(at));
    await page.waitForTimeout(2300); await page.keyboard.press('Space'); await idle(page);
    k = await kept(page); assert.deepEqual(k.takes, [2, 3, 2]); assert.deepEqual(k.all[2], [3, 1, NEW]); assert.equal(await page.locator('.phrase.behind').count(), 0);
    // Another take for the whole part leaves the new words in; the phrase take cannot be used elsewhere.
    await page.keyboard.press('Escape'); await page.click('#lanes [data-take="1"]'); assert.deepEqual((await kept(page)).takes, [1, 3, 1]);
    await row(2).click(); await page.keyboard.press('3'); assert.match(await text(page, 'message'), /has only/); assert.deepEqual((await kept(page)).takes, [1, 3, 1]); await page.keyboard.press('Escape');
    await page.keyboard.press('p'); await page.waitForSelector('body[data-state=take]'); await page.waitForTimeout(600); await page.keyboard.press('Escape'); await idle(page);
    // A finished film is a harder measure; words are kept when something else is clicked.
    await menu(page, 'fixed'); await page.click('#menu [data-close]');
    await row(0).hover(); await page.locator('button.phrase + .pen').nth(0).click(); await page.fill('#changeText', 'A paper boat sets off across the wide and cold and endless bath of my grandmother.'); assert.match(await text(page, 'changeFit'), /too long for the film/);
    await page.fill('#changeText', 'A paper boat sets off across a bath.'); await page.click('#title'); assert.equal(await page.isVisible('#change'), false); assert.match((await kept(page)).lines[0], /a bath\.$/);
    // Everything is there after loading again.
    const before = await kept(page);
    await page.reload(); await page.waitForSelector('#text .stress', { state: 'visible' }); await page.waitForTimeout(400); await page.keyboard.press('ArrowUp'); await page.waitForSelector('#lanes .take');
    assert.deepEqual(await kept(page), before); assert.match(await text(page, 'text'), /small captain/); assert.equal(await page.locator('.phrase.behind').count(), 1);
    await page.click('#more'); assert.equal(await page.isChecked('#fixed'), true); await page.click('#menu [data-close]');
    // The zip and the program that reads it.
    await page.click('#exportTop'); assert.match(await text(page, 'exportList'), /one phrase has the old words/); await page.waitForSelector('#exportSave:enabled');
    const [d] = await Promise.all([page.waitForEvent('download'), page.click('#exportSave')]), dir = await temp(), zip = join(dir, 'x.zip'); await d.saveAs(zip);
    const r = spawnSync('python3', [ROOT + 'tools/import_takes.py', zip, join(dir, 'out'), '--allow-missing'], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /block 1, phrase 2: "It has no captain," -> "It has a small captain,"\n/);
    assert.match(r.stdout, /phrase 1: "A paper boat sets off across the bath\." -> "A paper boat sets off across a bath\."\n +NOT RECORDED: the voice says "A paper boat sets off across the bath\."/);
    assert.match(spawnSync('cat', [join(dir, 'out/script.txt')], { encoding: 'utf8' }).stdout, /across the bath\. It has a small captain, only/);
    await page.click('#export [data-close]');
    // Without the takes of the whole part a phrase alone is no result.
    for (const n of [1, 2]) { await menu(page, 'takesList'); await page.click(`li[data-take="${n}"] .delete`); await page.waitForFunction(n => !document.querySelector(`#takes li[data-take="${n}"]`), n); await page.click('#takesBox [data-close]'); }
    await page.waitForTimeout(200); assert.deepEqual((await kept(page)).takes, [undefined]);          // nothing chosen
    assert.deepEqual(errors, []);
  });

  test(name + ', computer: the box shows all its words at every size, 1 to 6 takes', { skip: !start, timeout: 90000 }, async t => {
    const s = await site(); t.after(() => s.close());
    const { page, errors } = await start(t, { viewport: { width: 1280, height: 720 } });
    await open(page, s.url);
    await page.keyboard.press('Space'); await recording(page); await page.waitForTimeout(3000); await page.keyboard.press('Space'); await idle(page); await page.waitForTimeout(700);
    await page.click('#more'); await page.click('#fixed'); await page.click('#menu [data-close]');             // the longest words: too long for the film
    for (let n = 1; n <= 6; n++) {
      if (n > 1) {                                         // a copy of the take
        await page.evaluate(n => new Promise((ok, no) => { const q = indexedDB.open('voicebooth'); q.onsuccess = () => { const tx = q.result.transaction(['takes', 'sounds'], 'readwrite'), T = tx.objectStore('takes'), S = tx.objectStore('sounds'), all = T.getAll();
          all.onsuccess = () => { const a = all.result[0], id = a.id + '-' + n, w = S.get(a.id); w.onsuccess = () => { S.keyPath ? S.put({ ...w.result, id }) : S.put(w.result, id); T.put({ ...a, id, number: n, made: a.made + n }); }; };
          tx.oncomplete = () => { q.result.close(); ok(); }; tx.onerror = () => no(tx.error); }; }), n);
        await page.reload(); await page.waitForSelector('#text .stress', { state: 'visible' }); await page.waitForTimeout(250); await page.keyboard.press('ArrowUp'); await page.waitForSelector(`#lanes .take, #lanes .further`);
      }
      assert.match(await page.textContent('#toTakes'), new RegExp('^' + n + ' take'));
      for (const [width, height] of [[1000, 560], [1024, 768], [1280, 720], [1440, 900], [1512, 860]]) {
        await page.setViewportSize({ width, height }); await page.waitForTimeout(80);
        const last = await page.locator('button.phrase').count() - 1;
        for (const k of [0, last]) {
          await page.locator('button.phrase').nth(k).dblclick(); await page.fill('#changeText', 'a much longer phrase than the one that stood here, with far more words in it than there is time for');
          const wrong = await page.evaluate(() => {
            const out = [], box = document.getElementById('change').getBoundingClientRect(), roll = document.getElementById('roll').getBoundingClientRect(), all = [...document.querySelectorAll('#change button, #change p, #changeText, #gauge')].filter(e => !e.hidden).map(e => [e.id, e.getBoundingClientRect(), e]);
            const inside = (r, b, d = 1) => r.left >= b.left - d && r.right <= b.right + d && r.top >= b.top - d && r.bottom <= b.bottom + d;
            if (!inside(box, roll, 2)) out.push('the box is outside the tracks');
            for (const [id, r, e] of all) {
              if (!inside(r, box)) out.push(id + ' leaves the box');
              if (e.tagName === 'TEXTAREA' || !e.textContent.trim()) continue;
              const x = document.createRange(); x.selectNodeContents(e); if (!inside(x.getBoundingClientRect(), r)) out.push(id + ': its text is cut');
              if (e.tagName === 'P' && x.getClientRects().length && r.height > 30) out.push(id + ' has two lines');
            }
            all.forEach(([a, r], i) => all.slice(i + 1).forEach(([b, q]) => { if (r.left < q.right - 0.5 && q.left < r.right - 0.5 && r.top < q.bottom - 0.5 && q.top < r.bottom - 0.5) out.push(a + ' lies over ' + b); }));
            return all.length === 10 ? out : [...out, 'parts: ' + all.map(a => a[0])];
          });
          assert.deepEqual(wrong, [], `${width} x ${height}, ${n} takes, phrase ${k + 1}`); assert.match(await text(page, 'changeFit'), /too long for the film/);
          await page.keyboard.press('Escape');
        }
      }
    }
    assert.deepEqual(errors, []);
  });

  test(name + ', phone: tap a phrase, write, record it', { skip: !start, timeout: 80000 }, async t => {
    const s = await site(); t.after(() => s.close());
    const { page, errors } = await start(t, name === 'firefox' ? { viewport: PHONE.viewport, hasTouch: true } : PHONE);
    await open(page, s.url, true);
    const take = async ms => { await page.tap('#record'); await recording(page); await page.waitForTimeout(ms); await page.tap('#record'); await idle(page); };
    await take(4300); await page.waitForTimeout(500);
    await page.locator('.phrase').nth(1).tap(); await page.waitForSelector('#change', { state: 'visible' });
    if (name === 'chromium') assert.deepEqual(await unfit(page), []);
    // The box takes the whole screen (write.test.js has the keyboard).
    const box = await page.locator('#change').boundingBox(); assert.ok(box.y === 0 && box.height === PHONE.viewport.height, JSON.stringify(box));
    await page.fill('#changeText', NEW); await page.evaluate(() => history.back()); await page.waitForSelector('#change', { state: 'hidden' }); assert.match(await text(page, 'text'), /no captain/);
    await page.locator('.phrase').nth(1).tap(); await page.fill('#changeText', NEW); await page.tap('#changeRecord'); await recording(page); await page.waitForTimeout(2300); await page.tap('#record'); await idle(page);
    const k = await kept(page); assert.deepEqual([k.takes, k.lines[1], k.all[1]], [[1, 2, 1], NEW, [2, 1, NEW]]);
    await page.tap('#listen'); await page.waitForSelector('body[data-state=take]'); await page.waitForTimeout(500); await page.tap('#record'); await idle(page);
    await page.tap('#toTakes'); await page.waitForSelector('#lanes .take'); await page.locator('button.phrase').nth(2).tap(); await page.locator('button.phrase + .pen').nth(2).tap(); assert.equal(await page.inputValue('#changeText'), 'only a _crease_.');
    if (name === 'chromium') assert.deepEqual(await unfit(page), []);
    await page.fill('#changeText', 'only one crease.'); await page.tap('#changeSave'); assert.equal((await kept(page)).lines[2], 'only one crease.'); assert.equal(await page.locator('.phrase.behind').count(), 1);
    await page.tap('#undo'); assert.equal(await page.locator('.phrase.behind').count(), 0);
    // While a take runs, a tap on the words does nothing.
    await page.tap('#toRecord'); await page.tap('#record'); await recording(page); await page.locator('.phrase').nth(0).tap(); assert.equal(await page.isVisible('#change'), false); await page.waitForTimeout(900); await page.tap('#record'); await idle(page);
    assert.deepEqual(errors, []);
  });
}
