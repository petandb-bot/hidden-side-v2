# HIDDEN SIDE V2 · v0.4.24

A local browser-based image/video processing instrument built with p5.js 1.11.13, WebGL1 / GLSL ES 1.00.

## Base and scope

v0.4.24 restores the v0.4.19 metadata-first import sequence. The original file and native camera picker source are retained; codec re-labeling and memory-copy retries are removed. v0.4.22 extends and makes video import timeouts cancellable. v0.4.21 improves five-minute recording, video import and export reliability without changing the five visual engines, TRAIL/DRIFT, FOCUS or PNG export.

## UI refinements in v0.4.18

- Removed the redundant `PROCESS / 05` title; RESEED now sits beside the five mode tabs.
- Removed the permanent status footer; short-lived messages appear over the preview, and longer error messages remain visible for 6.5 seconds.
- Distinct button hierarchy: subdued OPEN FILE, light SAVE IMAGE, violet RECORD; clearer active state for mode variants, CALM/BREAK, and ACCIDENT.
- Controls and processing engines are unchanged, including GHOST, RESEED, FOCUS, quality modes, photo/video import and capture.

## Controls and quality

- **PREVIEW** selects the live long-edge resolution: ECO 520px / BALANCED 720px / FINE 960px.
- **OUTPUT STANDARD:** still up to 2048px; video up to 1280px long edge (~720p in 16:9).
- **OUTPUT HIGH:** still up to 3072px; video up to 1920px long edge (~1080p in 16:9).
- **OUTPUT MAX:** still up to 4096px; video up to 2560px long edge (~1440p in 16:9) on desktop, or 1920px on mobile.
- Recordings run for up to **5 minutes**, without audio. Video sources record once by default; enable **REC LOOP ON** in the preview to repeat a short source until STOP or the five-minute limit. Keep the app in the foreground.
- Mobile capture is capped at 24 fps, a 1920px long edge and a 4 Mbps target bitrate (~150 MB at five minutes); desktop retains up to 30 fps, 2560px and 12 Mbps. Capture stops when received chunks reach approximately 256 MiB or 512 MiB respectively; the final chunk can exceed the threshold. Actual size, frame rate and encoder behavior vary.
- H.264/MP4 is preferred when supported, with WebM fallback. Finalization waits for the encoder stop event (up to 45 seconds) and shows the stop reason; interrupted recordings are marked partial. The export dialog pauses rendering while saving. File dimensions never exceed those of the source.
- Video imports wait up to 3 minutes, or 5 minutes for files of 200 MiB or more. The loading status shows elapsed time. Import completes when metadata is available; decoding starts during playback, not as a prerequisite for import. Use CANCEL LOAD to abort without losing the previous source. The recording seek timeout is 45 seconds.
- Native camera capture retains the selected file input until its source is replaced. The original MOV/MP4 is read without copying or re-labeling. PLAY is available as soon as metadata is ready; recording and still export require a decoded frame.
- High-resolution video may cause frame drops on less capable devices. Try STANDARD if recording fails.

## Use

1. Open `index.html` over HTTPS (e.g. GitHub Pages). Internet access is required to load p5.js from its CDN.
2. Choose a photo/video with IMPORT, adjust processing, then SAVE IMAGE for PNG output.
3. Use FOCUS to examine the image without the control panel (CLOSE or Escape to return). On phones, landscape orientation provides more useful width.
4. To record an animated result, click RECORD and click STOP when finished. Once `VIDEO READY` appears, choose **SAVE FILE** or SHARE VIDEO when supported.
5. On deploying to GitHub Pages, replace **all** project files, including `sw.js`, to update the cached app version.

## Verification and limits

- v0.4.24: JavaScript syntax and simulated tests cover metadata-only import, original-file loading, playback ordering and readiness gating. iPhone physical-device verification remains outstanding.
- v0.4.23: JavaScript syntax and simulated regression tests cover native camera input retention, sequential format fallback and cleanup. Native iPhone camera capture is not verified on physical hardware.
- v0.4.22: JavaScript syntax and regression tests cover import timeout sizing, readiness polling, cancellation and explicit metadata/frame timeout messages. Real-device large-video import remains unverified.
- v0.4.21: JavaScript syntax and seven Node.js state-machine regression tests passed (`node --test tests/recording.test.cjs`). Tests cover the elapsed-time cap, single-pass/loop behavior, encoder finalization ordering, partial results, bitrate/size/fps limits and video-frame readiness. They use a simulated MediaRecorder, not a real mobile encoder. Five-minute iPhone capture and Photos import remain unverified.
- v0.4.19: JavaScript syntax and recording limit logic checked; five-minute real-device capture remains unverified.
- Previous versions: JavaScript syntax was checked with Node.js.
- A Chromium integration test **with a 2D substitute for the GPU processing renderer** passed photo import -> record -> STOP -> WebM creation -> file download. The saved WebM was decoded as VP8 with multiple frames. The video import -> record -> STOP -> export-dialog flow also passed.
- Responsive layouts at 320×568, 375×667, 390×844, and 1280×800 were checked for horizontal overflow.
- WebGL shader text is unchanged from v0.4.15. Actual GPU rendering, full-resolution recording, and iPhone Safari recording/share-sheet behavior still require real-device testing.
