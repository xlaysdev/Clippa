# Clippa

Clippa is a lightweight, browser-native video editor built with plain HTML, CSS, and JavaScript modules. There is no bundler or dependency install.

## Run
Open `index.html` in a modern browser. If your browser blocks ES modules from local files, run a static server in the project folder (for example, `python -m http.server 8000`) and open `http://localhost:8000`.

## Project structure
- `index.html` — app shell only
- `styles/app.css` — interface styling
- `src/state.js` — editor state and shared helpers
- `src/timeline.js` — layer/timeline rendering
- `src/app.js` — editor interactions, preview, media import, and project I/O

## Layer system
- Create and rename independent layers
- Reorder layers with up/down controls
- Toggle layer visibility and lock state
- Add imported media to the selected unlocked layer
- Move clips between layers from the inspector
- Delete a layer and its clips with confirmation

## Current capabilities
- Import local video, audio, and image files
- Multi-layer timeline with clip positioning and duration/opacity controls
- Video/image/text preview, simple preview filters, playback controls
- Save and open project metadata as JSON

## Known limitations
This is an actively developed editor foundation, not yet a CapCut/After Effects replacement. Project JSON stores edit metadata, not media bytes; re-import original media after opening a project. Preview compositing is currently basic, audio mixing/waveforms, keyframes, transitions, masks, precise trimming/splitting, and real MP4/WebM rendering are not implemented yet.