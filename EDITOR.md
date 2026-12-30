# Clippa full editor (dist/clippa.html)

Browser video editor: layers, keyframes with easing curves, effects, transitions, text animation, cutouts, beat markers and video export. No server; media stays in your browser.

Use `dist/clippa.html` — open it in a current Chrome or Edge. Press **Demo edit** for a sample project.

## Develop

    npm install
    npm run build      # src/ -> dist/clippa.html
    npm test           # unit tests
    node test/e2e.mjs <output-dir> <test-video>   # needs Playwright + Chromium

## Limits

- Cutouts are traced by hand (optionally keyframed). There is no automatic person detection.
- HEVC (iPhone) footage only imports if your browser can decode it; convert to H.264 otherwise.
- Export is MP4 (H.264/AAC) where the browser can encode it, otherwise WebM.
- Changing speed also changes audio pitch. No frame interpolation, 3D camera or expressions.

Third party: [Mediabunny](https://mediabunny.dev) (MPL-2.0), Anton font (OFL-1.1).
