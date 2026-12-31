import { readZip, writeZip } from './zip.js';
import { RATE, encodeWav, decodeWav, analyse, join } from './sound.js';
import { tidy, roughBlocks, reword, phraseList, keyOf } from './text.js';
import * as store from './store.js';
import { Mic, IOS, PHONE, soundFor } from './mic.js';
import { Player, seek } from './player.js';

const $ = id => document.getElementById(id);
const LEAD = 0.5;          // seconds of film before the first word of a block
const PRE = 0.5;           // seconds of sound kept from before the picture starts, for early voices
const body = document.body, video = $('video'), film = $('film');
const mic = new Mic(), player = new Player(video), filmPlayer = new Player(film);

let project = null;        // {id, title, guide, length, blocks: [{key, first, now, takes, chosen}]}
let current = 0;           // block on screen
let state = 'idle';        // idle | count | rec | guide | take | busy
let speed = 1, hear = false, url = '', guideTrack = null, saving = true, lock = null;
let session = null;        // what is being recorded or shown now
let warning = '';          // what the browser says about keeping takes, shown once after a take
let armed = false;         // the user has turned the microphone on; it may sleep between takes
const LONGEST = 300;       // seconds; a forgotten recording stops here
const small = matchMedia('(max-width: 800px), (pointer: coarse) and (max-height: 500px)');   // the same query as in style.css

const node = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const secs = s => s.toFixed(1) + ' s';
const block = () => project.blocks[current];
const done = b => !!chosen(b);
const soundOf = async t => t.wav ?? await store.get('sounds', t.id);
const chosen = b => b.takes.find(t => t.id === b.chosen) || null;
const wait = ms => new Promise(r => setTimeout(r, ms));
function against(d) {
  return Math.abs(d) < 0.15 ? 'on time' : `${secs(Math.abs(d))} ${d > 0 ? 'longer' : 'shorter'}`;
}
/** The words and times that belong to a take. */
const wordsOf = (b, take) => take ? reword(b.first, take.text) : b.now;
const planned = b => b.first.words.at(-1)[1] - b.first.words[0][0];
const gapBefore = i => i ? Math.max(0.1, project.blocks[i].first.words[0][0] - project.blocks[i - 1].first.words.at(-1)[1]) : project.blocks[0].first.words[0][0];
const tail = () => Math.max(0.3, project.length - project.blocks.at(-1).first.words.at(-1)[1]);
/** The part of the film that belongs to a block. */
function clip(i) {
  const b = project.blocks[i], next = project.blocks[i + 1];
  return [Math.max(0, b.first.words[0][0] - LEAD), next ? next.first.words[0][0] - 0.1 : project.length - 0.05];
}

/* ---------- Opening a project ---------- */

async function loadProject(file, demo = false) {
  let files, p;
  try {
    file = new Blob([await file.arrayBuffer()]);          // own copy: a phone may remove the picked file later
    files = await readZip(file);
    p = JSON.parse(await (await files.get('project.json')()).text());
  } catch { throw new Error('This is not a voicebooth project file.'); }
  if (p.format !== 'voicebooth-project' || p.version !== 1 || !files.has(p.video) || !p.blocks?.length) throw new Error('This project file has an unknown format.');
  if (p.blocks.some(b => !b.words?.length || b.words.length !== b.text.split(/\s+/).length || !b.phrases?.length)) throw new Error('This project file is damaged.');
  const clipBlob = (await files.get(p.video)()).slice(0, undefined, /\.webm$/i.test(p.video) ? 'video/webm' : 'video/mp4');
  const seen = {};
  const blocks = p.blocks.map(b => {
    const n = seen[b.text] = (seen[b.text] || 0) + 1;
    const first = { hint: '', say: [], breaths: [], stress: [], ...b };
    return { key: keyOf(b.text) + (n > 1 ? '-' + n : ''), first, now: first, takes: [], chosen: null, byHand: false };
  });
  const next = { ...p, blocks, old: [], file, demo };
  saving = true;
  try {
    const [saved, takes] = [await store.get('state', p.id), await store.takesOf(p.id)];
    for (const t of takes.sort((a, b) => a.made - b.made)) (blocks.find(b => b.key === t.block)?.takes ?? next.old).push(t);
    for (const b of blocks) {
      const s = saved?.blocks?.[b.key];
      if (s?.text) b.now = reword(b.first, s.text);
      b.chosen = b.takes.some(t => t.id === s?.chosen) ? s.chosen : b.takes.findLast(t => !t.cut)?.id ?? null;
      b.byHand = !!s?.byHand;
    }
    speed = saved?.speed || 1;
  } catch { saving = false; }
  // The video must play here before anything else is shown.
  const link = URL.createObjectURL(clipBlob);
  await new Promise((ok, no) => {
    const late = setTimeout(ok, 6000);                     // some phones load nothing before the first tap
    video.onloadedmetadata = () => { clearTimeout(late); ok(); };
    video.onerror = () => { clearTimeout(late); no(new Error('This browser cannot play the video in the project.')); };
    video.src = link;
    video.load();
  }).catch(e => { URL.revokeObjectURL(link); throw e; });
  video.onerror = null;
  video.onloadedmetadata = shape;
  if (saving) try {
    await store.putProject({ id: p.id, title: p.title, file, opened: Date.now() });
    navigator.storage?.persist?.().catch(() => {});
  } catch { saving = false; }
  if (url) URL.revokeObjectURL(url);
  url = link;
  guideTrack = null;
  project = next;
  project.videoBlob = clipBlob;
  shape();
  body.dataset.view = 'booth';
  document.title = p.title + ' | voicebooth';
  current = Math.max(0, blocks.findIndex(b => !done(b)));
  if (!history.state?.booth) history.pushState({ booth: true }, '');
  try { if (saving) sessionStorage.voicebooth = p.id; } catch {}
  store.safety().then(t => { $('storage').textContent = $('exportStorage').textContent = warning = t; });
  say(saving ? intro() : 'This browser window cannot store takes. Export before you close it.', !saving);
  show();
}

function shape() {
  const ratio = video.videoWidth / video.videoHeight || 0.5625;
  document.documentElement.style.setProperty('--ratio', ratio);
  $('picture').classList.toggle('wide', ratio > 1);
}

/** A phone may drop the page while you use another app. It then opens again where you were. */
async function reopen() {
  let id;
  try { id = sessionStorage.voicebooth; delete sessionStorage.voicebooth; } catch {}
  if (!id) return;
  body.classList.add('loading');
  try { const p = await store.get('projects', id); if (p) await loadProject(store.fileOf(p)); } catch {}
  body.classList.remove('loading');
}

async function open(file) {
  startError('');
  body.classList.add('loading');
  try { await loadProject(file); } catch (e) { startError(e.message); } finally { body.classList.remove('loading'); }
}
function startError(text) { $('startError').hidden = !text; $('startError').textContent = text; }

async function showRecent() {
  try {
    const [projects, takes] = [await store.all('projects'), await store.all('takes')];
    $('openFile').classList.toggle('primary', !projects.length);
    $('recent').replaceChildren(...projects.sort((a, b) => b.opened - a.opened).slice(0, 4).map((p, i) => {
      const n = takes.filter(t => t.project === p.id).length;
      return node('li', {}, node('button', { className: i ? '' : 'primary', onclick: () => open(store.fileOf(p)) }, 'Continue ' + p.title, node('small', { textContent: n === 1 ? '1 take' : n + ' takes' })));
    }));
  } catch { $('recent').replaceChildren(); }
}

async function saveState() {
  if (!saving) return;
  try {
    await store.put('state', { id: project.id, speed, blocks: Object.fromEntries(project.blocks.map(b =>
      [b.key, { text: b.now === b.first ? null : b.now.text, chosen: b.chosen, byHand: b.byHand }])) });
  } catch { storageFailed(); }
}
function storageFailed() { saving = false; say('The browser could not store this. Export before you close the page.', true); }

/* ---------- The screen ---------- */

function intro() {
  const left = project.blocks.filter(b => !done(b)).length, n = project.blocks.length;
  return !left ? 'Every block has a take. Play the film, then export.'
    : left < n ? `${left} of ${n} blocks still ${left === 1 ? 'needs' : 'need'} a take.`
    : `Record ${n === 1 ? 'this block' : `these ${n} blocks`}, then send the zip back.${small.matches ? '' : ' Lean on the underlined words.'}`;
}

function setState(s) {
  state = body.dataset.state = s;
  const run = s === 'rec' || s === 'guide' || s === 'take', stage = run || s === 'count', was = 'stage' in body.dataset;
  if (stage) body.dataset.stage = ''; else delete body.dataset.stage;
  if (project && stage !== was && small.matches) { $('sheet').scrollTop = 0; fit(); }
  if (run) body.dataset.run = ''; else delete body.dataset.run;
  buttons();
}
function say(text, warn = false, ...extra) {
  $('message').className = warn ? 'warn' : '';
  $('message').replaceChildren(text, ...extra);
  $('message').hidden = !text && small.matches;
}

function buttons() {
  const on = mic.on || armed, idle = state === 'idle', all = session?.all, listening = state === 'guide' || state === 'take';
  body.dataset.mic = on ? 'on' : 'off';
  body.dataset.asleep = String(on && !mic.on);
  const label = (b, text, key) => b.replaceChildren(text, ...(key ? [node('kbd', { textContent: key })] : []));
  if (state === 'rec') label($('record'), all && current + 1 < project.blocks.length ? 'Next block' : 'Stop', 'Space');
  else if (state === 'count') label($('record'), 'Get ready');
  else if (listening && small.matches) label($('record'), 'Stop');
  else label($('record'), !on ? 'Turn on the microphone' : block()?.takes.length ? 'Record again' : 'Record', 'Space');
  label($('discard'), state === 'count' ? 'Cancel' : all ? 'Stop here' : 'Throw away', 'Esc');
  $('record').disabled = state === 'busy' || state === 'count';
  $('recordAll').textContent = `Record all ${project?.blocks.length} in one go`;
  $('recordAll').hidden = project?.blocks.length < 2;
  $('guide').textContent = state === 'guide' ? 'Stop' : project?.guide ? (small.matches ? 'Hear the guide' : 'Hear the guide voice') : 'Run through it';
  const last = project && project.blocks.every(done), after = project?.blocks.findIndex((b, i) => i > current && !done(b));
  $('next').textContent = last ? 'Play the film' : 'Next block';
  $('next').hidden = !idle || !block() || (!done(block()) && !last);
  $('next').classList.toggle('primary', !!block() && done(block()));
  $('next').onclick = () => last ? openPreview() : go(after > 0 ? after : project.blocks.findIndex(b => !done(b)));
  for (const id of ['recordAll', 'edit', 'more', 'previewOpen', 'exportOpen', 'erase', 'micSelect', 'speed']) $(id).disabled = !idle;
  $('guide').disabled = !idle && state !== 'guide';
  $('hearBox').hidden = !project?.guide;
  $('exportOpen').textContent = small.matches ? 'Send the zip' : 'Export';
  body.dataset.checking = String(!project?.blocks.some(b => b.takes.length));
}

let spans = [];
function drawText(b) {
  const phrases = phraseList(b), list = [];
  spans = b.words.map(([, , w], i) => node('span', { textContent: w, className: b.stress.includes(i) ? 'stress' : '' }));
  spans.forEach((s, i) => { if (b.breaths.includes(i)) list.push(node('i', { className: 'breath' })); list.push(s, ' '); });
  $('text').replaceChildren(...list);
  spans.phrases = phrases;
  fit();
}
/** The largest type at which the block fits. On a phone it never gets too small to read: a long block scrolls instead. */
function fit() {
  const box = $('text'), phone = small.matches;
  box.classList.remove('long');
  if (phone && !('stage' in body.dataset)) { box.style.fontSize = ''; return; }
  const least = phone ? 30 : 20;
  let lo = least, hi = phone ? 52 : 76;
  const fits = () => box.scrollHeight <= box.clientHeight + 1 && box.scrollWidth <= box.clientWidth + 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    box.style.fontSize = mid + 'px';
    if (fits()) lo = mid; else hi = mid - 1;
  }
  box.style.fontSize = lo + 'px';
  box.classList.toggle('long', lo === least && !fits());
  box.scrollTop = 0;
}
function highlight(b, t) {
  let w = -1;
  for (let i = 0; i < b.words.length && b.words[i][0] <= t; i++) w = i;
  const p = spans.phrases, k = Math.max(0, p.findLastIndex(x => w >= x.from));
  const over = t > b.words.at(-1)[1] + 0.25;
  // In a pause the coming phrase already stands out, so the voice can start on time.
  const cur = w >= 0 && p[k + 1] && t > p[k].end + 0.05 && w === p[k].to - 1 ? k + 1 : k;
  const mark = `${w}|${cur}|${over}`;
  if (spans.mark === mark) return;
  spans.mark = mark;
  spans.forEach((s, i) => {
    s.classList.toggle('now', i >= p[cur].from && i < p[cur].to);
    s.classList.toggle('next', !!p[cur + 1] && i >= p[cur + 1].from && i < p[cur + 1].to);
    s.classList.toggle('word', i === w && !over && cur === k);
  });
  const el = spans[p[cur].from], box = $('text');
  if (box.classList.contains('long')) box.scrollTo({ top: el.offsetTop - box.clientHeight / 4, behavior: 'smooth' });
}
function clearMarks() { spans.mark = ''; spans.forEach(s => s.classList.remove('now', 'next', 'word')); }

function bar(used, target) {
  const full = Math.max(target * 1.5, used), pc = x => 100 * x / full + '%';
  $('used').style.width = pc(Math.min(used, target));
  $('over').style.left = $('mark').style.left = pc(target);
  $('over').style.width = pc(Math.max(0, used - target));
  $('timeText').textContent = used > target + 0.05 ? `${secs(used - target)} over the plan` : used ? `${secs(used)} of ${secs(target)}` : `${secs(target)} planned`;
}

function show() {
  const b = block(), n = project.blocks.length;
  $('blocks').replaceChildren(...project.blocks.map((x, i) => {
    const e = node('button', { textContent: i + 1, className: done(x) ? 'has' : '', onclick: () => go(i) });
    e.setAttribute('aria-current', i === current);
    e.setAttribute('aria-label', `Block ${i + 1}${done(x) ? ', recorded' : ''}`);
    return e;
  }));
  $('blocks').children[current].scrollIntoView({ block: 'nearest', inline: 'nearest' });
  $('where').textContent = `Block ${current + 1} of ${n}` + (small.matches ? `, ${secs(planned(b))}` : '') + (b.now === b.first ? '' : ', words changed');
  $('hint').textContent = b.first.hint;
  const text = b.now.text.toLowerCase();
  $('say').replaceChildren(...b.first.say.filter(([w]) => text.includes(w.toLowerCase())).map(([w, how]) => node('span', {}, node('b', { textContent: w }), ': ' + how)));
  drawText(b.now);
  $('sheet').classList.toggle('review', b.takes.length > 0);
  bar(0, planned(b));
  $('takes').replaceChildren(...b.takes.map(t => takeRow(b, t)).reverse());
  $('sheet').scrollTop = 0;
  $('speed').value = Math.round(speed * 100);
  $('speedText').textContent = Math.round(speed * 100) + '%';
  $('hear').checked = hear;
  buttons();
  if (state === 'idle') seek(video, clip(current)[0]);
}

function takeRow(b, t) {
  const used = b.chosen === t.id, name = node('span', { className: 'name' }, node('b', { textContent: 'Take ' + t.number }), `${secs(t.spoken)}, ${against(t.spoken - planned(b))}`);
  const li = node('li', {}, name,
    node('button', { textContent: session?.take === t.id ? 'Stop' : 'Play', onclick: () => session?.take === t.id ? halt() : playTake(b, t) }),
    used ? node('span', { className: 'used', textContent: 'In the film' }) : node('button', { textContent: t.cut ? 'Use it anyway' : 'Use this one', onclick: () => { b.chosen = t.id; b.byHand = true; saveState(); show(); } }),
    node('button', { textContent: 'Delete', onclick: () => deleteTake(b, t) }));
  li.dataset.take = t.number;
  li.classList.toggle('cut', !!t.cut);
  if (t.problem) li.append(node('span', { className: 'bad', textContent: t.problem }));
  if (t.text !== b.now.text) li.append(node('span', { className: 'bad', textContent: 'Recorded with the earlier words.' }),
    node('button', { textContent: 'It has the new words', onclick: async () => { t.text = b.now.text; await saveTake(t); show(); } }));
  return li;
}

function go(i) {
  if (state === 'guide' || state === 'take') halt();
  if (state !== 'idle' || i < 0 || i >= project.blocks.length || !$('editor').hidden) return;
  current = i;
  say('');
  show();
}

/* ---------- Microphone ---------- */

/** The microphone sleeps while you listen: an iPhone otherwise plays quietly through the earpiece. */
function sleepMic() { if (PHONE || navigator.audioSession) mic.close(); }

async function startMic(id) {
  const problem = Mic.problem(), again = armed;
  if (problem) { say(problem, true); return false; }
  setState('busy');
  say(again ? '' : 'Allow the microphone when the browser asks.');
  try {
    let wanted = id;
    try { wanted ??= localStorage.voiceboothMic; } catch {}
    await mic.open(wanted || undefined);
    const list = await mic.devices(), active = mic.deviceId;
    $('micSelect').replaceChildren(...list.map((d, i) => node('option', { value: d.deviceId, textContent: d.label || 'Microphone ' + (i + 1) })));
    $('micSelect').value = active;
    const label = mic.track.label;
    armed = true;
    if (!again || id) say(/airpods|bluetooth|hands-?free|headset|buds/i.test(label) ? `This headset may sound like a phone call. The microphone of the ${PHONE ? 'phone' : 'computer'} is often better.${PHONE ? ' Turn Bluetooth off to use it.' : ''}` : 'Say something until the level is good. Then record.');
    try { localStorage.voiceboothMic = active; } catch {}
    stayAwake();
    return true;
  } catch (e) {
    mic.close();
    armed = false;
    say(Mic.explain(e), true);
    return false;
  } finally { setState('idle'); }
}
/** Keeps the screen on. The phone ends this whenever the page is hidden, so it is asked again before each take. */
async function stayAwake() {
  if (lock || !navigator.wakeLock) return;
  try { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); } catch {}
}
function micGone(text) {
  if (state === 'busy') return;
  if (state === 'rec') finish(false, text);
  else { if (state === 'count') halt(); mic.close(); say(armed ? 'The microphone was taken away. It starts again when you record.' : '', true); buttons(); }
}
mic.onlost = () => micGone('The microphone was disconnected.');
mic.onpause = () => micGone('The phone took the microphone away.');
navigator.mediaDevices?.addEventListener?.('devicechange', async () => {
  if (!mic.on) return;
  const keep = $('micSelect').value;
  $('micSelect').replaceChildren(...(await mic.devices()).map(d => node('option', { value: d.deviceId, textContent: d.label })));
  $('micSelect').value = keep;
});

let peaks = [];
function meter() {
  if (mic.on) {
    const now = performance.now(), p = mic.level();
    peaks.push([now, p]);
    peaks = peaks.filter(x => now - x[0] < 2500);
    const quick = Math.max(...peaks.filter(x => now - x[0] < 120).map(x => x[1])), slow = Math.max(...peaks.map(x => x[1]));
    const db = x => 20 * Math.log10(Math.max(x, 1e-5));
    $('meter').firstElementChild.style.transform = `scaleX(${1 - Math.max(0, Math.min(1, (db(quick) + 60) / 60))})`;
    const text = slow > 0.96 ? 'Too loud. Move back.' : db(slow) > -34 ? 'Good level' : db(slow) > -56 ? 'Quiet. Move closer.' : 'No voice yet';
    if ($('levelText').textContent !== text) { $('levelText').textContent = text; $('levelText').className = /Move/.test(text) ? 'warn' : ''; }
  }
  requestAnimationFrame(meter);
}
meter();

/* ---------- Recording ---------- */

/** The video plays from `from`; the clock says when that moment was on the screen. */
function videoClock(from, rate) {
  const marks = [], began = performance.now();
  let live = true;
  const add = (time, at) => { if (at > from + 0.04 && marks.length < 90) marks.push(time - (at - from) / rate * 1000); };
  const frame = (_, m) => { if (!live) return; add(m.expectedDisplayTime, m.mediaTime); video.requestVideoFrameCallback(frame); };
  if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(frame);
  return {
    began,
    tick() { if (!video.requestVideoFrameCallback && !video.paused) add(performance.now(), video.currentTime); },
    get zero() { return marks.length > 2 ? [...marks].sort((a, b) => a - b)[marks.length >> 1] : began; },
    stop() { live = false; },
  };
}

async function record(all = false, follow = false) {
  if (state !== 'idle') return;
  const me = session = { all }, i = current, [from, to] = clip(i), guided = hear && project.guide;
  // Unlock the video inside the tap, for browsers that stop sound started later.
  video.muted = !guided;
  if (guided) { video.volume = 0; video.play().then(() => { if (session === me && state !== 'rec') video.pause(); }).catch(() => {}); }
  if (!mic.on && !await startMic()) { session = null; buttons(); return; }
  if (session !== me || document.hidden) { session = null; return; }
  stayAwake();
  if (mic.ctx && mic.ctx.state !== 'running') mic.ctx.resume();
  setState('count');
  say('');
  bar(0, planned(block()) / speed);
  clearMarks();
  $('liveText').textContent = 'Get ready';
  $('clock').textContent = '';
  mic.blocks = mic.blocks.slice(-20);
  mic.keep();
  const ready = seek(video, from);
  for (let n = follow ? 1 : 3; n; n--) {
    $('count').textContent = n;
    await wait(follow ? 1000 : 900);
    if (session !== me) return;
  }
  video.pause();
  await ready;
  if (Math.abs(video.currentTime - from) > 0.02) await seek(video, from);
  if (session !== me) return;
  video.volume = 1;
  video.playbackRate = speed;
  const clock = me.clock = videoClock(from, speed), b = block(), target = planned(b) / speed, lead = (b.first.words[0][0] - from) / speed;
  try { await video.play(); } catch { video.muted = true; await video.play().catch(() => {}); }
  if (session !== me) return;
  Object.assign(me, { from, speed, began: clock.began });
  $('liveText').textContent = 'Recording';
  setState('rec');
  const step = () => {
    if (session !== me || state !== 'rec') return;
    clock.tick();
    const t = (performance.now() - clock.zero) / 1000;
    if (video.currentTime >= to - 0.03) video.pause();
    highlight(b.now, from + t * speed);
    bar(Math.max(0, t - lead), target);
    $('clock').textContent = secs(Math.max(0, t - lead));
    if (mic.heardAt && performance.now() - mic.heardAt > 1500) return finish(false, 'The microphone stopped.');
    if (t > LONGEST) return finish(false, `Recording stops after ${LONGEST / 60} minutes.`);
    requestAnimationFrame(step);
  };
  step();
}

async function finish(next, note = '') {
  if (state !== 'rec') return;
  const me = session, end = performance.now(), b = block(), i = current;
  const zero = me.clock.zero, spread = me.speed;
  me.clock.stop();
  video.pause();
  setState('busy');
  const { samples, holes } = await mic.cut(zero - PRE * 1000, end);
  mic.drop();
  session = null;
  const text = b.now.text;
  if (samples.length < RATE * (PRE + 0.4)) {
    setState('idle'); show(); say((note ? note + ' ' : '') + 'There was too little to keep. Record again.', true);
    return;
  }
  const { speech, peak, level, problem } = analyse(samples);
  const take = { id: `${project.id}/${b.key}/${Date.now()}`, project: project.id, block: b.key, number: Math.max(0, ...b.takes.map(t => t.number)) + 1,
    text, length: samples.length / RATE, speech, spoken: speech[1] - speech[0], speed: spread, pre: PRE,
    peak, level, lost: holes, processed: mic.processed, cut: !!note, made: Date.now(),
    problem: note ? `Cut off. ${note} Record it again.` : holes > 1400 ? 'Some sound was lost. Record it again.' : problem };
  take.wav = encodeWav(samples);                           // in memory only until it is stored
  b.takes.push(take);
  // A take that was cut off never goes into the film by itself.
  if (!take.cut && (!b.byHand || !chosen(b))) b.chosen = take.id;
  const stored = saveTake(take);                           // the screen does not wait for the disk
  saveState();
  setState('idle');
  if (me.all && next && i + 1 < project.blocks.length) {
    current = i + 1;
    show();
    return record(true, true);
  }
  show();
  const left = project.blocks.filter(x => !done(x)).length;
  const more = [];
  if (take.cut); else if (b.chosen !== take.id) more.push(node('button', { textContent: 'Use take ' + take.number, onclick: () => { b.chosen = take.id; saveState(); show(); say(''); } }));
  else if (!left) more.push(node('button', { className: 'primary wide', textContent: 'Play the film', onclick: openPreview }));
  else if (i + 1 < project.blocks.length && !problem) more.push(node('button', { className: 'primary wide', textContent: 'Next block', onclick: () => go(i + 1) }));
  const result = `Take ${take.number}: ${against(take.spoken - planned(b)).replace(/r$/, 'r than planned')}.`;
  // On a phone the take itself is on the screen, with its length and its problem.
  const row = small.matches, told = warning && saving && PHONE;
  say([take.cut || row ? '' : result, row && !take.cut ? '' : take.problem, !row && !note && !take.problem && take.spoken > planned(b) * 1.08 ? 'The plan is only a guide.' : '', !left && !take.problem ? 'Every block has a take.' : '', chosen(b) && b.chosen !== take.id ? 'Your earlier choice stays in the film.' : '', told ? warning : ''].filter(Boolean).join(' '), !!take.problem && (!row || take.cut), ...more);
  if (told) warning = '';
  await stored;
}

/** Escape: one block is thrown away, a run through all blocks ends and keeps what it has. */
function quit() {
  if (state === 'rec' && session.all) finish(false); else if (state !== 'idle' && state !== 'busy') halt();
}

/** Ends whatever runs now, without keeping it. */
function halt() {
  const was = state;
  session?.clock?.stop();
  session = null;
  player.stop();
  video.pause();
  video.volume = 1;
  mic.drop();
  if (was === 'idle' || was === 'busy') return;
  setState('idle');
  clearMarks();
  show();
  if (was === 'rec') say('That take was thrown away.');
}

async function saveTake(t) {
  if (!saving) return;
  const { wav, ...take } = t;
  try { await store.putTake(take, wav); delete t.wav; } catch { storageFailed(); }
}

async function deleteTake(b, t) {
  if (state === 'take') halt();
  t.wav = await soundOf(t).catch(() => null);              // for Undo
  if (!b.takes.includes(t)) return;
  const at = b.takes.indexOf(t), before = [b.chosen, b.byHand];
  b.takes.splice(at, 1);
  if (b.chosen === t.id) { b.chosen = b.takes.findLast(x => !x.cut)?.id ?? null; b.byHand = false; }
  store.removeTake(t.id).catch(() => {});
  saveState();
  show();
  say(`Take ${t.number} deleted.`, false, node('button', { textContent: 'Undo', onclick: () => {
    b.takes.splice(at, 0, t);
    [b.chosen, b.byHand] = before;
    saveTake(t); saveState(); say(''); show();
  } }));
}

/* ---------- Listening ---------- */

async function playTake(b, t) {
  if (state === 'take' || state === 'guide') halt();
  if (state !== 'idle') return;
  sleepMic();
  player.unlock();
  stayAwake();
  const me = session = { take: t.id }, [from, to] = clip(current), words = wordsOf(b, t);
  $('liveText').textContent = 'Take ' + t.number;
  setState('take');
  show();
  drawText(words);
  const wav = await soundOf(t).catch(() => null);
  if (session !== me) return;
  if (!wav) { halt(); return say('The sound of this take is not in the storage any more.', true); }
  const samples = decodeWav(wav);
  player.play(samples, s => {
    const at = from + (s - t.pre) * t.speed;
    return s < t.pre ? { at: from, rate: 0 } : at >= to ? { at: to, rate: 0 } : { at, rate: t.speed };
  }, s => { highlight(words, from + (s - t.pre) * t.speed); bar(Math.max(0, Math.min(s, t.speech[1]) - t.speech[0]), planned(b)); $('clock').textContent = secs(Math.max(0, s - t.speech[0])); }, halt);
}

async function hearGuide() {
  if (state === 'guide') return halt();
  if (state !== 'idle') return;
  const me = session = {}, b = block(), [from, to] = clip(current);
  sleepMic();
  soundFor('playback');
  stayAwake();
  video.muted = !project.guide;
  $('liveText').textContent = project.guide ? 'Guide voice' : 'Block ' + (current + 1);
  setState('guide');
  if (Math.abs(video.currentTime - from) > 0.05) video.currentTime = from;
  video.playbackRate = speed;
  await video.play().catch(() => {});                      // inside the tap, or a phone plays no sound
  if (session !== me) return;
  const step = () => {
    if (session !== me) return;
    const t = video.currentTime;
    highlight(b.now, t);
    bar(Math.max(0, t - b.first.words[0][0]) / speed, planned(b) / speed);
    $('clock').textContent = secs(Math.max(0, t - b.first.words[0][0]) / speed);
    if (t >= to || video.ended) return halt();
    requestAnimationFrame(step);
  };
  step();
}

/* ---------- The whole film ---------- */

async function guideSamples() {
  if (!project.guide) return null;
  if (!guideTrack) try {
    const ctx = new OfflineAudioContext(1, 1, RATE);
    guideTrack = (await ctx.decodeAudioData(await project.videoBlob.arrayBuffer())).getChannelData(0);
  } catch { guideTrack = new Float32Array(0); }
  return guideTrack.length ? guideTrack : null;
}

let reel = null;
async function buildReel() {
  const guide = project.blocks.some(b => !chosen(b)) ? await guideSamples() : null;
  const parts = [];
  for (const [i, b] of project.blocks.entries()) parts.push(await part(b, i));
  async function part(b, i) {
    const t = chosen(b), w = b.first.words;
    const base = { gap: gapBefore(i), planned: planned(b) };
    if (t) return { ...base, samples: decodeWav(await soundOf(t)), speech: t.speech };
    if (guide) return { ...base, samples: guide, speech: [w[0][0], w.at(-1)[1]] };
    return { ...base, speech: null };
  }
  const { samples, at } = join(parts, tail());
  // Points that tie the new time to the film: speech starts and ends, straight lines between.
  const ties = [[0, 0], ...at.flatMap(([a, z], i) => { const w = project.blocks[i].first.words; return [[a, w[0][0]], [z, w.at(-1)[1]]]; }), [samples.length / RATE, project.length]];
  const map = s => {
    let k = 0;
    while (k < ties.length - 2 && s >= ties[k + 1][0]) k++;
    const [a, x] = ties[k], [z, y] = ties[k + 1], rate = (y - x) / Math.max(0.01, z - a);
    return { at: Math.min(project.length - 0.05, x + (s - a) * rate), rate };
  };
  return { samples, at, map, length: samples.length / RATE, phrases: project.blocks.map(b => phraseList(wordsOf(b, chosen(b)))) };
}

async function openPreview() {
  $('moreBox').close();
  if (state !== 'idle') return;
  sleepMic();
  filmPlayer.unlock();
  stayAwake();
  film.src = url;
  film.load();
  setState('busy');
  try { reel = await buildReel(); } catch { setState('idle'); return say('The takes could not be read from the storage. Load the page again.', true); }
  setState('idle');
  const all = project.blocks.every(done);
  $('filmExport').textContent = small.matches ? 'Send the zip' : 'Export';
  $('filmExport').hidden = !all;
  $('filmBar').replaceChildren(...project.blocks.map((b, i) => {
    const e = node('button', { textContent: i + 1, className: chosen(b) ? '' : 'none', onclick: () => playFilm(Math.max(0, reel.at[i][0] - 0.4)) }, node('i'));
    e.style.flex = String(reel.at[i][1] - reel.at[i][0]);
    e.setAttribute('aria-label', 'Play from block ' + (i + 1));
    return e;
  }));
  $('preview').showModal();
  playFilm(0);
}
function playFilm(from) {
  const cut = reel.samples.subarray(Math.round(from * RATE));
  filmLabel(true);
  filmPlayer.play(cut, s => reel.map(s + from), s => filmAt(s + from), () => filmLabel(false));
}
function filmLabel(on) { $('filmPlay').textContent = on ? 'Pause' : 'Play'; }
function filmAt(s) {
  let i = reel.at.findLastIndex(([a]) => s >= a - 0.1);
  if (!reel) return;
  $('filmTime').textContent = `${secs(s)} of ${secs(reel.length)}. The plan was ${secs(project.length)}.`;
  [...$('filmBar').children].forEach((e, k) => { const [a, z] = reel.at[k]; e.lastChild.style.transform = `scaleX(${Math.max(0, Math.min(1, (s - a) / (z - a)))})`; });
  if (i < 0) i = 0;
  const b = project.blocks[i], w = wordsOf(b, chosen(b)).words, [a, z] = reel.at[i];
  const t = w[0][0] + (s - a) / (z - a) * (w.at(-1)[1] - w[0][0]);
  const p = reel.phrases[i].findLast(x => t >= x.start - 0.1);
  $('filmText').textContent = p && s <= z + 0.4 ? p.text : '';
  $('filmNote').textContent = chosen(b) ? '' : project.guide ? `Block ${i + 1} has no take yet. You hear the guide voice.` : `Block ${i + 1} has no take yet.`;
}
async function toggleFilm() {
  if (!filmPlayer.playing) return playFilm(0);
  if (filmPlayer.paused) { await filmPlayer.resume(); filmLabel(true); } else { await filmPlayer.pause(); filmLabel(false); }
}

/* ---------- Export ---------- */

function openExport() {
  $('moreBox').close();
  if (state !== 'idle') return;
  sleepMic();
  const missing = [], odd = [];
  $('exportList').replaceChildren(...project.blocks.map((b, i) => {
    const t = chosen(b);
    if (!t) missing.push(i + 1); else if (t.text !== b.now.text) odd.push(i + 1);
    return node('li', { className: t && !t.problem ? '' : 'bad' }, `Block ${i + 1}: ` + (t ? `take ${t.number}, ${secs(t.spoken)}, ${against(t.spoken - planned(b))}. ${t.problem}` : 'no take yet'));
  }));
  const names = x => (x.length > 1 ? 'Blocks ' : 'Block ') + x.join(', ');
  $('exportNote').className = missing.length || odd.length ? 'bad' : '';
  $('exportNote').textContent = [missing.length ? `${names(missing)} ${missing.length > 1 ? 'have' : 'has'} no take in the film yet.` : '',
    odd.length ? `${names(odd)}: the take was recorded with the earlier words, so those words are exported.` : '',
    !missing.length && !odd.length ? 'The zip has these takes, all other takes, and the final text with its times.' : ''].filter(Boolean).join(' ');
  $('exportDone').textContent = '';
  $('exportSave').className = missing.length ? '' : 'primary';
  const part = missing.length ? 'an unfinished' : 'the', share = canShare();
  $('exportShare').hidden = !share;
  $('exportShare').className = missing.length ? '' : 'primary';
  $('exportShare').textContent = `Send ${part} zip`;
  if (share) $('exportSave').className = '';
  $('exportSave').textContent = share ? 'Save on this phone' : `Save ${part} zip`;
  prepareZip();
  $('export').showModal();
}

export async function makeZip() {
  const r = x => Math.round(x * 1000) / 1000, two = n => String(n).padStart(2, '0'), files = [];
  const about = (t, file) => ({ file, number: t.number, length: r(t.length), speech: t.speech.map(r), spoken: r(t.spoken), pace: t.speed,
    picture_starts: t.pre, peak_db: r(t.peak), level_db: r(t.level), lost_samples: t.lost, cut_off: !!t.cut, voice_processing: t.processed ?? null, problem: t.problem, recorded: new Date(t.made).toISOString() });
  const blocks = project.blocks.map((b, i) => {
    const t = chosen(b), w = t ? wordsOf(b, t) : b.now, g0 = w.words[0][0], g1 = w.words.at(-1)[1];
    // Rough times inside the take: the plan stretched over the speech that was found.
    const [a, z] = t ? t.speech : [0, planned(b)], at = x => r(a + (x - g0) / (g1 - g0) * (z - a));
    const others = b.takes.filter(x => x !== t).map(x => {
      const file = `other-takes/block-${two(i + 1)}-take-${two(x.number)}.wav`;
      files.push([file, () => soundOf(x)]);
      return { ...about(x, file), text: x.text };
    });
    const file = `chosen/block-${two(i + 1)}.wav`;
    if (t) files.push([file, () => soundOf(t)]);
    return { number: i + 1, text: w.text, original_text: b.first.text, changed: w.text !== b.first.text, planned: r(planned(b)), gap_before: r(gapBefore(i)),
      film: [r(g0), r(g1)], take: t && about(t, file),
      phrases: phraseList(w).map(p => ({ text: p.text, start: at(p.start), end: at(p.end) })), words: w.words.map(([s, e, x]) => [at(s), at(e), x]), other_takes: others };
  });
  const old = project.old.map((t, i) => { const file = `other-takes/old-script-${two(i + 1)}.wav`; files.push([file, () => soundOf(t)]); return { ...about(t, file), text: t.text }; });
  const info = { format: 'voicebooth-takes', version: 1, project: project.id, title: project.title, exported: new Date().toISOString(),
    sample_rate: RATE, text: blocks.map(b => b.text).join('\n\n'), film_length: project.length, tail: r(tail()), blocks, old_script_takes: old };
  return writeZip([['voicebooth.json', JSON.stringify(info, null, 1)], ...files]);
}

function canShare() {
  try { return PHONE && !!navigator.canShare?.({ files: [new File(['x'], 'x.zip', { type: 'application/zip' })] }); } catch { return false; }
}

/** The zip is made when the box opens: a phone shares only straight after a tap. */
let zip = null;
async function prepareZip() {
  const me = zip = {}, some = project.blocks.some(b => b.takes.length);
  $('exportShare').disabled = $('exportSave').disabled = true;
  if (!some) return;
  $('exportDone').textContent = 'Getting the zip ready.';
  try {
    const d = new Date(), stamp = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-');
    const file = new File([await makeZip()], `${project.id}-voice-${stamp}.zip`, { type: 'application/zip' });
    if (zip !== me) return;
    me.file = file;
    $('exportDone').textContent = `The zip is ready: ${(file.size / 1e6).toFixed(1)} MB.`;
    $('exportShare').disabled = $('exportSave').disabled = false;
  } catch { if (zip === me) $('exportDone').textContent = 'The zip could not be made. Load the page again, your takes are stored.'; }
}

async function shareZip() {
  try {
    await navigator.share({ files: [zip.file] });
    $('exportDone').textContent = 'Keep your takes here until the zip has arrived.';
  } catch (e) {
    if (e.name === 'AbortError') return;
    saveZip();                                             // some phones do not share a zip
    $('exportDone').textContent = `This phone does not share a zip from here. ${zip.file.name} is in your downloads: attach it to a message.`;
  }
}

function saveZip() {
  const link = URL.createObjectURL(zip.file), a = node('a', { href: link, download: zip.file.name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(link), 60000);
  $('exportDone').textContent = IOS ? `${zip.file.name} goes to the Files app, under Downloads. Send that file back.` : `${zip.file.name} is in your downloads. Send that file back.`;
}

/* ---------- Editing words ---------- */

function editor(on) {
  if (on && state !== 'idle') return;
  $('editor').hidden = !on;
  $('text').hidden = on;
  if (on) { $('editText').value = block().now.text; $('editReset').hidden = block().now === block().first; $('editText').focus(); }
  for (const id of ['record', 'recordAll', 'guide', 'edit', 'more', 'next', 'previewOpen', 'exportOpen']) $(id).disabled = on;
  if (on) body.dataset.editing = ''; else delete body.dataset.editing;
}
$('editor').onsubmit = e => {
  e.preventDefault();
  const b = block(), text = tidy($('editText').value);
  if (!text) return;
  b.now = reword(b.first, text);
  editor(false);
  saveState();
  show();
  say(b.takes.length ? 'Words saved. Record this block again, so that the voice has the same words.' : 'Words saved.');
};
$('editCancel').onclick = () => { editor(false); show(); };
$('editReset').onclick = () => { $('editText').value = block().first.text; $('editText').focus(); };
$('edit').onclick = () => editor(true);

/* ---------- Buttons and keys ---------- */

function main() {
  if (state === 'rec') finish(true);
  else if (state === 'idle') armed ? record() : startMic();
  else if (state === 'guide' || state === 'take') { halt(); if (armed && !small.matches) record(); }
}
$('record').onclick = main;
$('recordAll').onclick = () => { $('moreBox').close(); if (state === 'idle') { current = 0; show(); record(true); } };
$('discard').onclick = quit;
$('guide').onclick = hearGuide;
$('previewOpen').onclick = openPreview;
$('exportOpen').onclick = openExport;
$('exportSave').onclick = saveZip;
$('exportShare').onclick = shareZip;
$('export').addEventListener('close', () => { zip = null; });
$('filmPlay').onclick = toggleFilm;
$('filmClose').onclick = () => $('preview').close();
$('preview').addEventListener('close', () => { filmPlayer.stop(); film.removeAttribute('src'); film.load(); reel = null; show(); });
$('filmExport').onclick = () => { $('preview').close(); openExport(); };
$('more').onclick = () => { if (state === 'idle') $('moreBox').showModal(); };
$('micSelect').onchange = e => startMic(e.target.value);
$('speed').oninput = e => { speed = e.target.value / 100; $('speedText').textContent = e.target.value + '%'; };
$('speed').onchange = saveState;
$('hear').onchange = e => { hear = e.target.checked; };
document.querySelectorAll('[data-close]').forEach(b => { b.onclick = () => b.closest('dialog').close(); });

$('erase').onclick = () => {
  $('moreBox').close();
  const n = project.blocks.reduce((x, b) => x + b.takes.length, project.old.length);
  if (!n) return say('There are no takes to erase.');
  $('confirmText').textContent = `Erase ${n === 1 ? 'the take' : `all ${n} takes`} of ${project.title} from this browser? This cannot be undone.`;
  $('confirmYes').textContent = n === 1 ? 'Erase it' : `Erase ${n} takes`;
  $('confirmYes').onclick = async () => {
    $('confirm').close();
    try { await store.eraseTakes(project.id); } catch { return storageFailed(); }
    project.old = [];
    for (const b of project.blocks) { b.takes = []; b.chosen = null; b.byHand = false; }
    saveState(); show(); say('All takes are erased.');
  };
  $('confirm').showModal();
};
$('leave').onclick = () => { if (state !== 'busy') history.back(); };
/** The back button and the back gesture of a phone close what is open before they leave the project. */
addEventListener('popstate', () => {
  if (body.dataset.view !== 'booth') { if (history.state?.booth) history.back(); return; }
  const box = document.querySelector('dialog[open]');
  if (box || state !== 'idle' || !$('editor').hidden) {
    history.pushState({ booth: true }, '');
    if (box) box.close(); else if (state === 'rec') finish(false, 'You went back.'); else if (state !== 'idle' && state !== 'busy') halt(); else if (state === 'idle') { editor(false); show(); }
    return;
  }
  mic.close();
  armed = false;
  lock?.release().catch(() => {});
  video.removeAttribute('src'); video.load();
  URL.revokeObjectURL(url); url = '';
  project = null;
  try { delete sessionStorage.voicebooth; } catch {}
  body.dataset.view = 'start';
  document.title = 'voicebooth';
  showRecent();
});

/** On a phone the settings live in the More box, on a computer at the foot of the page. */
function arrange() {
  if (small.matches) $('moreList').append(document.querySelector('.ends'), $('recordAll'), $('settings')); else { document.querySelector('header').append(document.querySelector('.ends')); $('discard').before($('recordAll')); document.querySelector('.set').append($('settings')); $('moreBox').close(); }
  if (project) show();
}
small.addEventListener('change', arrange);
arrange();

const typing = e => e.target.closest?.('textarea, select, input:not([type=checkbox]):not([type=range])');
addEventListener('keydown', e => {
  if (body.dataset.view !== 'booth' || typing(e) || e.metaKey || e.ctrlKey || e.altKey) return;
  const dialog = document.querySelector('dialog[open]');
  if (e.code === 'Space') {
    if (dialog && dialog !== $('preview')) return;
    e.preventDefault();
    if (e.repeat) return;
    if (dialog) toggleFilm(); else if ($('editor').hidden) main();
  } else if (dialog) return;
  else if (e.key === 'Escape') { quit(); }
  else if (e.target.id !== 'speed' && e.key === 'ArrowRight') go(current + 1);
  else if (e.target.id !== 'speed' && e.key === 'ArrowLeft') go(current - 1);
});
// Space always records, so it must not also press the button that has the focus.
addEventListener('keyup', e => { if (e.code === 'Space' && body.dataset.view === 'booth' && !typing(e) && (!document.querySelector('dialog[open]') || $('preview').open)) e.preventDefault(); });
addEventListener('beforeunload', e => { if (state === 'rec' || (project && !saving && project.blocks.some(b => b.takes.length))) e.preventDefault(); });
document.addEventListener('visibilitychange', async () => {
  if (!document.hidden) return;
  if (state === 'rec') await finish(false, PHONE ? 'The screen locked or another app came up.' : 'The page was hidden.');
  else if (state !== 'idle' && state !== 'busy') halt();
  if (filmPlayer.playing && !filmPlayer.paused) { filmPlayer.pause(); filmLabel(false); }
  if (PHONE && document.hidden && state === 'idle') { mic.close(); buttons(); }
});
let sized;
new ResizeObserver(() => { clearTimeout(sized); sized = setTimeout(() => { if (project && !$('text').hidden && !(small.matches && state === 'rec')) fit(); }, 60); }).observe($('words'));
document.fonts?.ready.then(() => { if (project) fit(); });

/* ---------- Start screen ---------- */

$('openFile').onclick = () => $('projectInput').click();
$('projectInput').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) open(f); };
$('tryDemo').onclick = async () => {
  try { const r = await fetch('demo/demo.voicebooth'); if (!r.ok) throw 0; await open(await r.blob()); } catch { startError('The demo did not load. Check the connection.'); }
};
$('usePlain').onclick = () => { $('plainError').hidden = true; $('plain').showModal(); };
$('plainFile').onchange = async e => { const f = e.target.files[0]; if (f) $('plainText').value = await f.text(); };
$('plainGo').onclick = async () => {
  const wrong = t => { $('plainError').hidden = !t; $('plainError').textContent = t; }, f = $('plainVideo').files[0], text = $('plainText').value;
  if (!f) return wrong('Choose a video.');
  if (!text.trim()) return wrong('Add the script.');
  const probe = node('video', { preload: 'metadata', src: URL.createObjectURL(f) });
  const length = await new Promise(ok => { probe.onloadedmetadata = () => ok(probe.duration); probe.onerror = () => ok(0); });
  URL.revokeObjectURL(probe.src);
  if (!length || !isFinite(length)) return wrong('This browser cannot play that video. An MP4 with H.264 works everywhere.');
  const blocks = roughBlocks(text, length);
  if (!blocks) return wrong('The video is too short for this script.');
  const title = f.name.replace(/\.[^.]+$/, ''), name = /webm/.test(f.type) ? 'video.webm' : 'video.mp4';
  const p = { format: 'voicebooth-project', version: 1, id: `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${keyOf(title + f.size)}`.replace(/^-/, ''),
    title, video: name, guide: $('plainGuide').checked, length, timed: false, blocks };
  $('plain').close();
  await open(await writeZip([['project.json', JSON.stringify(p)], [name, f]]));
};
let drags = 0;
addEventListener('dragenter', e => { e.preventDefault(); drags++; body.classList.add('dragging'); });
addEventListener('dragleave', () => { if (--drags <= 0) { drags = 0; body.classList.remove('dragging'); } });
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => {
  e.preventDefault(); drags = 0; body.classList.remove('dragging');
  const f = e.dataTransfer.files[0];
  if (!f || state !== 'idle' || document.querySelector('dialog[open]')) return;
  if (/^video\//.test(f.type)) { const d = new DataTransfer(); d.items.add(f); $('plainVideo').files = d.files; $('plainError').hidden = true; $('plain').showModal(); }
  else open(f);
});
showRecent();
reopen();
