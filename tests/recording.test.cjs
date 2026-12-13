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

function harness() {
  const context = vm.createContext({
    navigator: {userAgent: 'iPhone'},
    document: {addEventListener() {}},
    performance: {now: () => 0},
    setTimeout, clearTimeout, setInterval, clearInterval, console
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

test('original import uses metadata, not a decoded frame as the prerequisite', async () => {
  const run = harness();
  const video = new EventTarget();
  Object.assign(video, {readyState: 1, videoWidth: 1920, videoHeight: 1080});
  await run('awaitVideoMetadata')(video);
  assert.equal(video.readyState, 1);
});

test('metadata event completes original import wait', async () => {
  const run = harness();
  const video = new EventTarget();
  Object.assign(video, {readyState: 0, videoWidth: 0, videoHeight: 0});
  const waiting = run('awaitVideoMetadata')(video);
  Object.assign(video, {readyState: 1, videoWidth: 1280, videoHeight: 720});
  video.dispatchEvent(new Event('loadedmetadata'));
  await waiting;
});

test('source errors reject the original metadata wait', async () => {
  const run = harness();
  const video = new EventTarget();
  const waiting = run('awaitVideoMetadata')(video);
  video.dispatchEvent(new Event('error'));
  await assert.rejects(waiting, /VIDEO DECODE FAILED/);
});

test('central import is not repurposed as cancel', () => {
  assert.match(html, /id="emptyImport"[^>]*>IMPORT/);
  assert.doesNotMatch(source, /CANCEL LOAD|IMPORT CANCELLED/);
  assert.doesNotMatch(html, /id="recordLoop"/);
});

test('release version and service worker retirement are consistent', () => {
  assert.match(html, /V2 \/ 0\.4\.27/);
  assert.match(html, /app\.js\?v=0427/);
  assert.doesNotMatch(sw, /addEventListener\('fetch'/);
  assert.match(sw, /registration\.unregister\(\)/);
  assert.doesNotMatch(source, /serviceWorker\.register\(/);
  assert.match(source, /registration\.unregister\(\)/);
});

test('video import is rolled back to the single existing playback element', () => {
  const start = source.indexOf('// Restore the single-element video import');
  assert.notEqual(start, -1);
  const end = source.indexOf('state.videoReady = true;', start);
  const branch = source.slice(start, end);
  assert.match(branch, /const video = \$\('sourceVideo'\)/);
  assert.equal((branch.match(/URL\.createObjectURL\(file\)/g) || []).length, 1);
  assert.equal((branch.match(/await awaitVideoMetadata\(video,/g) || []).length, 1);
  assert.doesNotMatch(source.slice(source.indexOf('async function openFile'), source.indexOf('function secondsToClock')), /createElement\('video'\)|probeUrl/);
  assert.match(branch, /setSourceDimensions\(video.videoWidth, video.videoHeight\)/);
});

test('native camera selection is not cleared before loading', () => {
  const listener = source.slice(source.indexOf("$('fileInput').addEventListener('change'"), source.indexOf("$('playButton').addEventListener('click'"));
  assert.ok(listener.indexOf('await openFile(f)') >= 0);
  assert.ok(listener.indexOf("input.value=''") > listener.indexOf('await openFile(f)'));
});

test('metadata is detected from readyState even if the browser omits events', async () => {
  const run = harness();
  const video = new EventTarget();
  Object.assign(video, {readyState: 0, videoWidth: 0, videoHeight: 0});
  const pending = run('awaitVideoMetadata')(video, () => {
    setTimeout(() => Object.assign(video, {readyState: 1, videoWidth: 1080, videoHeight: 1920}), 10);
  }, 1000);
  await pending;
});

test('timeout reports readiness and service worker state instead of assuming codec failure', async () => {
  const run = harness();
  const video = new EventTarget();
  Object.assign(video, {readyState: 0, networkState: 2, videoWidth: 0, videoHeight: 0});
  await assert.rejects(run('awaitVideoMetadata')(video, () => {}, 10), /TIMEOUT · R0\/N2\/SW OFF/);
});
