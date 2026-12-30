import { valueAt, isAnimated } from './anim.js';
import { sourceTime, clipEnd, isActive } from './model.js';
import { uid, clamp } from './util.js';

const once = (el, ok) => new Promise((resolve, reject) => {
  const done = (fn, arg) => { el.removeEventListener(ok, good); el.removeEventListener('error', bad); fn(arg); };
  const good = () => done(resolve);
  const bad = () => done(reject, new Error('The browser could not decode this file'));
  el.addEventListener(ok, good);
  el.addEventListener('error', bad);
});

export class Media {
  constructor() {
    this.assets = new Map();
    this.videos = new Map();
    this.fontVersion = 0;
    this.ac = null;
    this.nodes = [];
  }

  audioContext() { return (this.ac ||= new AudioContext()); }
  get(id) { return this.assets.get(id); }

  async add(blob, name, id = uid()) {
    const mime = blob.type || '';
    const ext = name.split('.').pop().toLowerCase();
    const kind = mime.startsWith('image/') || /^(png|jpe?g|gif|webp|bmp|svg)$/.test(ext) ? 'image'
      : mime.startsWith('audio/') || /^(mp3|wav|ogg|m4a|aac|flac|opus)$/.test(ext) ? 'audio' : 'video';
    const url = URL.createObjectURL(blob);
    const asset = { id, name, kind, blob, url, duration: 0, width: 0, height: 0, audio: null, peaks: null, thumb: null };
    try {
      if (kind === 'image') {
        const img = new Image();
        img.src = url;
        await img.decode();
        Object.assign(asset, { el: img, width: img.naturalWidth, height: img.naturalHeight, thumb: this.thumb(img) });
      } else if (kind === 'video') {
        const v = this.makeVideo(url);
        await once(v, 'loadeddata');
        if (!v.videoWidth) throw new Error('No decodable video track (HEVC is not supported by every browser; convert to H.264)');
        if (!Number.isFinite(v.duration)) { v.currentTime = 1e7; await once(v, 'seeked'); }
        Object.assign(asset, { duration: v.duration, width: v.videoWidth, height: v.videoHeight });
        v.currentTime = Math.min(0.1, v.duration / 2);
        await once(v, 'seeked');
        asset.thumb = this.thumb(v);
      }
      if (kind !== 'image') {
        try {
          asset.audio = await this.audioContext().decodeAudioData(await blob.arrayBuffer());
          asset.peaks = peaksOf(asset.audio);
          if (kind === 'audio') asset.duration = asset.audio.duration;
        } catch (e) {
          if (kind === 'audio') throw new Error('The browser could not decode this audio file');
        }
      }
    } catch (e) {
      URL.revokeObjectURL(url);
      throw new Error(`${name}: ${e.message}`);
    }
    this.assets.set(id, asset);
    return asset;
  }

  makeVideo(url) {
    const v = document.createElement('video');
    Object.assign(v, { muted: true, playsInline: true, preload: 'auto', src: url });
    v._seq = 0;
    v.addEventListener('seeked', () => v._seq++);
    return v;
  }

  thumb(el) {
    const c = document.createElement('canvas');
    const w = el.videoWidth || el.naturalWidth, h = el.videoHeight || el.naturalHeight;
    c.height = 54;
    c.width = Math.max(1, Math.round((54 * w) / h));
    c.getContext('2d').drawImage(el, 0, 0, c.width, c.height);
    return c.toDataURL('image/png');
  }

  videoFor(clip) {
    let e = this.videos.get(clip.id);
    if (!e || e.assetId !== clip.assetId) {
      const a = this.get(clip.assetId);
      if (!a) return null;
      this.videos.set(clip.id, (e = { assetId: clip.assetId, el: this.makeVideo(a.url) }));
    }
    return e.el;
  }

  /** Exact positioning for export and frame stepping. */
  async seek(targets) {
    await Promise.all(targets.map(async ({ clip, time }) => {
      const v = this.videoFor(clip);
      if (v.readyState < 2) await once(v, 'loadeddata');
      v.pause();
      if (Math.abs(v.currentTime - time) < 0.0005 && !v.seeking) return;
      v.currentTime = time;
      await once(v, 'seeked');
    }));
  }

  /** Keeps video elements following the playhead without blocking the frame. */
  sync(project, targets, playing) {
    const live = new Set();
    for (const { clip, time } of targets) {
      const v = this.videoFor(clip);
      live.add(clip.id);
      if (playing && !clip.reverse) {
        v.playbackRate = clamp(clip.speed, 0.1, 16);
        if (v.paused) { v.currentTime = time; v.play().catch(() => {}); }
        else if (Math.abs(v.currentTime - time) > 0.15) v.currentTime = time;
      } else {
        if (!v.paused) v.pause();
        if (!v.seeking && Math.abs(v.currentTime - time) > 0.008) v.currentTime = time;
      }
    }
    for (const [id, e] of this.videos) if (!live.has(id) && !e.el.paused) e.el.pause();
  }

  /** Schedules every audible clip from timeline time `from` into ctx; used by preview and export. */
  scheduleAudio(ctx, project, from, when) {
    const nodes = [];
    for (const clip of project.clips) {
      const asset = this.get(clip.assetId);
      const track = project.tracks.find((t) => t.id === clip.trackId);
      if (!asset?.audio || !track || track.muted || clipEnd(clip) <= from) continue;
      let buffer = asset.audio, offsetIn = clip.in;
      if (clip.reverse) {
        buffer = (asset.reversed ||= reverseBuffer(ctx, asset.audio));
        offsetIn = Math.max(0, asset.audio.duration - (clip.in + clip.dur * clip.speed));
      }
      const skip = Math.max(0, from - clip.start);
      const at = when + Math.max(0, clip.start - from);
      const offset = offsetIn + skip * clip.speed;
      const length = (clip.dur - skip) * clip.speed;
      if (offset >= buffer.duration || length <= 0) continue;
      const src = ctx.createBufferSource(), gain = ctx.createGain();
      src.buffer = buffer;
      src.playbackRate.value = clip.speed;
      const volume = (lt) => {
        let v = Math.max(0, valueAt(clip.props.volume, lt));
        if (clip.tin?.type !== 'none') v *= clamp(lt / clip.tin.dur, 0, 1);
        if (clip.tout?.type !== 'none') v *= clamp((clip.dur - lt) / clip.tout.dur, 0, 1);
        return v;
      };
      gain.gain.setValueAtTime(volume(skip), at);
      if (isAnimated(clip.props.volume) || clip.tin.type !== 'none' || clip.tout.type !== 'none') {
        for (let lt = skip + 0.02; lt < clip.dur; lt += 0.02) gain.gain.linearRampToValueAtTime(volume(lt), at + lt - skip);
      }
      src.connect(gain).connect(ctx.destination);
      src.start(at, offset, length);
      nodes.push(src);
    }
    return nodes;
  }

  startAudio(project, from) {
    this.stopAudio();
    const ac = this.audioContext();
    ac.resume();
    const when = ac.currentTime + 0.05;
    this.nodes = this.scheduleAudio(ac, project, from, when);
    return when;
  }

  stopAudio() {
    for (const n of this.nodes) { try { n.stop(); } catch { /* already ended */ } n.disconnect(); }
    this.nodes = [];
  }

  pauseVideos() { for (const e of this.videos.values()) e.el.pause(); }

  async addFont(file) {
    const family = file.name.replace(/\.[^.]+$/, '');
    const face = new FontFace(family, await file.arrayBuffer());
    await face.load();
    document.fonts.add(face);
    this.fontVersion++;
    return family;
  }

  activeAudible(project, t) { return project.clips.some((c) => isActive(c, t) && this.get(c.assetId)?.audio); }
  sourceTime(clip, lt) { return sourceTime(clip, lt, this.get(clip.assetId)?.duration); }
}

function peaksOf(buf) {
  const data = buf.getChannelData(0), step = Math.max(1, Math.floor(buf.sampleRate / 100));
  const peaks = new Float32Array(Math.ceil(data.length / step));
  for (let i = 0; i < peaks.length; i++) {
    let m = 0;
    for (let j = i * step, end = Math.min(data.length, j + step); j < end; j++) m = Math.max(m, Math.abs(data[j]));
    peaks[i] = m;
  }
  return peaks;
}

/** Onset times (s) from 100 Hz peaks: a sharp rise above the local average. */
export function detectBeats(peaks, rate = 100, minGap = 0.25) {
  const out = [];
  let last = -Infinity;
  for (let i = 0; i < peaks.length; i++) {
    const from = Math.max(0, i - 50);
    let avg = 0;
    for (let j = from; j < i; j++) avg += peaks[j];
    avg /= Math.max(1, i - from);
    const rise = peaks[i] - (i ? peaks[i - 1] : 0);
    if (peaks[i] > 0.15 && peaks[i] > avg * 1.5 && rise > 0.08 && i / rate - last >= minGap) { out.push(i / rate); last = i / rate; }
  }
  return out;
}

function reverseBuffer(ctx, buf) {
  const out = ctx.createBuffer(buf.numberOfChannels, buf.length, buf.sampleRate);
  for (let c = 0; c < buf.numberOfChannels; c++) out.getChannelData(c).set(Float32Array.from(buf.getChannelData(c)).reverse());
  return out;
}
