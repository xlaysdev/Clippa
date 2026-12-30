# Clippa

Clippa is a browser-native video editor prototype built with plain HTML, CSS, and JavaScript.

## Run
Open `index.html` in a modern desktop browser. No build step or dependencies are required.

## Current prototype
- Import local video, audio, and image files
- Add imported media to a multi-lane timeline
- Move clips and adjust start, duration, opacity, and track
- Preview video and image clips
- Add editable text overlays
- Basic preview filter presets
- Save and reopen a project metadata JSON file
- Spacebar playback toggle and delete selected clip

## Important limitations
This is the first foundation, not a finished professional NLE. Project JSON currently stores edit metadata, not copies of the imported media. Export rendering, audio mixing, keyframe automation, transitions, masks, and a frame-accurate compositing engine are not implemented yet. Browser export should be added using a dedicated render pipeline (for example WebCodecs where supported, with a MediaRecorder fallback) and explicit audio/video compositing.

## Planned milestones
1. Stable media bin, timeline selection, snapping, trimming, splitting, and multi-clip playback.
2. Audio waveform, volume automation, transitions, and keyframe curves.
3. Effects stack, color controls, masks, and blend modes.
4. Project relinking and robust autosave.
5. Actual MP4/WebM export with quality, resolution, and frame-rate controls.
