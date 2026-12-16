# HIDDEN SIDE V2 · v0.4.29

A local browser-based image/video processing instrument built with p5.js 1.11.13, WebGL1 / GLSL ES 1.00.

## Import recovery

Video import starts automatically and goes directly to the processed preview after the first frame is uploaded to the GPU. If native playback requires a tap, use the normal **PLAY** button; it continues the same decoder, or restarts it once if native loading never began. **SAVE ORIGINAL** is shown only if import needs recovery. It shares the unmodified video or falls back to a file download. Save it before selecting another file or leaving the page. No automatic Photos backup is performed.

## Base and scope

v0.4.29 removes the separate TRY PLAY flow, keeps the selected native video for a manual PLAY when necessary, and waits for the first GPU frame before enabling editing/export. Transient frame extraction errors no longer prevent rendering of an already uploaded frame. Recording and processing settings are unchanged.

v0.4.28 replaces the initially hidden playback element with a fresh native video attached visibly to the stage, starts playback directly from the selected file as verified in diagnostic test D, and retains that same element for GPU processing. Five-minute recording and the prior service worker retirement remain unchanged.

v0.4.27 temporarily retires the app service worker to match the native video decoder diagnostic conditions. Video metadata readiness is checked using events and polling; the original 5-minute recording limit and memory-aware output limits from v0.4.19 are restored. Offline caching is temporarily disabled.

v0.4.26 restores the direct, single-video-element import path from v0.4.7 (commit `ed45ee3`), removing the detached metadata probe introduced in v0.4.8. The v0.4.18 effects, interface, photo import and 45-second recording limit are retained. The file picker selection is held until import completes. Later revisions remain in Git history.

v0.4.18 is a UI-only refinement of v0.4.17. The fragment shader, the five visual engines, TRAIL/DRIFT, FOCUS logic, PNG export, the 45-second MediaRecorder workflow, and the original format limits are unchanged.

## UI refinements in v0.4.18

- Removed the redundant `PROCESS / 05` title; RESEED now sits beside the five mode tabs.
- Removed the permanent status footer; short-lived messages appear over the preview, and longer error messages remain visible for 6.5 seconds.
- Distinct button hierarchy: subdued OPEN FILE, light SAVE IMAGE, violet RECORD; clearer active state for mode variants, CALM/BREAK, and ACCIDENT.
- Controls and processing engines are unchanged, including GHOST, RESEED, FOCUS, quality modes, photo/video import and capture.

## Controls and quality

- **PREVIEW** selects the live long-edge resolution: ECO 520px / BALANCED 720px / FINE 960px.
- **OUTPUT STANDARD:** still up to 2048px; video up to 1280px long edge (~720p in 16:9).
- **OUTPUT HIGH:** still up to 3072px; video up to 1920px long edge (~1080p in 16:9).
- **OUTPUT MAX:** still up to 4096px; video up to 2560px long edge (~1440p in 16:9).
- Recordings last at most **5 minutes** (or earlier at source end / memory limit), without audio. The encoding format is browser-dependent (WebM/MP4). File dimensions never exceed those of the source.
- High-resolution video may cause frame drops on less capable devices. Try STANDARD if recording fails.

## Use

1. Open `index.html` over HTTPS (e.g. GitHub Pages). Internet access is required to load p5.js from its CDN.
2. Choose a photo/video with IMPORT, adjust processing, then SAVE IMAGE for PNG output.
3. Use FOCUS to examine the image without the control panel (CLOSE or Escape to return). On phones, landscape orientation provides more useful width.
4. To record an animated result, click RECORD and click STOP when finished. Once `VIDEO READY` appears, choose **SAVE FILE** or SHARE VIDEO when supported.
4. On deploying to GitHub Pages, replace **all** project files, including `sw.js`, to update the cached app version.

## Verification and limits

- JavaScript syntax was checked with Node.js.
- A Chromium integration test **with a 2D substitute for the GPU processing renderer** passed photo import -> record -> STOP -> WebM creation -> file download. The saved WebM was decoded as VP8 with multiple frames. The video import -> record -> STOP -> export-dialog flow also passed.
- Responsive layouts at 320×568, 375×667, 390×844, and 1280×800 were checked for horizontal overflow.
- WebGL shader text is unchanged from v0.4.15. Actual GPU rendering, full-resolution recording, and iPhone Safari recording/share-sheet behavior still require real-device testing.
