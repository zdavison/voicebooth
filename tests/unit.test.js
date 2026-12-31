import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { writeZip, readZip } from '../app/zip.js';
import { encodeWav, decodeWav, analyse, join } from '../app/sound.js';
import { reword, relay, linesOf, windowOf, phraseList, roughBlocks, tidy } from '../app/text.js';
import { gapsOf } from '../app/comp.js';
import { spoken, syllables, judge } from '../app/fit.js';
import { ROOT } from './help.js';

const demo = async () => JSON.parse(await (await (await readZip(new Blob([await readFile(ROOT + 'demo/demo.voicebooth')]))).get('project.json')()).text());
const ordered = b => b.words.every(([s, e], i) => e > s && (!i || s >= b.words[i - 1][1] - 1e-6));

test('zip round trip, names in UTF-8', async () => {
  const z = await readZip(await writeZip([['a/é.txt', 'hello'], ['b.bin', new Uint8Array([1, 2, 3])]]));
  assert.equal(await (await z.get('a/é.txt')()).text(), 'hello');
  assert.equal((await z.get('b.bin')()).size, 3);
  await assert.rejects(readZip(new Blob(['nothing here'])));
});
test('24-bit WAV keeps every sample to 1 part in 8 million', () => {
  const x = Float32Array.from({ length: 5000 }, (_, i) => Math.sin(i) * 0.999), y = decodeWav(encodeWav(x));
  assert.ok(x.every((v, i) => Math.abs(v - y[i]) < 1.3e-7));
  assert.deepEqual([...decodeWav(encodeWav(new Float32Array([1.5, -1.5])))].map(v => Math.round(v)), [1, -1]);
});
test('speech is found, a key press at the end is not speech', () => {
  const x = new Float32Array(48000 * 4);
  for (let i = 48000; i < 48000 * 3; i++) x[i] = 0.3 * Math.sin(i / 20);
  for (let i = 48000 * 3.7; i < 48000 * 3.72; i++) x[i] = 0.5 * Math.sin(i / 3);
  const { speech, problem } = analyse(x);
  assert.ok(Math.abs(speech[0] - 1) < 0.06 && Math.abs(speech[1] - 3) < 0.07, speech.join());
  assert.equal(problem, '');
  assert.match(analyse(new Float32Array(48000)).problem, /No voice/);
  assert.match(analyse(x.map(v => Math.max(-1, Math.min(1, v * 9)))).problem, /loud/);
  assert.match(analyse(x.map(v => v * 0.01)).problem, /quiet/);
});
test('a quiet last word is kept', () => {
  const x = new Float32Array(48000 * 3);
  for (let i = 24000; i < 96000; i++) x[i] = 0.3 * Math.sin(i / 20);
  for (let i = 100000; i < 115000; i++) x[i] = 0.025 * Math.sin(i / 20);
  assert.ok(analyse(x).speech[1] > 2.35);
});
test('changed words: same span, in order, phrases and marks move along', async () => {
  const b = (await demo()).blocks[0], old = b.words;
  for (const text of ['A small paper boat sets off across the bath. It has no captain, only a crease.', 'A paper boat leaves. It has no captain, only a very deep crease.', 'Nothing is the same here', 'Boat', b.text + ' And one more sentence that was not there before at all']) {
    const n = reword(b, text);
    assert.equal(n.words.map(w => w[2]).join(' '), text);
    assert.equal(phraseList(n).map(p => p.text).join(' '), text);
    assert.ok(ordered(n), text);
    assert.ok(Math.abs(n.words[0][0] - old[0][0]) < 1e-6 && Math.abs(n.words.at(-1)[1] - old.at(-1)[1]) < 1e-6);
    assert.ok(phraseList(n).every(p => p.to - p.from <= 9));
  }
  assert.equal(reword(b, b.text), b);
});
test('a rewritten phrase leaves the others and all edges where they are', async () => {
  for (const b of (await demo()).blocks) for (let k = 0; k < b.phrases.length; k++) for (const text of ['One.', 'a much longer phrase than the one that stood here, with far more words in it', '']) {
    const lines = linesOf(b).map((x, i) => i === k ? text : x);
    if (!lines.some(Boolean)) continue;
    const n = relay(b, lines), g = gapsOf(n.words);
    assert.deepEqual(linesOf(n), lines); assert.equal(n.text, lines.filter(Boolean).join(' ')); assert.ok(ordered(n)); assert.equal(g.length, n.words.length - 1);
    assert.ok(g.every((x, i) => i === 0 || x > g[i - 1]) && g.every((x, i) => x >= n.words[i][1] - 1e-6 && x <= n.words[i + 1][0] + 1e-6), 'gaps lie between the words');
    n.phrases.forEach((from, i) => { const [a, z] = windowOf(b, n.of[i]), to = (n.phrases[i + 1] ?? n.words.length) - 1; if (text) assert.ok(n.words[from][0] >= a && n.words[to][1] <= z); });
    if (text) phraseList(b).forEach((p, i) => { if (i !== k) assert.deepEqual(phraseList(n).filter((_, j) => n.of[j] === i).map(q => [q.start, q.end]), [[p.start, p.end]]); });
    assert.deepEqual(relay(b, linesOf(b)), b); assert.equal(n.breaths.every(i => i < n.words.length), true);
  }
});
test('numbers as they are spoken, syllables, and what fits', () => {
  for (const [a, b] of [['1940s', 'nineteen forties'], ['1954,', 'nineteen fifty four'], ['312', 'three hundred and twelve'], ['49%', 'forty nine percent'], ['3rd', 'third'], ['2,500', 'two thousand five hundred'], ['UK', 'u. k.'], ['well-known', 'well known']]) assert.equal(spoken(a), b);
  for (const [w, n] of [['captain', 2], ['every', 2], ['photographer', 4], ['walked', 1], ['wanted', 2], ['table', 2], ['nineteen', 2], ['ninety', 2], ['hundred', 2], ['every', 2], ['vegetables', 3], ['forever', 3], ['basement', 2], ['warehouse', 2], ['wavering', 3], ['the', 1], ['electricity', 5], ['caf\u00e9', 2]]) assert.equal(syllables(w), n, w);
  const film = [{ text: 'It has no captain,', length: 1.2, pause: 0.3 }, { text: 'only a crease.', length: 0.9, pause: 0.5 }], is = (a, b, more) => judge({ film, lines: [a, b], ...more });
  const same = is('It has no captain,', 'only a crease.');
  assert.deepEqual([...same.phrases.map(p => p.state), same.part.state], ['fits', 'fits', 'fits']);
  const long = is('It has no captain and no crew of any kind,', 'only a crease.');
  assert.equal(long.phrases[0].state, 'long'); assert.equal(long.phrases[0].slot, same.phrases[0].slot); assert.deepEqual([same.phrases[0].syl, same.phrases[0].was, same.phrases[0].need, same.phrases[0].slot], [5, 5, 1.2, 1.4]);
  // Letter by letter: the time there is stays, and numbers and state agree.
  const all = 'It has no captain and no crew of any kind, not in 1954';
  for (let i = 1; i <= all.length; i++) { const v = is(all.slice(0, i), 'only a crease.'); for (const x of [v.phrases[0], v.part]) assert.equal(x.state, x.need <= x.slot ? 'fits' : x.need <= x.slot * 1.2 + 1e-9 ? 'tight' : 'long'); assert.equal(v.phrases[0].slot, 1.4); } assert.equal(long.phrases[1].state, 'fits');
  // A slow reader has more time as long as the film can stretch, and too little if it cannot.
  const heard = [{ k: 0, text: film[0].text, length: 2, pause: 0.3, used: true }, { k: 1, text: film[1].text, length: 1.5, pause: 0.4, used: true }];
  assert.equal(is('It has no captain,', 'only a crease.', { heard }).part.state, 'fits');
  assert.equal(is('It has no captain,', 'only a crease.', { heard, fixed: true }).part.state, 'long');
  assert.equal(is('', 'only a crease.').phrases[0].syl, 0);
});
test('rough times fill the video', () => {
  const b = roughBlocks('One two three.\nStill one.\n\n\nFour five, six.', 10);
  assert.equal(b.length, 2);
  assert.equal(b[0].text, 'One two three. Still one.');
  assert.ok(b.every(ordered) && b[1].words[0][0] > b[0].words.at(-1)[1] && b[1].words.at(-1)[1] <= 9.5);
  assert.equal(roughBlocks('word', 1), null);
  assert.equal(tidy('  a \n b '), 'a b');
});
test('join keeps the planned gaps', () => {
  const tone = new Float32Array(48000 * 2).fill(0.5);
  const { samples, at } = join([{ samples: tone, speech: [0.5, 1.5], gap: 1, planned: 1 }, { speech: null, gap: 0.5, planned: 2 }, { samples: tone, speech: [0, 2], gap: 0.4, planned: 1 }], 0.9);
  assert.deepEqual(at, [[1, 2], [2.5, 4.5], [4.9, 6.9]]);
  assert.equal(samples.length, Math.round(7.8 * 48000));
  assert.equal(samples[48000 * 3], 0);
});
test('no em dashes in the interface', async () => {
  for (const f of ['.claude/skills/make-voicebooth-file/SKILL.md', '.claude/skills/make-voicebooth-file/format.md', 'index.html', 'app/app.js', 'app/mic.js', 'README.md']) assert.ok(!(await readFile(ROOT + f, 'utf8')).includes('\u2014'), f);
});

test('one version number everywhere', async () => {
  const { readFile, readdir } = await import('node:fs/promises'), root = new URL('..', import.meta.url), files = ['index.html', ...(await readdir(new URL('app', root))).map(f => 'app/' + f)];
  const found = new Set((await Promise.all(files.map(f => readFile(new URL(f, root), 'utf8')))).flatMap(x => [...x.matchAll(/\?v=(\d+)/g), ...x.matchAll(/const VERSION = '(\d+)'/g)].map(m => m[1])));
  assert.equal(found.size, 1, [...found].join());
});
