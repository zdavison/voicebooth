// The microphone: opened once, always listening for the level, cut into takes by time.
import { resample } from './sound.js?v=14';

const UA = navigator.userAgent;
export const IOS = /iPhone|iPad|iPod/.test(UA) || (/Macintosh/.test(UA) && navigator.maxTouchPoints > 1);
export const PHONE = IOS || /Android/.test(UA) || matchMedia('(pointer: coarse)').matches;
export const APPLE = IOS || (/AppleWebKit/.test(UA) && !/Chrome|Chromium/.test(UA));

/** iPhone: what the sound is for. 'playback' uses the loudspeaker and ignores the silent switch. */
export function soundFor(type) { if (navigator.audioSession) try { navigator.audioSession.type = type; } catch {} }

const RAW = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };

export class Mic {
  blocks = []; keeping = false; offset = Infinity; peak = 0; onlost = () => {}; onpause = () => {};

  static problem() {
    if (!window.isSecureContext) return 'This address is not secure, so the browser keeps the microphone off. Open the page through https.';
    if (!navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode) return PHONE
      ? `This app cannot use the microphone. Open this page in ${IOS ? 'Safari' : 'Chrome'} itself, not inside a mail or chat app.`
      : 'This browser cannot record here. Use a current Chrome, Edge, Safari or Firefox.';
    return '';
  }
  static explain(e) {
    if ((e.name === 'NotAllowedError' || e.name === 'SecurityError') && IOS) return /CriOS|FxiOS|EdgiOS/.test(navigator.userAgent)
      ? 'The microphone is blocked. Open the Settings app, Apps, then this browser, and turn on Microphone. Come back and try again. Your takes are safe.'
      : 'The microphone is blocked. Tap the button at the left of the address, then the website settings, and set Microphone to Allow. If it is not there: Settings app, Apps, Safari, Microphone. Then load the page again. Your takes are safe.';
    if ((e.name === 'NotAllowedError' || e.name === 'SecurityError') && PHONE) return 'The microphone is blocked. Tap the icon at the left of the address, Permissions, Microphone, Allow. If it is not there: Settings app, Apps, Chrome, Permissions, Microphone. Then try again. Your takes are safe.';
    if (e.name === 'NotAllowedError' || e.name === 'SecurityError') return /system/i.test(e.message)
      ? 'The computer blocks the microphone for this browser. On a Mac: System Settings, Privacy & Security, Microphone. Turn the browser on, then try again.'
      : 'The microphone is blocked for this page. Open the site settings next to the address, allow the microphone, then try again.';
    if (e.name === 'NotFoundError' || e.name === 'OverconstrainedError') return 'No microphone found. Connect one, then try again.';
    if (e.name === 'NotReadableError') return 'Another app is using the microphone. Close it, then try again.';
    return 'The microphone did not start: ' + (e.message || e.name);
  }

  get on() { return !!this.track && this.track.readyState === 'live'; }

  async open(deviceId) {
    this.close();
    soundFor('play-and-record');
    const want = { ...RAW, channelCount: { ideal: 1 }, sampleRate: { ideal: 48000 } };
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: deviceId ? { ...want, deviceId: { exact: deviceId } } : want });
    } catch (e) {
      if (!deviceId || (e.name !== 'OverconstrainedError' && e.name !== 'NotFoundError')) throw e;
      stream = await navigator.mediaDevices.getUserMedia({ audio: want });   // the remembered one is gone
    }
    this.stream = stream;
    this.track = stream.getAudioTracks()[0];
    this.track.onended = () => { this.onlost(); };
    // The phone took the microphone away: a call, Siri, another app.
    this.track.onmute = () => { this.onpause(); };
    this.lost = 0;
    if (window.MediaStreamTrackProcessor) this.readDirect(); else await this.readThroughContext(stream);
    const late = performance.now() + 3000;
    while (!this.blocks.length && performance.now() < late) await new Promise(r => setTimeout(r, 30));
    const silent = this.ctx && this.ctx.state !== 'running';   // Firefox without any sound output
    if (!this.blocks.length && silent && !PHONE) { this.close(); throw new Error('the browser finds no sound output. Connect headphones or speakers, then try again.'); }
    if (!this.blocks.length) { this.close(); throw new Error(PHONE ? 'it sends no sound. Try again.' : 'it sends no sound. Check it in the system settings, or choose another browser.'); }
  }

  /**
   * Chrome and Edge: the samples exactly as the microphone delivers them. An AudioContext runs on the clock of
   * the loudspeaker and drops or repeats 10 ms of the microphone now and then to keep up.
   */
  async readDirect() {
    const reader = this.reader = new MediaStreamTrackProcessor({ track: this.track, maxBufferSize: 1000 }).readable.getReader();
    let frame = 0, due = null;
    try {
      for (;;) {
        const { value: a, done } = await reader.read();
        if (done || this.reader !== reader) { a?.close(); return; }
        const data = new Float32Array(a.numberOfFrames);
        a.copyTo(data, { planeIndex: 0, format: 'f32-planar' });
        if (a.numberOfChannels > 1) {
          const other = new Float32Array(a.numberOfFrames);
          a.copyTo(other, { planeIndex: 1, format: 'f32-planar' });
          for (let i = 0; i < data.length; i++) data[i] = (data[i] + other[i]) / 2;
        }
        this.rate = a.sampleRate;
        if (due !== null && a.timestamp - due > 8000) this.lost += Math.round((a.timestamp - due) / 1e6 * a.sampleRate);
        due = a.timestamp + data.length / a.sampleRate * 1e6;
        a.close();
        this.take({ frame, data });
        frame += data.length;
      }
    } catch {}
  }

  async readThroughContext(stream) {
    try {
      // Safari: only the rate of the device itself is free of crackle. The take is converted afterwards.
      this.ctx = APPLE ? new AudioContext() : new AudioContext({ sampleRate: 48000 });
      this.source = this.ctx.createMediaStreamSource(stream);
    } catch {                                              // some browsers refuse another rate than the device's
      this.ctx?.close();
      this.ctx = new AudioContext();
      this.source = this.ctx.createMediaStreamSource(stream);
    }
    this.rate = this.ctx.sampleRate;
    this.ctx.onstatechange = () => { if (this.ctx?.state === 'interrupted') this.onpause(); };
    await this.ctx.audioWorklet.addModule(new URL('capture-worklet.js', import.meta.url));
    this.node = new AudioWorkletNode(this.ctx, 'capture', { channelCount: 1, channelCountMode: 'explicit' });
    this.node.port.onmessage = e => this.take(e.data);
    const mute = this.ctx.createGain();
    mute.gain.value = 0;                                   // connected, so that every browser runs it, but silent
    this.source.connect(this.node).connect(mute).connect(this.ctx.destination);
    if (this.ctx.state !== 'running') await Promise.race([this.ctx.resume(), new Promise(r => setTimeout(r, 1000))]);
  }

  close() {
    this.stream?.getTracks().forEach(t => { t.onended = t.onmute = null; t.stop(); });
    this.reader?.cancel().catch(() => {});
    if (this.node) this.node.port.onmessage = null;
    this.ctx?.close();
    this.track = this.stream = this.ctx = this.node = this.reader = null;
    this.blocks = []; this.offset = Infinity; this.recent = [];
  }

  async devices() {
    return (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'audioinput' && d.deviceId !== 'communications');
  }
  /** true if the browser still changes the sound, null if it does not say */
  get processed() {
    const s = this.track?.getSettings() ?? {}, on = [s.echoCancellation, s.noiseSuppression, s.autoGainControl].filter(x => x !== undefined);
    return on.length ? on.some(x => x && x !== 'none') : null;
  }
  get deviceId() { return this.track?.getSettings().deviceId; }

  recent = [];
  take({ frame, data }) {
    const sr = this.rate, end = (frame + data.length) / sr * 1000;
    // Delivery can only be late, so the smallest delay of the last seconds links both clocks.
    this.recent.push(performance.now() - end);
    if (this.recent.length > 250) this.recent.shift();
    this.offset = Math.min(...this.recent);
    for (let i = 0; i < data.length; i++) { const a = Math.abs(data[i]); if (a > this.peak) this.peak = a; }
    this.blocks.push({ frame, data, lost: this.lost });
    this.heardAt = performance.now();
    this.onsound?.(data, frame);
    if (!this.keeping) while (this.blocks.length > 2 && frame - this.blocks[0].frame > 3 * sr) this.blocks.shift();
  }

  /** Loudest sample since the last call. */
  level() { const p = this.peak; this.peak = 0; return p; }

  get late() { return this.track?.getSettings().latency || 0; }
  /** When a sample was sound in the air, on the clock of the page. */
  timeOf(frame) { return (frame / this.rate - this.late) * 1000 + this.offset; }
  keep() { this.keeping = true; }
  drop() { this.keeping = false; }

  /** The sound between two moments of performance.now(), as 48 kHz samples. */
  async cut(from, to) {
    const sr = this.rate, late = this.late;
    const frameAt = ms => Math.round(((ms - this.offset) / 1000 + late) * sr);
    const a = frameAt(from), b = frameAt(to), stop = performance.now() + 700;
    const reached = () => { const l = this.blocks.at(-1); return l && l.frame + l.data.length >= b; };
    while (!reached() && performance.now() < stop && this.on) await new Promise(r => setTimeout(r, 15));
    const got = this.blocks.at(-1), end = got ? Math.min(b, got.frame + got.data.length) : a;
    const out = new Float32Array(Math.max(0, end - a));
    let next = null, holes = 0, before = null;
    for (const { frame, data, lost } of this.blocks) {
      if (frame + data.length <= a || frame >= end) continue;
      if (next !== null && frame > next) holes += frame - next;
      next = frame + data.length;
      before ??= lost;
      if (lost > before) { holes += lost - before; before = lost; }
      const s = Math.max(0, a - frame), e = Math.min(data.length, end - frame);
      out.set(data.subarray(s, e), frame + s - a);
    }
    return { samples: await resample(out, sr), holes: Math.round(holes * 48000 / sr) };
  }
}
