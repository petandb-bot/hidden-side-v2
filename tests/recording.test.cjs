'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');
const source = readFileSync(require('node:path').join(__dirname, '..', 'app.js'), 'utf8');

// Exercise the actual recording state machine with a deterministic asynchronous
// MediaRecorder stub. It intentionally becomes inactive before final data/stop.
function harness() {
  const elements = new Map();
  const cls = { add() {}, remove() {}, toggle() {} };
  const element = id => {
    if (!elements.has(id)) elements.set(id, { hidden: true, classList: cls, style: {}, setAttribute() {} });
    return elements.get(id);
  };
  let now = 1000;
  let stopped = false;
  const track = { stop() { stopped = true; }, requestFrame() {} };
  class Recorder {
    static isTypeSupported(mime) { return mime.includes('mp4'); }
    constructor(stream, options) { this.state = 'inactive'; this.mimeType = options.mimeType; }
    start() { this.state = 'recording'; }
    stop() { this.state = 'inactive'; }
  }
  const context = vm.createContext({
    console, Blob, File, MediaRecorder: Recorder,
    navigator: { userAgent: 'iPhone', maxTouchPoints: 5 },
    document: { getElementById: element, addEventListener() {}, hidden: false, body: {classList: cls} },
    performance: { now: () => now }, frameRate() {}, setTimeout, clearTimeout, setInterval, clearInterval
  });
  const run = code => vm.runInContext(code, context);
  run(source);
  context.mockStream = { getTracks: () => [track], getVideoTracks: () => [track] };
  run(`
    gl = {};
    canvas = {width: 640, height: 480, captureStream: () => mockStream};
    state.imageReady = true;
    state.type = 'photo';
    state.fileName = 'source.png';
    state.originalW = 3840;
    state.originalH = 2160;
    state.element = {};
    state.frameDirty = false;
    sourceCtx = {drawImage() {}};
    allocateSourceTexture = () => {};
    setRenderSize = () => {};
    uploadSource = () => {};
    renderFrame = () => {};
    setSourceDimensions = () => {};
    updateAccident = () => {};
    setStatus = () => {};
  `);
  return { run, element, context, setNow: t => { now = t; }, tracksStopped: () => stopped };
}

test('mobile recording is capped at 1920px and 24fps with five-minute data headroom', () => {
  const { run } = harness();
  const result = run(`recordSettings(2160,3840,OUTPUT_PRESETS.max,'fine',true)`);
  assert.equal(result.height, 1920);
  assert.equal(result.width, 1080);
  assert.equal(result.fps, 24);
  assert.ok(result.bitrate * 300 / 8 < run('MAX_RECORD_BYTES'));
  assert.equal(run('MAX_RECORD_SECONDS'), 300);
  assert.equal(run("recordSettings(3840,2160,OUTPUT_PRESETS.max,'fine',false).width"), 2560);
  assert.equal(run('recorderMimeTypes()[0]'), 'video/mp4;codecs=avc1');
});

test('300-second limit waits for final data, excludes encoder finishing time and preserves actual MIME', async () => {
  const h = harness();
  await h.run('startRecording()');
  assert.equal(h.run('state.isRecording'), true);
  h.run("state.recorder.ondataavailable({data:new Blob(['first'],{type:'video/mp4'})})");
  h.setNow(301000);
  h.run('draw()');
  assert.equal(h.run('state.recordStopping'), true);
  assert.equal(h.run('state.recorder.state'), 'inactive');
  assert.equal(h.run('state.recordedBlob'), null);
  h.setNow(321000);
  h.run("state.recorder.ondataavailable({data:new Blob(['last'],{type:'video/mp4'})}); state.recorder.onstop()");
  assert.equal(await h.run('state.recordedBlob.text()'), 'firstlast');
  assert.equal(h.run('state.recordDuration'), 300);
  assert.equal(h.run('state.stopReason'), '5 MIN LIMIT');
  assert.ok(h.run('state.recordedName.endsWith(".mp4")'));
  assert.equal(h.element('exportPanel').hidden, false);
  assert.equal(h.tracksStopped(), true);
});

test('inactive encoder still receives its final chunk before UI unlock', async () => {
  const h = harness();
  await h.run('startRecording()');
  h.setNow(7000);
  h.run("state.recorder.state='inactive'; stopRecording('MANUAL STOP')");
  assert.equal(h.run('state.recordStopping'), true);
  h.setNow(9000);
  h.run("state.recorder.ondataavailable({data:new Blob(['final'],{type:'video/webm'})}); state.recorder.onstop()");
  assert.equal(h.run('state.recordDuration'), 6);
  assert.ok(h.run('state.recordedName.endsWith(".webm")'));
  assert.equal(h.run('state.recordStopping'), false);
});

test('unexpected encoder stop exposes partial result instead of claiming success', async () => {
  const h = harness();
  await h.run('startRecording()');
  h.run("state.recorder.ondataavailable({data:new Blob(['partial'],{type:'video/mp4'})}); state.recorder.onstop()");
  assert.equal(h.element('exportHeading').textContent, 'PARTIAL VIDEO · CHECK FILE');
  assert.match(h.element('exportDetails').textContent, /ENCODER STOPPED/);
});

test('video import waits for a decoded frame, not only metadata', async () => {
  const h = harness();
  const video = new EventTarget();
  Object.assign(video, { readyState: 1, videoWidth: 640, videoHeight: 480, seeking: false });
  h.run('globalThis.testVideo = null');
  // Cross-context EventTarget is usable by native add/removeEventListener.
  const promise = h.run('awaitVideoFrame')(video, 1000);
  let completed = false;
  promise.then(() => { completed = true; });
  video.dispatchEvent(new Event('loadedmetadata'));
  await Promise.resolve();
  assert.equal(completed, false);
  video.readyState = 2;
  video.dispatchEvent(new Event('loadeddata'));
  await promise;
  assert.equal(completed, true);
});

test('video source loop is optional; looping is limited by wall time, not source position', async () => {
  const h = harness();
  h.run(`
    state.type = 'video'; state.videoReady = true; state.loopRecording = true;
    state.element = { currentTime: 0, readyState: 2, ended: false, pause(){}, play(){return Promise.resolve();}, loop:false };
    changeVideoSourceSize = () => {};
  `);
  await h.run('startRecording()');
  assert.equal(h.run('state.element.loop'), true);
  h.setNow(301000);
  h.run('draw()');
  assert.equal(h.run('state.stopReason'), '5 MIN LIMIT');
  h.run("state.recorder.ondataavailable({data:new Blob(['clip'],{type:'video/mp4'})}); state.recorder.onstop()");
  assert.equal(h.run('state.recordDuration'), 300);
});

test('single-pass video recording stops when the source ends', async () => {
  const h = harness();
  h.run(`
    state.type = 'video'; state.videoReady = true;
    state.element = { currentTime: 0, readyState: 2, ended: false, pause(){}, play(){return Promise.resolve();}, loop:true };
    changeVideoSourceSize = () => {};
  `);
  await h.run('startRecording()');
  assert.equal(h.run('state.element.loop'), false);
  h.setNow(6000);
  h.run('state.element.ended=true; draw()');
  assert.equal(h.run('state.stopReason'), 'SOURCE END');
  h.run("state.recorder.ondataavailable({data:new Blob(['clip'],{type:'video/mp4'})}); state.recorder.onstop()");
  assert.equal(h.run('state.recordDuration'), 5);
});

test('video import allows three minutes, or five for files at least 200 MiB', () => {
  const h = harness();
  assert.equal(h.run('videoImportTimeout(10 * 1024 * 1024)'), 180000);
  assert.equal(h.run('videoImportTimeout(200 * 1024 * 1024 - 1)'), 180000);
  assert.equal(h.run('videoImportTimeout(200 * 1024 * 1024)'), 300000);
  assert.equal(h.run('videoImportTimeout(1024 * 1024 * 1024)'), 300000);
});

test('video import succeeds when readyState changes without a media event', async () => {
  const h = harness();
  const video = new EventTarget();
  Object.assign(video, {readyState: 1, videoWidth: 1920, videoHeight: 1080, seeking: false});
  const messages = [];
  const promise = h.run('awaitVideoFrame')(video, 1000, {onProgress: message => messages.push(message)});
  assert.match(messages[0], /DECODING FRAME/);
  video.readyState = 2;
  await promise;
});

test('video import cancel rejects immediately and cleans up listeners', async () => {
  const h = harness();
  const video = new EventTarget();
  Object.assign(video, {readyState: 0, videoWidth: 0, videoHeight: 0, seeking: false});
  const controller = new AbortController();
  const promise = h.run('awaitVideoFrame')(video, 180000, {signal: controller.signal});
  controller.abort();
  await assert.rejects(promise, {name: 'AbortError', message: 'IMPORT CANCELLED'});
});

test('video import distinguishes metadata timeout from first-frame timeout', async () => {
  const h = harness();
  const video = new EventTarget();
  Object.assign(video, {readyState: 0, videoWidth: 0, videoHeight: 0, seeking: false});
  await assert.rejects(h.run('awaitVideoFrame')(video, 10), /VIDEO METADATA TIMEOUT/);
  Object.assign(video, {readyState: 1, videoWidth: 1920, videoHeight: 1080});
  await assert.rejects(h.run('awaitVideoFrame')(video, 10), /VIDEO FRAME TIMEOUT/);
});

test('unsupported video codecs fail immediately instead of waiting for a timeout', async () => {
  const h = harness();
  const video = new EventTarget();
  Object.assign(video, {readyState: 0, videoWidth: 0, videoHeight: 0, error: {code: 4}});
  await assert.rejects(h.run('awaitVideoFrame')(video, 300000), /VIDEO FORMAT REJECTED/);
});

test('camera MOV MIME gets an MP4-tagged fallback without copying a large file', () => {
  const h = harness();
  const candidates = h.run('videoMimeCandidates');
  assert.deepEqual(Array.from(candidates(new File(['sample'], 'capture.MOV', {type:'video/quicktime'}))), ['video/quicktime', 'video/mp4']);
  assert.deepEqual(Array.from(candidates(new File(['sample'], 'capture.MOV'))), ['video/quicktime', 'video/mp4', '']);
  assert.deepEqual(Array.from(candidates(new File(['sample'], 'clip.webm', {type:'video/webm'}))), ['video/webm']);
});

test('QuickTime format rejection retries with a new URL and does not double-load', async () => {
  const h = harness();
  const urls = new Map(), revoked = [], videos = [];
  let next = 0;
  h.context.URL = {
    createObjectURL(blob) { const url = 'blob:test-' + ++next; urls.set(url, blob); return url; },
    revokeObjectURL(url) { revoked.push(url); urls.delete(url); }
  };
  class Video extends EventTarget {
    constructor(){ super(); this.readyState = 0; this.style = {}; this.loadCalls = 0; }
    setAttribute() {}
    removeAttribute() {}
    remove() { this.removed = true; }
    load() { this.loadCalls++; }
    pause() {}
    play() { return Promise.resolve(); }
    set src(url) {
      queueMicrotask(() => {
        if (urls.get(url).type === 'video/quicktime') {
          this.error = {code:4, message:'format failed'};
          this.dispatchEvent(new Event('error'));
        } else {
          this.readyState = 2;
          this.videoWidth = 1920; this.videoHeight = 1080;
          this.dispatchEvent(new Event('loadedmetadata'));
        }
      });
    }
  }
  h.context.document.createElement = () => { const video = new Video(); videos.push(video); return video; };
  h.context.document.body.appendChild = () => {};
  const file = new File(['movie-body'], 'capture.MOV', {type:'video/quicktime'});
  const result = await h.run('prepareVideoSource')(file, {timeoutMs:1000});
  assert.equal(videos.length, 2);
  assert.equal(videos[0].removed, true);
  assert.equal(videos[0].loadCalls, 1); // disposal only
  assert.equal(videos[1].loadCalls, 0);
  assert.equal(result.video, videos[1]);
  assert.equal(urls.get(result.objectUrl).type, 'video/mp4');
  assert.equal(await urls.get(result.objectUrl).text(), 'movie-body');
  assert.deepEqual(revoked, ['blob:test-1']);
});

test('camera file input remains intact during and after a successful import', async () => {
  const h = harness();
  const input = { files: [new File(['video'], 'capture.MOV')], value: 'capture.MOV' };
  let resolve;
  h.context.fakeImport = (file, selected) => {
    assert.equal(selected, input);
    assert.equal(input.value, 'capture.MOV');
    return new Promise(done => { resolve = done; });
  };
  h.run('openFile = fakeImport');
  const pending = h.run('onFileSelected')({currentTarget:input});
  assert.equal(input.value, 'capture.MOV');
  h.context.selected = input;
  h.run('state.sourceInput = selected');
  resolve();
  await pending;
  assert.equal(input.value, 'capture.MOV');
});

test('opening another picker preserves the input holding the current camera file', () => {
  const h = harness();
  const clone = { value: 'capture.MOV', addEventListener() {} };
  const input = { id:'fileInput', value:'capture.MOV', cloneNode: () => clone,
    removeAttribute() { this.id = ''; }, after(el) { assert.equal(el, clone); } };
  h.context.selected = input;
  h.run('state.sourceInput = selected');
  assert.equal(h.run('nextFilePicker')(input), clone);
  assert.equal(input.value, 'capture.MOV');
  assert.equal(clone.value, '');
  assert.equal(clone.id, 'fileInput');
  assert.equal(h.run('state.sourceInput'), input);
});

test('cancel interrupts the bounded camera snapshot read', async () => {
  const h = harness();
  let reader;
  h.context.FileReader = class {
    constructor() { reader = this; this.readyState = 0; }
    readAsArrayBuffer() { this.readyState = 1; }
    abort() { this.readyState = 2; this.aborted = true; }
  };
  const ctrl = new AbortController();
  const pending = h.run('readCameraSnapshot')(new File(['capture'], 'capture.MOV'), 10000, ctrl.signal);
  ctrl.abort();
  await assert.rejects(pending, {name:'AbortError'});
  assert.equal(reader.aborted, true);
});
