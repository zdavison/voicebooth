import { readZip, writeZip } from './zip.js?v=7';
import { RATE, encodeWav, decodeWav, analyse, join } from './sound.js?v=7';
import { tidy, roughBlocks, reword, phraseList, keyOf } from './text.js?v=7';
import * as store from './store.js?v=7';
import { Mic, IOS, PHONE, APPLE, soundFor } from './mic.js?v=7';
import { Player, seek } from './player.js?v=7';

const $ = id => document.getElementById(id);
const LEAD = 0.5;          // seconds of film before the first word of a block
const PRE = 0.5;           // seconds of sound kept from before the picture starts, for early voices
const body = document.body, booth = $('booth'), video = $('video');
const mic = new Mic(), player = new Player(video);

let project = null;        // {id, title, guide, length, blocks: [{key, first, now, takes, chosen}]}
let current = 0;           // block on screen
let state = 'idle';        // idle | count | rec | guide | take | film | busy
let speed = 1, hear = false, url = '', guideTrack = null, saving = true, lock = null;
let session = null;        // what is being recorded or shown now
let asked = false;         // the browser was asked to keep the takes
let warning = '';          // what the browser says about keeping takes, shown once after a take
let tip = '';              // about the microphone, shown after a take
let armed = false;         // the user has turned the microphone on; it may sleep between takes
const LONGEST = 300;       // seconds; a forgotten recording stops here
const TIP = 'Your takes are only on this device. Send them when you finish.';

const node = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const secs = s => s.toFixed(1) + ' s';
const block = () => project.blocks[current];
const done = b => !!chosen(b);
const soundOf = async t => t.wav ?? await store.get('sounds', t.id);
const chosen = b => b.takes.find(t => t.id === b.chosen) || null;
const wait = ms => new Promise(r => setTimeout(r, ms));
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

/** `job.off` is set when the user cancels. `job.unsaved` opens without the storage. */
async function loadProject(file, job = {}) {
  let files, p;
  try {
    file = new Blob([await store.within(60000, file.arrayBuffer())]);          // own copy: a phone may remove the picked file later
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
  const next = { ...p, blocks, old: [], file };
  let keep = !job.unsaved;
  if (keep) try {
    const [saved, takes] = [await store.get('state', p.id), await store.takesOf(p.id)];
    for (const t of takes.sort((a, b) => a.made - b.made)) (blocks.find(b => b.key === t.block)?.takes ?? next.old).push(t);
    for (const b of blocks) {
      const s = saved?.blocks?.[b.key];
      if (s?.text) b.now = reword(b.first, s.text);
      b.chosen = b.takes.some(t => t.id === s?.chosen) ? s.chosen : b.takes.findLast(t => !t.cut)?.id ?? null;
      b.byHand = !!s?.byHand;
    }
    speed = saved?.speed || 1;
  } catch (e) { if (e instanceof store.Blocked) throw e; keep = false; }
  if (job.off) return;
  saving = keep;
  // The words are shown at once. The film, the saving of the file and the question of the browser about storage come after.
  const link = URL.createObjectURL(clipBlob);
  if (url) URL.revokeObjectURL(url);
  url = link;
  guideTrack = null;
  project = next;
  project.videoBlob = clipBlob;
  body.dataset.view = 'booth';
  document.title = p.title + ' | voicebooth';
  current = Math.max(0, blocks.findIndex(b => !done(b)));
  if (!history.state?.booth) history.pushState({ booth: true }, '');
  try { if (saving) sessionStorage.voicebooth = p.id; } catch {}
  store.safety(false).then(t => { warning = t; });
  say(saving ? '' : 'Takes cannot be stored here. Send them before you close the page.');
  show();
  video.onloadedmetadata = () => { place(); if (state === 'idle') seek(video, clip(current)[0]); tryFilm(); };
  video.src = link;
  video.load();
  if (saving) store.putProject({ id: p.id, title: p.title, file, opened: Date.now() }).catch(() => { if (project === next) storageFailed(); });
}

/**
 * Some WebKit builds stop a film of more than about 1 MB after a second when it comes from a blob address.
 * The same bytes in a data address play. The change costs memory, so it is made only when the film breaks.
 */
async function rescue(at) {
  const p = project;
  if (!p || p.rescued) return;
  p.rescued = true;
  const data = await new Promise(ok => { setTimeout(ok, 15000, ''); const f = new FileReader(); f.onload = () => ok(f.result); f.onerror = () => ok(''); f.readAsDataURL(p.videoBlob); });
  if (project !== p) return;
  if (!data) return noFilm();
  const back = video.currentTime, pace = video.playbackRate;
  await new Promise(ok => { video.addEventListener('loadedmetadata', ok, { once: true }); setTimeout(ok, 4000); video.src = data; video.load(); });
  if (project !== p) return;
  video.playbackRate = pace;
  await seek(video, at ? at() : state === 'idle' ? clip(current)[0] : back);
  if (state === 'rec' || state === 'guide') video.play().catch(() => {});
}
/** Recording works without the film, so the words stay. */
function noFilm() { say('This browser cannot play the video. You can still record.'); }
video.addEventListener('error', () => { if (!project || !video.getAttribute('src')) return; if (project.rescued) noFilm(); else rescue(session?.now); });
/** True when the film should run but has not moved for a second. */
function stuck(me) {
  const now = performance.now(), t = video.currentTime;
  if (t !== me.last || !me.moved) { me.last = t; me.moved = now; }
  return !video.paused && now - me.moved > 1000;
}
/** Safari: look at a late picture once, so that a film that breaks does so now and not during a take. */
async function tryFilm() {
  const p = project;
  if (!APPLE || p.tried || state !== 'idle') return;
  p.tried = true;
  await seek(video, p.length * 0.7);                       // an error here starts the rescue
  if (project === p && state === 'idle' && !video.error && !p.rescued) await seek(video, clip(current)[0]);
}

/** A phone may drop the page while you use another app. It then opens again where you were. */
async function reopen() {
  let id;
  try { id = sessionStorage.voicebooth; delete sessionStorage.voicebooth; } catch {}
  if (!id) return;
  await open(async () => { const p = await store.get('projects', id); if (!p) throw new Error('Open the file again.'); return store.fileOf(p); });
}

let opening = null;
/** Opens what `get` returns. It shows that it works, can be cancelled, and ends with the project or with a message. */
async function open(get, unsaved = false) {
  opening && (opening.off = true);
  const job = opening = { unsaved };
  startError('');
  body.classList.add('loading');
  const slow = setTimeout(() => { $('opening').hidden = false; }, 700);
  try {
    const stopped = new Promise((_, no) => { job.stop = () => { job.off = true; no(null); }; });
    const work = Promise.resolve(typeof get === 'function' ? get() : get).then(f => { if (!job.off) return loadProject(f, job); });
    work.catch(() => {});
    await Promise.race([store.within(90000, work, 'The file did not open in time. Load the page again.'), stopped]);
  } catch (e) {
    job.off = true;
    if (e instanceof store.Blocked) waitForTab(job, get); else if (e) startError(e.message);
  } finally {
    clearTimeout(slow);
    if (opening === job) { body.classList.remove('loading'); $('opening').hidden = true; }
  }
}
/** An older version of the page in another tab holds the storage. Goes on by itself when that tab is closed. */
function waitForTab(job, get) {
  startError('voicebooth is open in another tab. Close that tab to go on. ', ...(get ? [node('button', { textContent: 'Open without saving', onclick: () => open(get, true) })] : []));
  store.unblocked().then(() => { if (opening !== job || body.dataset.view !== 'start') return; startError(''); showRecent(); if (get) open(get); });
}
$('openStop').onclick = () => opening?.stop();
function startError(text, ...extra) { $('startError').hidden = !text; $('startError').replaceChildren(text, ...extra); }

async function showRecent() {
  try {
    const [projects, takes] = [await store.all('projects'), await store.all('takes')];
    $('recent').replaceChildren(...projects.sort((a, b) => b.opened - a.opened).slice(0, 4).map(p => {
      const n = takes.filter(t => t.project === p.id).length;
      return node('li', {}, node('button', { onclick: () => open(store.fileOf(p)) }, node('span', { className: 'name', textContent: p.title }), node('small', { textContent: n === 1 ? '1 take' : n + ' takes' })));
    }));
  } catch (e) { $('recent').replaceChildren(); if (e instanceof store.Blocked && !opening) waitForTab(null, null); }
}

async function saveState() {
  if (!saving) return;
  try {
    await store.put('state', { id: project.id, speed, blocks: Object.fromEntries(project.blocks.map(b =>
      [b.key, { text: b.now === b.first ? null : b.now.text, chosen: b.chosen, byHand: b.byHand }])) });
  } catch { storageFailed(); }
}
function storageFailed() { saving = false; say('The browser could not store this. Send your takes before you close the page.'); }

/* ---------- The screen ---------- */

function setState(s) {
  state = body.dataset.state = s;
  if (s === 'idle' || s === 'busy') delete body.dataset.stage; else body.dataset.stage = '';
  $('level').textContent = s === 'count' && project.blocks.every(b => !b.takes.length) ? 'Follow the marked word' : '';
  buttons();
}
function say(text, ...extra) {
  $('message').replaceChildren(text, ...extra);
  $('message').hidden = !text;
  place();
}
const icon = name => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), u = document.createElementNS('http://www.w3.org/2000/svg', 'use'); u.setAttribute('href', '#i-' + name); s.append(u); s.setAttribute('aria-hidden', 'true'); return s; };
/** The take that Play plays: the one in the film, else the newest. */
const best = b => chosen(b) || b.takes.at(-1);
/** The next part without a take, or -1. */
const open_ = () => { const after = project.blocks.findIndex((b, i) => i > current && !done(b)); return after < 0 ? project.blocks.findIndex(b => !done(b)) : after; };

function buttons() {
  body.dataset.mic = mic.on || armed ? 'on' : 'off';
  body.dataset.asleep = String(armed && !mic.on);
  if (!project) return;
  const idle = state === 'idle', b = block(), more = session?.all && current + 1 < project.blocks.length;
  const [does, name] = state === 'rec' ? ['stop', 'Stop'] : state === 'count' ? ['halt', 'Cancel'] : state === 'take' || state === 'guide' ? ['halt', 'Stop']
    : state === 'film' ? (player.playing && !player.paused || session?.starting ? ['pause', 'Pause'] : ['play', 'Play']) : ['record', b.takes.length ? 'Record again' : 'Record'];
  const main = $('record');
  main.dataset.does = does;
  main.setAttribute('aria-label', name);
  main.lastElementChild.firstElementChild.setAttribute('href', '#i-' + does);
  main.disabled = state === 'busy';
  const put = (e, text) => { e.hidden = !text; e.textContent = text; };
  put($('listen'), state === 'film' ? 'Close' : !idle ? '' : b.takes.length ? 'Play' : project.guide ? 'Example' : '');
  put($('next'), state === 'film' ? 'Send' : state === 'rec' && more ? 'Next' : !idle || !done(b) ? '' : project.blocks.every(done) ? 'Finish' : 'Next');
  for (const e of ['leave', 'parts', 'more', 'notes', 'takesOpen']) $(e).disabled = !(idle || (e === 'parts' && state === 'film'));
  $('takesOpen').hidden = !b.takes.length;
}

/* ---------- The three views ---------- */

const LOOKS = { film: ['video', 'Video'], both: ['both', 'Video and text'], text: ['text', 'Text'] }, ORDER = ['text', 'both', 'film'];
const remember = (key, value) => { try { if (value === undefined) return localStorage[key]; localStorage[key] = value; } catch {} };
let look = LOOKS[remember('voiceboothLook')] ? remember('voiceboothLook') : 'text';
let named;
function setLook(next) {
  look = next;
  remember('voiceboothLook', next);
  $('lookName').textContent = LOOKS[next][1];
  $('lookName').classList.add('on');
  clearTimeout(named);
  named = setTimeout(() => $('lookName').classList.remove('on'), 1500);
  place();
}
/** Puts the film and the text on the screen. Only sizes change, so this is safe while recording. */
function place() {
  if (!project || body.dataset.view !== 'booth') return;
  booth.dataset.look = look;
  $('look').setAttribute('aria-label', `View: ${LOOKS[look][1]}`);
  $('look').title = LOOKS[look][1];
  $('look').querySelector('use').setAttribute('href', '#i-' + LOOKS[look][0]);
  const all = booth.getBoundingClientRect(), safe = $('safe').getBoundingClientRect(), foot = $('foot').getBoundingClientRect(), text = $('text');
  const ratio = video.videoWidth / video.videoHeight || 0.5625, side = foot.top < 1, W = side ? foot.left : all.width, H = all.height;
  const put = (e, x, y, w, h) => Object.assign(e.style, { left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
  const low = side ? H - 44 - $('message').offsetHeight : foot.top, left = safe.left, roomy = W - left > 480;
  text.className = '';
  let headW = (side ? W : all.width - safe.left - (all.right - safe.right)), box;
  if (look === 'text') {
    const small = ratio < 1 ? Math.min(200, Math.max(64, W * 0.17)) : Math.min(320, Math.max(112, W * 0.3)), tall = Math.min(small / ratio, H * 0.36), wide = tall * ratio;
    const x = (side ? W : safe.right) - wide - 12, y = safe.top + 12;
    put($('picture'), x, y, wide, tall);
    $('picture').className = 'fill';
    headW = x - left;
    const top = roomy ? y + 58 : y + Math.max(tall, 54) + 8;
    box = [left, top, (roomy ? x : side ? W : all.width) - left, low - top];
  } else {
    // The whole film is shown. Up to 8 percent is cut at two edges if it then fills the screen.
    const full = side ? all.width : W, fill = Math.abs(ratio / (full / H) - 1) < 0.08, w = Math.min(full, H * ratio), h = w / ratio;
    const beside = Math.min(720, W - left - w - 24), under = low - (safe.top + 62) - h;
    let x = (full - w) / 2, y = (H - h) / 2;
    if (look === 'both') {
      if (beside >= 260) { x = Math.max(left, (W - w - beside - 24) / 2); box = [x + w + 24, safe.top + 64, beside, low - safe.top - 72]; }
      else if (under >= 170) { y = safe.top + 62; box = [left, y + h + 8, all.width - left * 2, under - 8]; }
      else {
        // Over the film. Captions in a film are mostly low, so the text is high unless the user moves it.
        const size = overSize(), tall = Math.round(size * 1.28) * (H > 600 ? 4 : 3) + 26;
        text.className = 'over';
        box = [0, $('low').checked ? low - tall : safe.top + 62, W, tall];
      }
    }
    if (fill) put($('picture'), 0, 0, full, H); else put($('picture'), x, y, w, h);
    $('picture').className = fill ? 'fill' : '';
  }
  put($('head'), left, safe.top, headW, 54);
  $('head').style.height = '';
  if (box) { put(text, ...box); fit(); }
  spans.mark = '';
}
const overSize = () => Math.round(Math.min(40, Math.max(28, innerWidth * 0.076)));

let spans = [];
function drawText(b) {
  const phrases = phraseList(b), list = [];
  spans = b.words.map(([, , w], i) => node('span', { textContent: w, className: b.stress.includes(i) ? 'stress' : '' }));
  spans.forEach((s, i) => { s.classList.toggle('pause', b.breaths.includes(i + 1)); list.push(s, ' '); });
  $('text').replaceChildren(...list);
  spans.phrases = phrases;
  fit();
}
/** The largest type at which the part fits. It never gets too small to read: a long part scrolls instead. */
function fit() {
  const box = $('text'), over = box.classList.contains('over');
  const least = 30, fits = () => box.scrollHeight <= box.clientHeight + 1 && box.scrollWidth <= box.clientWidth + 1;
  let lo = over ? overSize() : least, hi = over ? lo : Math.min(72, Math.max(52, box.clientWidth / 14));
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    box.style.fontSize = mid + 'px';
    if (fits()) lo = mid; else hi = mid - 1;
  }
  box.style.fontSize = lo + 'px';
  box.classList.toggle('long', !fits());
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
    s.classList.toggle('past', i < p[cur].from || (cur === k && i < w));
    s.classList.toggle('now', i >= p[cur].from && i < p[cur].to);
    s.classList.toggle('next', !!p[cur + 1] && i >= p[cur + 1].from && i < p[cur + 1].to);
    s.classList.toggle('word', i === w && !over && cur === k);
  });
  const el = spans[p[cur].from], box = $('text');
  if (box.classList.contains('long')) box.scrollTo({ top: el.offsetTop - (box.classList.contains('over') ? -2 : box.clientHeight / 4), behavior: 'smooth' });
}
function clearMarks() { spans.mark = ''; spans.forEach(s => s.classList.remove('past', 'now', 'next', 'word')); }

function timer(used, target) {
  $('clock').textContent = `${used.toFixed(1)} / ${target.toFixed(1)} s`;
  $('strip').style.setProperty('--done', Math.min(1, used / target));
}
function drawStrip() {
  $('strip').replaceChildren(...project.blocks.map((b, i) => node('span', { className: i === current && state !== 'idle' ? 'here' : done(b) ? 'has' : '' }, node('i'))));
  $('where').textContent = `${current + 1} / ${project.blocks.length}`;
  $('parts').setAttribute('aria-label', `Part ${current + 1} of ${project.blocks.length}`);
}

function show() {
  const b = block(), t = best(b);
  drawStrip();
  $('takeText').textContent = !t ? '' : t.cut ? `Take ${t.number}: cut off` : `Take ${t.number}, ${secs(t.spoken)}`;
  const text = b.now.text.toLowerCase(), names = b.first.say.filter(([w]) => text.includes(w.toLowerCase()));
  $('hint').textContent = b.first.hint;
  $('say').replaceChildren(...names.flatMap(([w, how]) => [node('dt', { textContent: w }), node('dd', { textContent: how })]));
  $('marks').hidden = !b.now.stress.length;
  $('notes').hidden = !b.first.hint && !names.length && !b.now.stress.length;
  drawText(b.now);
  timer(0, planned(b) / speed);
  drawTakes();
  buttons();
  if (state === 'idle') seek(video, clip(current)[0]);
}

function drawTakes() {
  const b = block();
  $('takes').replaceChildren(...b.takes.map(t => {
    const used = b.chosen === t.id, old = t.text !== b.now.text, note = [t.problem, old ? 'Other text.' : ''].filter(Boolean).join(' ');
    const li = node('li', {}, node('button', { className: 'use', onclick: () => { b.chosen = t.id; b.byHand = true; saveState(); show(); } },
      node('span', { className: 'name' }, `Take ${t.number}, ${secs(t.spoken)}`, ...(note ? [node('small', { textContent: note })] : [])), ...(used ? [icon('check')] : [])),
      ...(old ? [node('button', { textContent: 'Text is right', onclick: async () => { t.text = b.now.text; await saveTake(t); show(); } })] : []),
      node('button', { className: 'play', ariaLabel: `Play take ${t.number}`, onclick: () => { $('takesBox').close(); playTake(b, t); } }, icon('play')),
      node('button', { className: 'delete', ariaLabel: `Delete take ${t.number}`, onclick: () => deleteTake(b, t) }, icon('bin')));
    li.dataset.take = t.number;
    li.firstChild.setAttribute('aria-pressed', used);
    return li;
  }).reverse());
}

function go(i) {
  if (state === 'guide' || state === 'take') halt();
  if (state !== 'idle' || i < 0 || i >= project.blocks.length) return;
  current = i;
  say('');
  show();
}

/* ---------- Microphone ---------- */

/** The microphone sleeps while you listen: an iPhone otherwise plays quietly through the earpiece. */
function sleepMic() { if (PHONE || navigator.audioSession) mic.close(); }

async function startMic(id) {
  const problem = Mic.problem(), again = armed;
  if (problem) { say(problem); return false; }
  setState('busy');
  say('');
  const ask = setTimeout(() => { if (state === 'busy') say('Allow the microphone.'); }, 1000);
  try {
    let wanted = id;
    try { wanted ??= localStorage.voiceboothMic; } catch {}
    await mic.open(wanted || undefined);
    const list = await mic.devices(), active = mic.deviceId;
    $('micSelect').replaceChildren(...list.map((d, i) => node('option', { value: d.deviceId, textContent: d.label || 'Microphone ' + (i + 1) })));
    $('micSelect').value = active;
    const label = mic.track.label;
    armed = true;
    if ((!again || id) && /airpods|bluetooth|hands-?free|headset|buds/i.test(label)) tip = `${label} may sound like a phone call. The microphone of the ${PHONE ? 'phone' : 'computer'} is often better.`;
    try { localStorage.voiceboothMic = active; } catch {}
    stayAwake();
    return true;
  } catch (e) {
    mic.close();
    armed = false;
    say(Mic.explain(e));
    return false;
  } finally { clearTimeout(ask); if ($('message').textContent === 'Allow the microphone.') say(''); setState('idle'); }
}
/** Keeps the screen on. The phone ends this whenever the page is hidden, so it is asked again before each take. */
async function stayAwake() {
  if (lock || !navigator.wakeLock) return;
  try { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); } catch {}
}
function micGone(text) {
  if (state === 'busy') return;
  if (state === 'rec') finish(false, text);
  else { if (state === 'count') halt(); mic.close(); buttons(); }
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
    const stage = state === 'rec' || state === 'count', slow = Math.max(...peaks.map(x => x[1]));
    const db = x => 20 * Math.log10(Math.max(x, 1e-5));
    if (state === 'count') return void requestAnimationFrame(meter);
    const text = !stage ? '' : slow > 0.96 ? 'Too loud' : db(slow) > -34 ? '' : db(slow) > -56 ? 'Too quiet' : 'No sound';
    if ($('level').textContent !== text) $('level').textContent = text;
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
    tick() { if (live && !video.requestVideoFrameCallback && !video.paused) add(performance.now(), video.currentTime); },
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
  peaks = [];
  setState('count');
  say('');
  drawStrip();
  timer(0, planned(block()) / speed);
  clearMarks();
  $('liveText').textContent = 'Get ready';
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
    me.now = () => Math.min(to, from + (performance.now() - clock.zero) / 1000 * speed);
    if (video.currentTime >= to - 0.03) video.pause(); else if (stuck(me)) { clock.stop(); rescue(me.now); }
    highlight(b.now, from + t * speed);
    timer(Math.max(0, t - lead), target);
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
    setState('idle'); show(); say((note ? note + ' ' : '') + 'Too short to keep.');
    return;
  }
  const { speech, peak, level, problem } = analyse(samples);
  const take = { id: `${project.id}/${b.key}/${Date.now()}`, project: project.id, block: b.key, number: Math.max(0, ...b.takes.map(t => t.number)) + 1,
    text, length: samples.length / RATE, speech, spoken: speech[1] - speech[0], speed: spread, pre: PRE,
    peak, level, lost: holes, processed: mic.processed, cut: !!note, made: Date.now(),
    problem: note ? `Cut off. ${note}` : holes > 1400 ? 'Some sound was lost.' : problem };
  take.wav = encodeWav(samples);                           // in memory only until it is stored
  b.takes.push(take);
  // A take that was cut off never goes into the film by itself.
  if (!take.cut && (!b.byHand || !chosen(b))) b.chosen = take.id;
  const stored = saveTake(take).then(() => {               // now there is something to keep: Firefox asks the user here
    if (!asked && saving) { asked = true; store.safety(true).then(t => { warning &&= t; }); }
  });                           // the screen does not wait for the disk
  saveState();
  setState('idle');
  if (me.all && next && i + 1 < project.blocks.length) {
    current = i + 1;
    show();
    return record(true, true);
  }
  show();
  const more = !take.cut && b.chosen !== take.id ? [node('button', { textContent: 'Use take ' + take.number, onclick: () => { b.chosen = take.id; saveState(); show(); say(''); } })] : [];
  const keep = PHONE && saving && !take.cut && warning && (warning !== TIP || !remember('voiceboothTold')) ? warning : '';
  if (keep) { warning = ''; remember('voiceboothTold', 1); }
  say([take.problem, more.length ? `Take ${chosen(b).number} is still used.` : '', tip || keep].filter(Boolean).join(' '), ...more);
  tip = '';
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
  $('takesNote').replaceChildren(`Take ${t.number} deleted. `, node('button', { textContent: 'Undo', onclick: () => {
    b.takes.splice(at, 0, t);
    [b.chosen, b.byHand] = before;
    saveTake(t); saveState(); $('takesNote').textContent = ''; show();
  } }));
}

/* ---------- Listening ---------- */

async function playTake(b, t) {
  if (state === 'take' || state === 'guide') halt();
  if (state !== 'idle') return;
  sleepMic();
  player.unlock();
  stayAwake();
  say('');
  const me = session = { take: t.id }, [from, to] = clip(current), words = wordsOf(b, t);
  $('liveText').textContent = 'Take ' + t.number;
  setState('take');
  show();
  drawText(words);
  const wav = await soundOf(t).catch(() => null);
  if (session !== me) return;
  if (!wav) { halt(); return say('This take is not stored any more.'); }
  const samples = decodeWav(wav);
  player.play(samples, s => {
    const at = from + (s - t.pre) * t.speed;
    return s < t.pre ? { at: from, rate: 0 } : at >= to ? { at: to, rate: 0 } : { at, rate: t.speed };
  }, s => { highlight(words, from + (s - t.pre) * t.speed); timer(Math.max(0, Math.min(s, t.speech[1]) - t.speech[0]), planned(b)); }, halt);
}

async function hearGuide() {
  if (state === 'guide') return halt();
  if (state !== 'idle') return;
  say('');
  const me = session = {}, b = block(), [from, to] = clip(current);
  sleepMic();
  soundFor('playback');
  stayAwake();
  video.muted = !project.guide;
  $('liveText').textContent = project.guide ? 'Example' : 'Part ' + (current + 1);
  setState('guide');
  drawStrip();
  if (Math.abs(video.currentTime - from) > 0.05) video.currentTime = from;
  video.playbackRate = speed;
  await video.play().catch(() => {});                      // inside the tap, or a phone plays no sound
  if (session !== me) return;
  const step = () => {
    if (session !== me) return;
    const t = video.currentTime;
    highlight(b.now, t);
    timer(Math.max(0, t - b.first.words[0][0]) / speed, planned(b) / speed);
    if (t >= to || video.ended) return halt();
    if (stuck(me)) rescue();
    requestAnimationFrame(step);
  };
  step();
}

/* ---------- The whole film ---------- */

async function guideSamples() {
  if (!project.guide) return null;
  if (!guideTrack) try {
    const ctx = new OfflineAudioContext(1, 1, RATE);
    guideTrack = (await store.within(20000, ctx.decodeAudioData(await project.videoBlob.arrayBuffer()))).getChannelData(0);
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

async function openFilm(from = 0) {
  if (state !== 'idle') return;
  sleepMic();
  player.unlock();
  stayAwake();
  say('');
  setState('busy');
  try { reel = await buildReel(); } catch { setState('idle'); return say('The takes could not be read. Load the page again.'); }
  current = from;
  $('liveText').textContent = 'All parts';
  playFilm(from ? Math.max(0, reel.at[from][0] - 0.4) : 0);
}
async function playFilm(from) {
  const me = session = { film: true, starting: true, from }, cut = reel.samples.subarray(Math.round(from * RATE));
  me.part = -1;
  setState('film');
  setTimeout(() => { if (session === me) { me.starting = false; buttons(); } }, 1800);
  await player.play(cut, s => reel.map(s + from), s => filmAt(me, s + from), () => { if (session === me) { me.starting = false; me.ended = true; buttons(); } });
}
function filmAt(me, s) {
  if (session !== me) return;
  if (me.starting) { me.starting = false; buttons(); }
  const i = Math.max(0, reel.at.findLastIndex(([a]) => s >= a - 0.4)), b = project.blocks[i], shown = wordsOf(b, chosen(b)), w = shown.words, [a, z] = reel.at[i];
  if (me.part !== i) {
    me.part = current = i;
    drawStrip();
    drawText(shown);
    buttons();
    const note = chosen(b) ? '' : `Part ${i + 1} has no take.`;
    if ($('message').textContent !== note) say(note);
  }
  highlight(shown, w[0][0] + (s - a) / (z - a) * (w.at(-1)[1] - w[0][0]));
  timer(s, reel.length);
  $('strip').style.setProperty('--done', Math.max(0, Math.min(1, (s - a) / (z - a))));
}
async function toggleFilm() {
  if (session.ended || !player.playing) return playFilm(0);
  if (player.paused) await player.resume(); else await player.pause();
  buttons();
}

/* ---------- Export ---------- */

function openExport() {
  if (state !== 'idle') return;
  sleepMic();
  const missing = project.blocks.map((b, i) => done(b) ? 0 : i + 1).filter(Boolean);
  const lines = project.blocks.map((b, i) => { const t = chosen(b); return !t ? '' : t.problem ? `Part ${i + 1}: ${t.problem}` : t.text !== b.now.text ? `Part ${i + 1} was recorded with other text.` : ''; }).filter(Boolean);
  if (missing.length) lines.unshift(missing.length > 1 ? `Parts ${missing.join(', ')} have no take.` : `Part ${missing[0]} has no take.`);
  $('exportList').replaceChildren(...lines.map(textContent => node('li', { textContent })));
  $('exportDone').textContent = '';
  const share = canShare();
  $('exportShare').hidden = !share;
  $('exportSave').className = share ? '' : 'solid';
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
  $('exportDone').textContent = 'Getting ready';
  try {
    const d = new Date(), stamp = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-');
    const file = new File([await makeZip()], `${project.id}-voice-${stamp}.zip`, { type: 'application/zip' });
    if (zip !== me) return;
    me.file = file;
    $('exportDone').textContent = `${(file.size / 1e6).toFixed(1)} MB`;
    $('exportShare').disabled = $('exportSave').disabled = false;
  } catch { if (zip === me) $('exportDone').textContent = 'The file could not be made. Load the page again. Your takes are safe.'; }
}

async function shareZip() {
  try {
    await navigator.share({ files: [zip.file] });
    $('exportDone').textContent = 'Keep your takes until the file has arrived.';
  } catch (e) {
    if (e.name === 'AbortError') return;
    saveZip();                                             // some phones do not share a zip
    $('exportDone').textContent = `This phone cannot send it from here. ${zip.file.name} is in Downloads. Attach it to a message.`;
  }
}

function saveZip() {
  const link = URL.createObjectURL(zip.file), a = node('a', { href: link, download: zip.file.name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(link), 60000);
  $('exportDone').textContent = `${zip.file.name} is in ${IOS ? 'Files, Downloads' : 'Downloads'}.`;
}

/* ---------- Editing words ---------- */

const box = id => { if (state === 'idle') $(id).showModal(); };
$('edit').onclick = () => { $('editText').value = block().now.text; $('editReset').hidden = block().now === block().first; box('editor'); };
$('editor').querySelector('form').onsubmit = () => {
  const b = block(), text = tidy($('editText').value);
  if (!text || text === b.now.text) return;
  b.now = reword(b.first, text);
  saveState();
  show();
  say(b.takes.length ? 'Text changed. Record this part again.' : '');
};
$('editReset').onclick = () => { $('editText').value = block().first.text; };

/* ---------- Buttons and keys ---------- */

function main() {
  if (state === 'rec') finish(false);
  else if (state === 'idle') record();
  else if (state === 'film') toggleFilm();
  else if (state !== 'busy') halt();
}
$('record').onclick = main;
$('listen').onclick = () => { const b = block(), t = best(b); if (state === 'film') halt(); else if (t) playTake(b, t); else hearGuide(); };
$('next').onclick = () => {
  if (state === 'film') { halt(); openExport(); } else if (state === 'rec') finish(true); else if (project.blocks.every(done)) openFilm(); else go(open_());
};
$('look').onclick = () => setLook(ORDER[(ORDER.indexOf(look) + 1) % ORDER.length]);
$('notes').onclick = () => box('notesBox');
$('takesOpen').onclick = () => { $('takesNote').textContent = ''; box('takesBox'); };
$('parts').onclick = () => {
  const film = state === 'film';
  if (film && player.playing && !player.paused) toggleFilm();
  $('partsList').replaceChildren(...project.blocks.map((b, i) => {
    const e = node('li', {}, node('button', { onclick: () => { $('partsBox').close(); if (film && state === 'film') playFilm(Math.max(0, reel.at[i][0] - 0.4)); else go(i); } },
      node('span', { className: 'name', textContent: `${i + 1}  ${b.now.text}` }), ...(done(b) ? [icon('check')] : [])));
    e.firstChild.setAttribute('aria-current', i === current);
    return e;
  }));
  $('partsBox').showModal();
};
$('more').onclick = () => {
  const some = project.blocks.some(b => b.takes.length);
  $('guide').hidden = $('hearBox').hidden = !project.guide;
  $('recordAll').hidden = project.blocks.length < 2;
  $('filmOpen').hidden = $('exportOpen').hidden = $('erase').hidden = !some && !project.old.length;
  $('micRow').hidden = !armed || $('micSelect').options.length < 2;
  $('placeRow').hidden = !$('text').classList.contains('over');
  $('speed').value = Math.round(speed * 100);
  $('speedText').textContent = Math.round(speed * 100) + '%';
  $('hear').checked = hear;
  box('menu');
};
/** A row of the menu closes it first. */
const row = (id, run) => { $(id).addEventListener('click', () => { $('menu').close(); run(); }); };
row('guide', hearGuide);
row('recordAll', () => { current = 0; show(); record(true); });
row('filmOpen', () => openFilm());
row('exportOpen', openExport);
$('edit').addEventListener('click', () => $('menu').close());
$('exportSave').onclick = saveZip;
$('exportShare').onclick = shareZip;
$('export').addEventListener('close', () => { zip = null; });
$('micSelect').onchange = async e => { await startMic(e.target.value); sleepMic(); buttons(); };
$('speed').oninput = e => { speed = e.target.value / 100; $('speedText').textContent = e.target.value + '%'; timer(0, planned(block()) / speed); };
$('speed').onchange = saveState;
$('hear').onchange = e => { hear = e.target.checked; };
$('low').checked = remember('voiceboothLow') === '1';
$('low').onchange = e => { remember('voiceboothLow', e.target.checked ? '1' : ''); place(); };
document.querySelectorAll('[data-close]').forEach(b => { b.onclick = () => b.closest('dialog').close(); });
document.querySelectorAll('dialog').forEach(d => d.addEventListener('click', e => { if (e.target === d && !d.querySelector('textarea')) { const r = d.getBoundingClientRect(); if (e.clientY < r.top || e.clientX < r.left || e.clientX > r.right || e.clientY > r.bottom) d.close(); } }));

row('erase', () => {
  const n = project.blocks.reduce((x, b) => x + b.takes.length, project.old.length);
  $('confirmText').textContent = n === 1 ? 'Delete the take?' : `Delete all ${n} takes?`;
  $('confirmYes').onclick = async () => {
    $('confirm').close();
    try { await store.eraseTakes(project.id); } catch { return storageFailed(); }
    project.old = [];
    for (const b of project.blocks) { b.takes = []; b.chosen = null; b.byHand = false; }
    saveState(); say(''); show();
  };
  $('confirm').showModal();
});
$('leave').onclick = () => { if (state !== 'busy') history.back(); };
/** The back button and the back gesture of a phone close what is open before they leave the project. */
addEventListener('popstate', () => {
  if (body.dataset.view !== 'booth') { if (history.state?.booth) history.back(); return; }
  const box = document.querySelector('dialog[open]');
  if (box || state !== 'idle') {
    history.pushState({ booth: true }, '');
    if (box) box.close(); else if (state === 'rec') finish(false, 'You went back.'); else if (state !== 'busy') halt();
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

const typing = e => e.target.closest?.('textarea, select, input:not([type=checkbox]):not([type=range])');
addEventListener('keydown', e => {
  if (body.dataset.view !== 'booth' || typing(e) || e.metaKey || e.ctrlKey || e.altKey || document.querySelector('dialog[open]')) return;
  if (e.code === 'Space') {
    e.preventDefault();
    if (e.repeat) return;
    if (state === 'rec' && session.all) finish(true); else main();
  } else if (e.key === 'Escape') quit();
  else if (e.key === 'ArrowRight') go(current + 1);
  else if (e.key === 'ArrowLeft') go(current - 1);
  else if (e.key === 'v') $('look').click();
});
// Space always records, so it must not also press the button that has the focus.
addEventListener('keyup', e => { if (e.code === 'Space' && body.dataset.view === 'booth' && !typing(e) && !document.querySelector('dialog[open]')) e.preventDefault(); });
addEventListener('beforeunload', e => { if (state === 'rec' || (project && !saving && project.blocks.some(b => b.takes.length))) e.preventDefault(); });
document.addEventListener('visibilitychange', async () => {
  if (!document.hidden) return;
  if (state === 'rec') await finish(false, PHONE ? 'The screen locked or another app opened.' : 'The page was hidden.');
  else if (state !== 'idle' && state !== 'busy') halt();
  if (PHONE && document.hidden && state === 'idle') { mic.close(); buttons(); }
});
new ResizeObserver(place).observe(booth);
new ResizeObserver(place).observe($('foot'));
document.fonts?.ready.then(place);

/* ---------- Start screen ---------- */

$('openFile').onclick = () => $('projectInput').click();
$('projectInput').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) open(f); };
$('tryDemo').onclick = () => open(async () => {
  try { const r = await fetch('demo/demo.voicebooth', { signal: AbortSignal.timeout?.(30000) }); if (!r.ok) throw 0; return await r.blob(); } catch { throw new Error('The demo did not load. Are you online?'); }
});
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
