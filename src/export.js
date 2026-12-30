import { Output, Mp4OutputFormat, WebMOutputFormat, BufferTarget, CanvasSource, AudioBufferSource, getFirstEncodableVideoCodec, getFirstEncodableAudioCodec } from 'mediabunny';
import { projectDuration } from './model.js';

export async function pickFormat(w, h, bitrate) {
  const opt = { width: w, height: h, bitrate };
  const audio = async (list) => getFirstEncodableAudioCodec(list, { numberOfChannels: 2, sampleRate: 48000, bitrate: 192000 });
  const avc = await getFirstEncodableVideoCodec(['avc'], opt);
  const aac = await audio(['aac']);
  if (avc && aac) return { ext: 'mp4', mime: 'video/mp4', video: avc, audio: aac, format: new Mp4OutputFormat() };
  const vp = await getFirstEncodableVideoCodec(['vp9', 'vp8', 'av1'], opt);
  const opus = await audio(['opus']);
  if (vp && opus) return { ext: 'webm', mime: 'video/webm', video: vp, audio: opus, format: new WebMOutputFormat() };
  throw new Error('This browser has no usable video+audio encoder. Use a current Chrome or Edge.');
}

export async function exportVideo({ project, renderer, media, canvas, bitrate = 8e6, onProgress = () => {}, signal }) {
  if (typeof VideoEncoder === 'undefined') throw new Error('Export needs WebCodecs (Chrome, Edge, or a recent Safari/Firefox).');
  const duration = projectDuration(project);
  if (!duration) throw new Error('The timeline is empty.');
  // Encoders require even dimensions.
  const p = { ...project, w: project.w & ~1, h: project.h & ~1 };
  const f = await pickFormat(p.w, p.h, bitrate);
  const output = new Output({ format: f.format, target: new BufferTarget() });
  const video = new CanvasSource(canvas, { codec: f.video, bitrate });
  output.addVideoTrack(video, { frameRate: p.fps });
  const hasAudio = p.clips.some((c) => media.get(c.assetId)?.audio && !p.tracks.find((t) => t.id === c.trackId)?.muted);
  let audio = null;
  if (hasAudio) { audio = new AudioBufferSource({ codec: f.audio, bitrate: 192000 }); output.addAudioTrack(audio); }
  try {
    await output.start();
    const frames = Math.round(duration * p.fps);
    for (let i = 0; i < frames; i++) {
      if (signal?.aborted) throw new DOMException('Export cancelled', 'AbortError');
      const t = i / p.fps;
      await media.seek(renderer.videoTargets(p, t));
      renderer.render(p, t);
      await video.add(t, 1 / p.fps);
      if (i % 3 === 0) { onProgress(i / frames); await new Promise((r) => setTimeout(r)); }
    }
    if (audio) {
      const ctx = new OfflineAudioContext(2, Math.ceil((frames / p.fps) * 48000), 48000);
      media.scheduleAudio(ctx, p, 0, 0);
      await audio.add(await ctx.startRendering());
    }
    await output.finalize();
  } catch (e) {
    await output.cancel().catch(() => {});
    throw e;
  }
  onProgress(1);
  return { blob: new Blob([output.target.buffer], { type: f.mime }), ext: f.ext, codecs: `${f.video}+${hasAudio ? f.audio : 'no audio'}` };
}
