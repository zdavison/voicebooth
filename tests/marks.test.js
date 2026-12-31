// The x at a take, the pencil in the script, and _word_ for a stressed word.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { site, engines, idle, recording, PHONE, temp, ROOT, menu, unfit } from './help.js';
import { parse, write, toggle } from '../app/stress.js';
import { roughBlocks, relay, linesOf, marksOf } from '../app/text.js';

test('_word_: what counts as a mark, and the way back', () => {
  for (const [typed, text, stress, back = typed] of [
    ['a _white,_ sail', 'a white, sail', [1], 'a _white_, sail'], ['a _white_, sail', 'a white, sail', [1]], ['_two words_ here', 'two words here', [0, 1]],
    ['one _ alone', 'one _ alone', []], ['a snake_case_word here', 'a snake_case_word here', []], ['an _open one', 'an _open one', []], ['closed_ here', 'closed_ here', []],
    ['_a_ _b_ c', 'a b c', [0, 1], '_a b_ c'], ['("_so_")', '("so")', [0]], ['_-_ b', '- b', [], '- b'], ['it _ends._', 'it ends.', [1], 'it _ends_.'], ['', '', []]]) {
    assert.deepEqual(parse(typed), { text, stress }, typed); assert.equal(write(text, stress), back); assert.deepEqual(parse(back), { text, stress });
  }
  assert.deepEqual(toggle('It has no captain,', 7, 9), { text: 'It has _no_ captain,', from: 7, to: 11 });
  assert.equal(toggle('It has _no_ captain,', 9, 9).text, 'It has no captain,'); assert.equal(toggle('It has no captain,', 7, 18).text, 'It has _no captain_,');
  // A new script, and the marks of one phrase.
  const [a, b] = roughBlocks('A _goose_ keeps the clock.\n\nShe pecks, and the train _leaves._', 10);
  assert.equal(a.text, 'A goose keeps the clock.'); assert.deepEqual([a.stress, b.stress], [[1], [5]]);
  const lines = linesOf(b), k = lines.length - 1, c = relay(b, lines, lines.map((_, i) => i === k ? [0] : null));
  assert.equal(c.text, b.text); assert.deepEqual([...c.words], [...b.words]); assert.deepEqual(marksOf(c)[k], [0]); assert.equal(relay(b, lines, lines.map(() => null)), b);
});

/** The first part as it is stored, and the number of sounds. */
const kept = page => page.evaluate(() => new Promise(ok => { const q = indexedDB.open('voicebooth'); q.onsuccess = () => {
  const tx = q.result.transaction(['state', 'takes', 'sounds']), all = tx.objectStore('takes').getAll(), st = tx.objectStore('state').get('demo'), n = tx.objectStore('sounds').count();
  tx.oncomplete = () => { q.result.close(); const v = Object.values(st.result.blocks)[0], num = Object.fromEntries(all.result.map(t => [t.id, t.number])); ok({ takes: all.result.map(t => t.number).sort(), sounds: n.result, result: v?.comp ? v.comp.takes.map(i => num[i]) : [num[v?.chosen] ?? null] }); };
}; }));
const text = (page, id) => page.evaluate(id => document.getElementById(id).textContent, id), marked = page => page.locator('#text .stress').allTextContents();
const until = async (page, want) => { let k; for (let i = 0; i < 30; i++) { k = await kept(page); if (JSON.stringify(k) === JSON.stringify(want)) return; await page.waitForTimeout(80); } assert.deepEqual(k, want); };

for (const [name, start] of Object.entries(engines())) {
  test(name + ', computer: delete with undo, pencil, stress, export', { skip: !start, timeout: 90000 }, async t => {
    const s = await site(); t.after(() => s.close());
    const { page, errors } = await start(t, { viewport: { width: 1280, height: 720 } });
    page.setDefaultTimeout(6000);
    await page.goto(s.url); await page.click('#tryDemo'); await page.waitForSelector('#text .stress', { state: 'visible' }); await page.waitForTimeout(400);
    const row = k => page.locator('button.phrase').nth(k), pen = k => page.locator('button.phrase + .pen').nth(k), drop = n => page.click(`#lanes [aria-label="Delete take ${n}"]`), off = () => page.keyboard.press('Escape');
    const take = async ms => { await page.keyboard.press('Space'); await recording(page); assert.equal(await page.locator('.pen:visible, .drop:visible').count(), 0); await page.waitForTimeout(ms); await page.keyboard.press('Space'); await idle(page); };
    for (let i = 0; i < 3; i++) await take(4100);
    await page.waitForTimeout(500);
    assert.equal(await page.locator('#lanes .drop').count(), 3);
    // Take 1 for the second phrase, take 3 for the rest.
    await row(1).click(); await page.keyboard.press('1'); await off(); await until(page, { takes: [1, 2, 3], sounds: 3, result: [3, 1, 3] });
    // A take that is not used, one that gives a piece, then the one with most of the result. Every time Undo brings all back.
    await drop(2); await until(page, { takes: [1, 3], sounds: 2, result: [3, 1, 3] }); assert.match(await text(page, 'message'), /^Take 2 deleted\. Undo$/);
    await page.click('#message button'); await until(page, { takes: [1, 2, 3], sounds: 3, result: [3, 1, 3] });
    await drop(1); await until(page, { takes: [2, 3], sounds: 2, result: [3] }); assert.match(await text(page, 'message'), /The result is take 3 now/);
    await page.keyboard.press('Control+z'); await until(page, { takes: [1, 2, 3], sounds: 3, result: [3, 1, 3] });
    await drop(3); await until(page, { takes: [1, 2], sounds: 2, result: [1] });
    await page.keyboard.press('Control+z'); await page.keyboard.press('Control+Shift+z'); await page.keyboard.press('Control+z'); await until(page, { takes: [1, 2, 3], sounds: 3, result: [3, 1, 3] });
    // The sound is there again, also after loading.
    await page.click('#listen'); await page.waitForSelector('body[data-state=take]'); await page.waitForTimeout(500); await off(); await idle(page);
    await drop(2); await until(page, { takes: [1, 3], sounds: 2, result: [3, 1, 3] });
    await page.reload(); await page.waitForSelector('#text .stress', { state: 'visible' }); await page.waitForTimeout(400); await page.keyboard.press('ArrowUp'); await page.waitForSelector('#lanes .take'); assert.equal(await page.locator('#lanes .take').count(), 2);

    // The pencil: seen on the row under the mouse and on the chosen one, and by keyboard.
    const seen = async (k, want) => { let v; for (let i = 0; i < 30; i++) { v = await pen(k).evaluate(e => +getComputedStyle(e).opacity); if (v === want) break; await page.waitForTimeout(50); } assert.equal(v, want); };
    await page.mouse.move(5, 5); await seen(0, 0); await row(0).hover(); await seen(0, 1); await page.mouse.move(5, 5);
    await row(2).click(); await page.mouse.move(5, 5); await seen(2, 1); await off(); await pen(1).focus(); await seen(1, 1);
    assert.equal(await pen(1).getAttribute('aria-label'), 'Rewrite: It has no captain,'); await page.keyboard.press('Enter'); await page.waitForSelector('#change', { state: 'visible' });

    // Stress only: the same words, no old takes, nothing to check.
    const syl = await text(page, 'changeSyl'), fit = await text(page, 'changeFit');
    assert.equal(await page.isVisible('#changeHint'), true);
    await page.fill('#changeText', 'It has _no_ captain,'); assert.equal(await text(page, 'changeSyl'), syl); assert.equal(await text(page, 'changeFit'), fit);
    await page.keyboard.press('Enter'); assert.deepEqual(await marked(page), ['bath.', 'no', 'crease.']); assert.equal(await page.locator('.phrase.behind').count(), 0); assert.doesNotMatch(await text(page, 'message'), /old words/); assert.doesNotMatch(await text(page, 'text'), /_/);
    await page.keyboard.press('Control+z'); assert.deepEqual(await marked(page), ['bath.', 'crease.']); await page.keyboard.press('Control+Shift+z'); assert.deepEqual(await marked(page), ['bath.', 'no', 'crease.']);
    await row(1).dblclick(); assert.equal(await page.inputValue('#changeText'), 'It has _no_ captain,'); assert.equal(await page.isVisible('#changeHint'), false);
    await page.click('#changeWas'); assert.equal(await page.inputValue('#changeText'), 'It has no captain,');
    // The button for phones, with the word selected.
    await page.evaluate(() => { const e = document.getElementById('changeText'); e.focus(); e.setSelectionRange(10, 17); }); await page.click('#changeStress'); assert.equal(await page.inputValue('#changeText'), 'It has no _captain_,'); await page.keyboard.press('Enter');
    // Words and stress together, and a stray underscore.
    await row(2).dblclick(); assert.equal(await page.inputValue('#changeText'), 'only a _crease_.'); await page.fill('#changeText', 'only _one small_ crease _ now.'); await page.keyboard.press('Enter');
    assert.deepEqual(await marked(page), ['bath.', 'captain,', 'one', 'small']); assert.equal(await page.locator('.phrase.behind').count(), 1);
    // The whole part.
    await menu(page, 'edit'); assert.equal(await page.inputValue('#editText'), 'A paper boat sets off across the _bath_. It has no _captain_, only _one small_ crease _ now.');
    await page.fill('#editText', 'A _paper_ boat sets off across the bath. It has no _captain_, only a _crease_.'); await page.click('#editSave'); assert.deepEqual(await marked(page), ['paper', 'captain,', 'crease.']); assert.equal(await page.locator('.phrase.behind').count(), 0);
    await page.reload(); await page.waitForSelector('#text .stress', { state: 'visible' }); await page.waitForTimeout(400); await page.keyboard.press('ArrowUp'); await page.waitForSelector('#lanes .take'); assert.deepEqual(await marked(page), ['paper', 'captain,', 'crease.']);

    // The zip: stress as its own data, never underscores in the words.
    await page.click('#exportTop'); await page.waitForSelector('#exportSave:enabled');
    const [d] = await Promise.all([page.waitForEvent('download'), page.click('#exportSave')]), dir = await temp(), zip = join(dir, 'x.zip'), out = join(dir, 'out'); await d.saveAs(zip);
    const r = spawnSync('python3', [ROOT + 'tools/import_takes.py', zip, out, '--allow-missing'], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr);
    assert.doesNotMatch(r.stdout, /Changed words|TEXT CHANGED/); assert.match(r.stdout, /Changed emphasis, same words:\n +block 1, phrase 1: "A paper boat sets off across the _bath_\." -> "A _paper_ boat sets off across the bath\."\n +block 1, phrase 2: .* -> "It has no _captain_,"/);
    for (const f of ['script.txt', 'timings.json']) assert.doesNotMatch(await readFile(join(out, f), 'utf8'), /_/, f);
    assert.deepEqual(JSON.parse(await readFile(join(out, 'script.json'))).stress[0], [1, 11, 14]); assert.match(await readFile(join(out, 'script-marked.txt'), 'utf8'), /^A _paper_ boat sets off across the bath\. It has no _captain_, only a _crease_\.\n/);
    assert.deepEqual(errors, []);
  });

  test(name + ', phone: the x and the pencil by finger', { skip: !start, timeout: 60000 }, async t => {
    const s = await site(); t.after(() => s.close());
    const { page, errors } = await start(t, name === 'firefox' ? { viewport: PHONE.viewport, hasTouch: true } : PHONE);
    await page.goto(s.url); await page.tap('#tryDemo'); await page.waitForSelector('#text .stress', { state: 'visible' }); await page.waitForTimeout(400);
    const places = () => page.locator('#text .phrase span').evaluateAll(a => a.map(e => { const r = e.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y - document.getElementById('text').getBoundingClientRect().y)]; })), before = await places();
    assert.ok(before.length > 10);
    // Large text: the pencil after the words. It goes while a take runs, and no word moves.
    assert.equal(await page.locator('div.phrase .pen').count(), 3);
    for (const n of [1, 2]) { await page.tap('#record'); await page.waitForSelector('body[data-state=wait]'); if (n === 1) { assert.deepEqual(await places(), before); assert.equal(await page.locator('.pen:visible').count(), 0); } await recording(page); await page.waitForTimeout(3000); await page.tap('#record'); await idle(page); }
    await page.locator('div.phrase .pen').nth(1).tap(); await page.waitForSelector('#change', { state: 'visible' }); assert.equal(await page.inputValue('#changeText'), 'It has no captain,');
    if (name === 'chromium') assert.deepEqual(await unfit(page), []);
    await page.evaluate(() => { const e = document.getElementById('changeText'); e.setSelectionRange(8, 8); }); await page.tap('#changeStress'); assert.equal(await page.inputValue('#changeText'), 'It has _no_ captain,'); await page.tap('#changeSave'); assert.deepEqual(await marked(page), ['bath.', 'no', 'crease.']);
    // The tracks: 44 by 44, apart from the name; the pencil does not lie on words.
    await page.tap('#toTakes'); await page.waitForSelector('#lanes .drop'); await page.waitForTimeout(300);
    const wrong = await page.evaluate(() => { const out = [], box = e => e.getBoundingClientRect(), meet = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
      const x = [...document.querySelectorAll('#lanes .drop')], p = [...document.querySelectorAll('button.phrase + .pen')];
      for (const e of [...x, ...p]) if (box(e).width < 43.5 || box(e).height < 43.5) out.push('small');
      for (const a of x) for (const b of document.querySelectorAll('#lanes .lane, #lanes .drop')) if (a !== b && meet(box(a), box(b))) out.push(a.ariaLabel + ' lies on ' + b.textContent);
      for (const a of p) for (const b of document.querySelectorAll('button.phrase span')) if (meet(box(a.firstElementChild), box(b))) out.push('a pencil lies on ' + b.textContent);
      return out; });
    assert.deepEqual(wrong, []); if (name === 'chromium') assert.deepEqual(await unfit(page), []);
    await page.locator('#lanes [aria-label="Delete take 2"]').tap(); await until(page, { takes: [1], sounds: 1, result: [1] });
    await page.tap('#undo'); await until(page, { takes: [1, 2], sounds: 2, result: [2] });
    // The last one: back to the text, and Undo is still offered.
    await page.locator('#lanes [aria-label="Delete take 2"]').tap(); await page.locator('#lanes [aria-label="Delete take 1"]').tap(); await until(page, { takes: [], sounds: 0, result: [null] });
    await page.locator('#message button').tap(); await until(page, { takes: [1], sounds: 1, result: [1] });
    assert.deepEqual(errors, []);
  });
}
