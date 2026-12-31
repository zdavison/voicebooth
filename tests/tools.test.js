// The Python programs: build, check, and what the check must find. Needs python3 and ffmpeg (or FFMPEG).
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { writeFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { temp, ROOT } from './help.js';
import { readZip, writeZip } from '../app/zip.js';

const run = (tool, ...args) => { const r = spawnSync('python3', [ROOT + `tools/${tool}.py`, ...args], { encoding: 'utf8' }); return { code: r.status, text: r.stdout + r.stderr }; };
const ffmpeg = process.env.FFMPEG || 'ffmpeg', skip = spawnSync(ffmpeg, ['-version']).status !== 0 && 'no ffmpeg';
const WORDS = 'A goose keeps the station clock. Nobody asked her to.\n\nShe pecks the glass at noon, and the train leaves.\n';

test('script only: a plain film, natural speed, and the check finds what is wrong', { skip, timeout: 60000 }, async () => {
  const dir = await temp(), at = n => join(dir, n);
  await writeFile(at('s.txt'), WORDS);
  await writeFile(at('sheet.md'), '| 1 | A **goose** keeps the station clock. / Nobody asked her to. | Dry. |\n| 2 | She pecks the glass at noon, / and the **train** leaves. | Lighter. |\n');
  const made = run('build_project', '--script', at('s.txt'), '--sheet', at('sheet.md'), '--title', 'Goose', '-o', at('g.voicebooth'));
  assert.equal(made.code, 0, made.text);
  assert.match(made.text, /a plain one was made/); assert.match(made.text, /all 20 words/); assert.doesNotMatch(made.text, /Note:/);
  const zip = await readZip(new Blob([await readFile(at('g.voicebooth'))])), film = await (await zip.get('video.mp4')()).arrayBuffer(), good = await (await zip.get('project.json')()).text();
  const p = JSON.parse(good);
  assert.deepEqual([p.blocks[0].stress, p.blocks[0].breaths, p.blocks[1].breaths], [[1], [6], [6]]);
  const broken = async (change, words, video = film) => {
    const q = JSON.parse(good); change(q);
    await writeFile(at('x.voicebooth'), Buffer.from(await (await writeZip([['project.json', JSON.stringify(q)], ['video.mp4', video]])).arrayBuffer()));
    const r = run('check_project', at('x.voicebooth'), '--script', at('s.txt'));
    assert.equal(r.code, 1, r.text); assert.match(r.text, words); assert.doesNotMatch(r.text, /Traceback/);
  };
  await broken(q => { q.blocks[0].words[2][2] = 'keep'; q.blocks[0].text = q.blocks[0].text.replace('keeps', 'keep'); }, /words differ from the script: 'keeps' became 'keep'/);
  await broken(q => { q.blocks[1].words[3][0] = 0.2; }, /but the word before ends/);
  await broken(q => { q.blocks[1].words.at(-1)[1] = 99; }, /but the video ends/);
  await broken(q => { q.blocks[0].phrases = [1]; }, /phrases/);
  await broken(q => { q.guide = true; }, /no sound/);
  await broken(q => {}, /video/, new ArrayBuffer(500));
  await broken(q => {}, /does not play to its end|cannot be read/, film.slice(0, film.byteLength - 4000));
});

test('_word_ in the script: stressed, never in the words, and stronger than the sheet', { skip, timeout: 60000 }, async () => {
  const dir = await temp(), at = n => join(dir, n);
  await writeFile(at('s.txt'), WORDS.replace('station clock.', '_station clock._').replace('the glass', 'the snake_glass _ now'));
  await writeFile(at('sheet.md'), '| 1 | A **goose** keeps the station clock. Nobody asked her to. | Dry. |\n| 2 | She pecks the snake_glass _ now at noon, and the **train** leaves. | Lighter. |\n');
  const made = run('build_project', '--script', at('s.txt'), '--sheet', at('sheet.md'), '-o', at('g.voicebooth')); assert.equal(made.code, 0, made.text); assert.match(made.text, /words of the script are there/);
  const { blocks: [a, b] } = JSON.parse(await (await (await readZip(new Blob([await readFile(at('g.voicebooth'))]))).get('project.json')()).text());
  assert.deepEqual([a.stress, b.stress], [[4, 5], [10]]); assert.equal(a.text, 'A goose keeps the station clock. Nobody asked her to.'); assert.match(b.text, /snake_glass _ now/);
});

test('film and guide voice: the pauses give the times', { skip, timeout: 60000 }, async () => {
  const dir = await temp(), at = n => join(dir, n);
  await writeFile(at('s.txt'), WORDS);
  // Tones as a voice: four sentences or half sentences with pauses, over a film of 12 seconds.
  const spans = [[1, 3], [3.5, 4.6], [5.6, 7.4], [7.8, 9]], loud = spans.map(([a, z]) => `between(t,${a},${z})`).join('+');
  execFileSync(ffmpeg, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x336688:s=360x640:r=24:d=12', '-f', 'lavfi', '-i', `aevalsrc='0.3*sin(1400*t)*(${loud})':d=12:s=48000`, '-shortest', at('f.mp4')]);
  const made = run('build_project', '--script', at('s.txt'), '--video', at('f.mp4'), '--guide', at('f.mp4'), '-o', at('g.voicebooth'));
  assert.equal(made.code, 0, made.text);
  const [a, b] = JSON.parse(await (await (await readZip(new Blob([await readFile(at('g.voicebooth'))]))).get('project.json')()).text()).blocks;
  const near = (x, y) => assert.ok(Math.abs(x - y) < 0.1, `${x} is not ${y}`);
  near(a.words[0][0], 1); near(a.words[5][1], 3); near(a.words[6][0], 3.5); near(b.words[0][0], 5.6); near(b.words[5][1], 7.4); near(b.words.at(-1)[1], 9);
  // Places given by hand, and a script that does not fit.
  await writeFile(at('p.json'), JSON.stringify({ script: 's.txt', video: 'f.mp4', guide: false, starts: [2, [7, 10]], title: 'x', out: 'h.voicebooth' }));
  assert.match(run('build_project', at('p.json')).text, /2 +7\.00 to +10\.00/);
  await writeFile(at('p.json'), JSON.stringify({ script: 's.txt', video: 'f.mp4', starts: [2, 11.6] }));
  assert.match(run('build_project', at('p.json')).text, /no room for block 2/);
});
