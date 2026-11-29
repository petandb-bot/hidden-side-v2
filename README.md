# HIDDEN SIDE V2 · v0.4.20 — Material Separation

A local browser-based image/video processing instrument built with p5.js 1.11.13, WebGL1 / GLSL ES 1.00.

## Base and scope

Experimental branch. Stable v0.4.19 is preserved in main and archive/v0.4.19. Five engines, their existing palettes and variants, controls, five-minute recording, and output presets are retained.

- UNDER: oriented layer shear and compression.
- NEGATIVE: spatially varying chemical response and restrained displacement.
- RELIEF: fine and broad gradients with the existing lighting model.
- SEEP: contour-guided feedback and luminance-dependent stain/film affinity.
- GHOST: subtle per-channel and luminance-dependent history retention.
- Shared optical and retro processing is weighted per material.

No additional framebuffer or render pass. RELIEF adds four source samples per fragment. This is a conservative material pass, not a full temporal simulation. Visual comparison and real-device recording tests are still required.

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
- Recordings last up to **5 minutes**, without audio, or until the source video ends. Target bitrate is capped at 5 Mbps on mobile and 12 Mbps on desktop; capture stops when received chunks reach approximately 256 MiB or 512 MiB respectively. The final chunk may exceed this threshold. Keep the app in the foreground. The encoding format is browser-dependent (WebM/MP4). File dimensions never exceed those of the source.
- High-resolution video may cause frame drops on less capable devices. Try STANDARD if recording fails.

## Use

1. Open `index.html` over HTTPS (e.g. GitHub Pages). Internet access is required to load p5.js from its CDN.
2. Choose a photo/video with IMPORT, adjust processing, then SAVE IMAGE for PNG output.
3. Use FOCUS to examine the image without the control panel (CLOSE or Escape to return). On phones, landscape orientation provides more useful width.
4. To record an animated result, click RECORD and click STOP when finished. Once `VIDEO READY` appears, choose **SAVE FILE** or SHARE VIDEO when supported.
4. On deploying to GitHub Pages, replace **all** project files, including `sw.js`, to update the cached app version.

## Verification and limits

- v0.4.20: JavaScript syntax and static shader checks; actual browser rendering, visual equivalence and performance remain unverified.
- v0.4.19: JavaScript syntax and recording limit logic checked; five-minute real-device capture remains unverified.
- Previous versions: JavaScript syntax was checked with Node.js.
- A Chromium integration test **with a 2D substitute for the GPU processing renderer** passed photo import -> record -> STOP -> WebM creation -> file download. The saved WebM was decoded as VP8 with multiple frames. The video import -> record -> STOP -> export-dialog flow also passed.
- Responsive layouts at 320×568, 375×667, 390×844, and 1280×800 were checked for horizontal overflow.
- The v0.4.20 fragment shader differs from the stable release. Actual GPU rendering, full-resolution recording, and iPhone Safari recording/share-sheet behavior still require real-device testing.
