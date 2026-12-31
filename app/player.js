// Plays samples together with a silent video. The sound is the clock, the video follows it.
import { RATE } from './sound.js?v=13';
import { soundFor } from './mic.js?v=13';

const LEAD = 0.03, CROSS = 0.012, UP = Float32Array.from({ length: 33 }, (_, i) => Math.sin(i / 32 * Math.PI / 2)), DOWN = UP.map((_, i) => UP[32 - i]);
const SAME = { film: t => t, moment: t => t };

export class Player {
  constructor(video) { this.video = video; }

  /** Call inside a click or key press, so that the browser allows sound. */
  unlock() {
    soundFor('playback');
    // After a call or a change of headphones an old context can stay silent, so a stopped one is replaced.
    if (this.ctx && this.ctx.state !== 'running' && !this.run) { this.ctx.close(); this.ctx = null; }
    this.ctx ??= new AudioContext();
    if (this.ctx.state !== 'running') this.ctx.resume();
  }

  /** map(t) returns {at, rate}: the video time and speed for a moment of the sound. rate 0 holds the picture.
   *  place: {film(t), moment(film)} turn a moment of the sound into film time and back, for a change of take. */
  async play(samples, map, ontime, onend, from = 0, place = SAME) {
    this.stop();
    if (!this.ctx || this.ctx.state === 'closed') this.unlock();
    const run = this.run = { map, ontime, onend, place, length: samples.length / RATE }, v = this.video;
    v.muted = true;
    v.pause();
    const first = map(from);
    await seek(v, first.at);
    if (this.run !== run) return;
    const voice = this.voice(samples), start = this.ctx.currentTime + 0.08;
    voice.start(start, from);
    run.voice = voice;
    run.start = start - from;
    const step = () => {
      if (this.run !== run) return;
      const now = this.ctx.currentTime - (this.ctx.outputLatency || this.ctx.baseLatency || 0);
      if (run.next && now >= run.next.when) { Object.assign(run, run.next); run.next = null; const l = run.later; run.later = null; if (l) this.swap(...l); }
      const t = now - run.start;
      if (t >= run.length) { const { length, ontime, onend } = run; this.stop(); ontime(length); onend?.(); return; }
      if (now >= start && this.ctx.state === 'running') {
        const { at, rate } = run.map(t), off = v.currentTime - at;
        if (!rate) { v.pause(); if (Math.abs(off) > 0.08 && !v.seeking) v.currentTime = at; }
        else {
          if (Math.abs(off) > 0.3 && !v.seeking) v.currentTime = at + 0.03;
          v.playbackRate = Math.max(0.25, Math.min(3, rate * (1 - Math.max(-0.4, Math.min(0.4, off * 2)))));
          if (v.paused) v.play().catch(() => {});
        }
        this.drift = rate ? off : 0;
        run.ontime(t);
      }
      requestAnimationFrame(step);
    };
    step();
  }
  /** One sound with its own volume. Copying a long take takes time, so this comes before the moment of its start is set. */
  voice(samples) {
    const buf = this.ctx.createBuffer(1, Math.max(1, samples.length), RATE), src = this.ctx.createBufferSource(), gain = this.ctx.createGain();
    buf.copyToChannel(samples, 0);
    src.buffer = buf; src.connect(gain).connect(this.out());
    return { src, gain, start: (when, from) => src.start(when, Math.max(0, from)) };
  }
  out() { return this.ctx.destination; }
  /**
   * Another take while it plays, without a gap: both sounds cross within 12 ms. The last wish counts if they come fast.
   */
  swap(samples, map, ontime, onend, place = SAME) {
    const run = this.run;
    if (!run?.voice) return false;                         // not started yet
    if (run.next) { run.later = [samples, map, ontime, onend, place]; return true; }
    const voice = this.voice(samples), when = this.ctx.currentTime + LEAD, from = place.moment(run.place.film(when - run.start)), length = samples.length / RATE;
    if (!(from >= 0 && from < length - 0.05)) return false;
    const old = run.voice;
    voice.start(when, from);
    old.gain.gain.setValueCurveAtTime(DOWN, when, CROSS);
    voice.gain.gain.setValueAtTime(0, 0); voice.gain.gain.setValueCurveAtTime(UP, when, CROSS);
    old.src.stop(when + CROSS + 0.01);
    run.voice = voice;
    run.next = { when, start: when - from, map, ontime, onend, place, length };
    return true;
  }
  get playing() { return !!this.run; }
  get paused() { return !!this.ctx && this.ctx.state !== 'running'; }
  async pause() { this.video.pause(); await this.ctx.suspend(); }
  async resume() { await this.ctx.resume(); }
  stop() {
    if (!this.run) return;
    try { this.run.voice?.src.stop(); } catch {}
    this.run = null;
    this.video.pause();
    if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
  }
}

export function seek(v, to) {
  return new Promise(ok => {
    if (Math.abs(v.currentTime - to) < 0.001 && !v.seeking) return ok();
    const done = () => { clearTimeout(late); v.removeEventListener('seeked', done); ok(); };
    const late = setTimeout(done, 1500);
    v.addEventListener('seeked', done);
    v.currentTime = to;
  });
}
