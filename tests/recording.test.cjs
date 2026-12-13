'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');

const root = join(__dirname, '..');
const source = readFileSync(join(root, 'app.js'), 'utf8');
const html = readFileSync(join(root, 'index.html'), 'utf8');
const sw = readFileSync(join(root, 'sw.js'), 'utf8');

function harness(overrides = {}) {
  const context = vm.createContext({
    navigator: {userAgent: 'iPhone'},
    document: {addEventListener() {}},
    performance: {now: () => 0},
    setTimeout, clearTimeout, setInterval, clearInterval, console, ...overrides
  });
  vm.runInContext(source, context);
  return code => vm.runInContext(code, context);
}

test('five-minute recording limit and mobile data budget are restored', () => {
  const run = harness();
  assert.equal(run('MAX_RECORD_SECONDS'), 300);
  assert.equal(run('MAX_RECORD_BYTES'), 256 * 1024 * 1024);
  assert.equal(run('recordBitrate(1920,1080,{bitrate:12000000})'), 5000000);
  assert.ok(run('recordBitrate(1920,1080,{bitrate:12000000}) * MAX_RECORD_SECONDS / 8 < MAX_RECORD_BYTES'));
});

test('metadata alone does not complete import before a decoded frame', async () => {
  const run = harness();
  const video = new EventTarget();
  Object.assign(video, {readyState: 1, videoWidth: 1920, videoHeight: 1080});
  const pending = run('awaitVideoFrame')(video, () => {}, 1000);
  let complete = false;
  pending.then(() => { complete = true; });
  await Promise.resolve();
  assert.equal(complete, false);
  video.readyState = 2;
  video.dispatchEvent(new Event('loadeddata'));
  await pending;
  assert.equal(complete, true);
});

test('first decoded frame event completes import wait', async () => {
  const run = harness();
  const video = new EventTarget();
  Object.assign(video, {readyState: 0, videoWidth: 0, videoHeight: 0});
  const waiting = run('awaitVideoFrame')(video);
  Object.assign(video, {readyState: 2, videoWidth: 1280, videoHeight: 720});
  video.dispatchEvent(new Event('loadeddata'));
  await waiting;
});

test('source errors reject the original metadata wait', async () => {
  const run = harness();
  const video = new EventTarget();
  const waiting = run('awaitVideoFrame')(video);
  video.dispatchEvent(new Event('error'));
  await assert.rejects(waiting, /VIDEO DECODE FAILED/);
});

test('central import is not repurposed as cancel', () => {
  assert.match(html, /id="emptyImport"[^>]*>IMPORT/);
  assert.doesNotMatch(source, /CANCEL LOAD|IMPORT CANCELLED/);
  assert.doesNotMatch(html, /id="recordLoop"/);
});

test('release version and service worker retirement are consistent', () => {
  assert.match(html, /V2 \/ 0\.4\.28/);
  assert.match(html, /app\.js\?v=0428/);
  assert.doesNotMatch(sw, /addEventListener\('fetch'/);
  assert.match(sw, /registration\.unregister\(\)/);
  assert.doesNotMatch(source, /serviceWorker\.register\(/);
  assert.match(source, /registration\.unregister\(\)/);
});

test('one fresh visible native playback element supplies the GPU input', async () => {
  const video = new EventTarget();
  Object.assign(video, {readyState: 0, videoWidth: 0, videoHeight: 0, setAttribute() {},
    load() { throw Error('initial load() must not be called'); },
    play() {
      assert.equal(this.src, 'blob:test');
      Object.assign(this, {readyState: 2, videoWidth: 1080, videoHeight: 1920});
      this.dispatchEvent(new Event('loadeddata'));
      return Promise.resolve();
    }
  });
  const classes = new Set();
  const host = {};
  const stage = {
    classList: {add: value => classes.add(value)},
    insertBefore(node, anchor) { assert.equal(node, video); assert.equal(anchor, host); }
  };
  const run = harness({
    document: {addEventListener() {}, createElement(tag) { assert.equal(tag, 'video'); return video; },
      getElementById(id) { return id === 'stage' ? stage : host; }},
    URL: {createObjectURL() { return 'blob:test'; }}
  });
  assert.equal(run('createNativeVideo()'), video);
  assert.equal(video.id, 'sourceVideo');
  assert.equal(video.muted, true);
  assert.equal(video.playsInline, true);
  assert.equal(video.controls, true);
  assert.ok(classes.has('is-video-loading'));
  await run('loadNativeVideo')(video, {}, 0);
  assert.equal(video.readyState, 2);
  assert.match(source, /state.element = video;[\s\S]*?await loadNativeVideo\(video, file, ticket\)/);
  assert.doesNotMatch(html, /<video id="sourceVideo"/);
});

test('native camera selection is not cleared before loading', () => {
  const listener = source.slice(source.indexOf("$('fileInput').addEventListener('change'"), source.indexOf("$('playButton').addEventListener('click'"));
  assert.ok(listener.indexOf('await openFile(f)') >= 0);
  assert.ok(listener.indexOf("input.value=''") > listener.indexOf('await openFile(f)'));
});

test('decoded frame is detected from readyState even if the browser omits events', async () => {
  const run = harness();
  const video = new EventTarget();
  Object.assign(video, {readyState: 0, videoWidth: 0, videoHeight: 0});
  const pending = run('awaitVideoFrame')(video, () => {
    setTimeout(() => Object.assign(video, {readyState: 2, videoWidth: 1080, videoHeight: 1920}), 10);
  }, 1000);
  await pending;
});

test('timeout reports readiness and service worker state instead of assuming codec failure', async () => {
  const run = harness();
  const video = new EventTarget();
  Object.assign(video, {readyState: 0, networkState: 2, videoWidth: 0, videoHeight: 0});
  await assert.rejects(run('awaitVideoFrame')(video, () => {}, 10), /TIMEOUT · R0\/N2\/SRC NONE\/SW OFF/);
});
