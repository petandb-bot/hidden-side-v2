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
  assert.match(source, /state.element = video;[\s\S]*?await loadNativeVideo\(video, file, ticket,/);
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

function importHarness(modes, share = {}) {
  const nodes = {}, videos = [], revoked = [], statuses = [];
  const file = {name:'camera.mov', type:'video/quicktime', size:45865338};
  const doc = {
    addEventListener() {},
    getElementById(id) {
      if (id === 'sourceVideo') return nodes[id];
      return nodes[id] ??= {style:{}, classList:{add(){}, remove(){}, contains(){return false}, toggle(){}},
        setAttribute(){}, insertBefore(v){ nodes.sourceVideo = v; }};
    },
    createElement(tag) {
      assert.equal(tag, 'video');
      const mode = modes[videos.length];
      const video = Object.assign(new EventTarget(), {
        readyState:0, networkState:0, paused:true, setAttribute(){}, removeAttribute(){}, load(){}, pause(){},
        remove(){delete nodes.sourceVideo;},
        play() {
          if (mode === 'blocked') return Promise.reject({name:'NotAllowedError'});
          if (mode === 'ok') {
            Object.assign(this,{readyState:2, networkState:1, videoWidth:1080, videoHeight:1920, paused:false});
            this.dispatchEvent(new Event('loadeddata'));
          }
          if (mode === 'busy') this.networkState = 2;
          return Promise.resolve();
        }
      });
      videos.push(video);
      return video;
    }
  };
  const run = harness({document:doc, navigator:{userAgent:'iPhone', ...share}, statuses,
    console:{error(){}}, setTimeout:(fn,ms)=>setTimeout(fn,ms===3000?5:40),
    URL:{createObjectURL(f){assert.equal(f,file);return 'blob:'+videos.length;},revokeObjectURL(url){revoked.push(url);}}});
  run('gl=sourceCtx=program={}; resetFeedback=scheduleAccident=setSourceDimensions=()=>{}; setStatus=m=>statuses.push(m)');
  return {run, file, videos, nodes, revoked, statuses};
}

test('R0/N0 recreates the decoder once and revokes the stale URL', async () => {
  const {run,file,videos,revoked} = importHarness(['empty','ok']);
  await run('openFile')(file);
  assert.equal(videos.length,2);
  assert.deepEqual(revoked,['blob:1']);
  assert.equal(run('state.element'),videos[1]);
  assert.equal(run('state.videoReady'),true);
});

test('second stall stops automatically and preserves the exact original', async () => {
  const {run,file,videos,nodes} = importHarness(['empty','empty']);
  await run('openFile')(file);
  assert.equal(videos.length,2);
  assert.equal(run('recoveryFile'),file);
  assert.equal(nodes.videoRecovery.hidden,false);
  assert.equal(nodes.importButton.disabled,false);
});

test('active loading is never restarted at the empty-state deadline', async () => {
  const {run,file,videos} = importHarness(['busy']);
  await run('openFile')(file);
  assert.equal(videos.length,1);
  assert.equal(run('recoveryFile'),file);
});

test('blocked playback allows manual play and preserves source across share cancellation', async () => {
  const shared = [];
  const {run,file,videos,nodes} = importHarness(['blocked','ok'],{
    canShare:()=>true,share:async data=>{shared.push(data.files[0]);throw {name:'AbortError'};}
  });
  await run('openFile')(file);
  assert.equal(videos.length,1);
  assert.equal(nodes.videoRecovery.hidden,false);
  await run('saveOriginal()');
  assert.equal(shared[0],file);
  assert.equal(run('recoveryFile'),file);
  const attempt=run('openFile(recoveryFile,true)');
  assert.equal(videos[1].paused,false);
  await attempt;
  assert.equal(nodes.videoRecovery.hidden,true);
  assert.equal(run('state.videoReady'),true);
});

test('unsupported share falls back to the unmodified video download', async () => {
  const {run,file} = importHarness(['blocked']);
  await run('openFile')(file);
  run('downloadBlob=(blob,name)=>{globalThis.saved={blob,name}}');
  await run('saveOriginal()');
  assert.equal(run('saved.blob'),file);
  assert.equal(run('saved.name'),file.name);
});
