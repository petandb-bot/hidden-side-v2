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
  assert.match(html, /V2 \/ 0\.4\.29/);
  assert.match(html, /app\.js\?v=0429/);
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
  const nodes = {}, videos = [], revoked = [], statuses = [], uploaded = [], rendered = [];
  const stageClasses = new Set();
  const file = {name:'camera.mov', type:'video/quicktime', size:45865338};
  const doc = {
    addEventListener() {},
    getElementById(id) {
      if (id === 'sourceVideo') return nodes[id];
      return nodes[id] ??= {style:{}, classList:id==='stage' ? {add(v){stageClasses.add(v)},remove(v){stageClasses.delete(v)},contains(v){return stageClasses.has(v)},toggle(){}} : {add(){}, remove(){}, contains(){return false}, toggle(){}},
        setAttribute(){}, insertBefore(v){ nodes.sourceVideo = v; }};
    },
    createElement(tag) {
      assert.equal(tag, 'video');
      const mode = modes[videos.length];
      let calls = 0;
      const video = Object.assign(new EventTarget(), {
        readyState:0, networkState:0, currentTime:0, paused:true, setAttribute(){}, removeAttribute(){}, load(){}, pause(){},
        remove(){delete nodes.sourceVideo;},
        play() {
          const action = Array.isArray(mode) ? mode[Math.min(calls++, mode.length-1)] : mode;
          if (action === 'blocked') { this.networkState=1; return Promise.reject({name:'NotAllowedError'}); }
          if (action === 'error') { this.error={code:4}; this.dispatchEvent(new Event('error')); }
          if (action === 'ok') {
            Object.assign(this,{readyState:2, networkState:1, videoWidth:1080, videoHeight:1920, paused:false});
            this.dispatchEvent(new Event('loadeddata'));
          }
          if (action === 'busy') this.networkState = 2;
          return Promise.resolve();
        }
      });
      videos.push(video);
      return video;
    }
  };
  const run = harness({document:doc, navigator:{userAgent:'iPhone', ...share}, statuses, uploaded, rendered, stageClasses,
    console:{error(){},warn(){}}, setTimeout:(fn,ms)=>setTimeout(fn,ms===3000?5:40),
    URL:{createObjectURL(f){assert.equal(f,file);return 'blob:'+videos.length;},revokeObjectURL(url){revoked.push(url);}}});
  run(`gl=program={}; canvas={captureStream(){}};
    sourceCtx={drawImage(video){ uploaded.push(video); }};
    resetFeedback=scheduleAccident=setSourceDimensions=updateAccident=()=>{};
    uploadSource=()=>{};
    renderFrame=()=>rendered.push({depth:state.depth, loading:stageClasses.has('is-video-loading')});
    setStatus=m=>statuses.push(m); canRecord=()=>true;`);
  return {run, file, videos, nodes, revoked, statuses, uploaded, rendered, stageClasses};
}

test('R0/N0 recreates the decoder once and revokes the stale URL', async () => {
  const {run,file,videos,revoked} = importHarness(['empty','ok']);
  await run('openFile')(file);
  assert.equal(videos.length,2);
  assert.deepEqual(revoked,['blob:1']);
  assert.equal(run('state.element'),videos[1]);
  assert.equal(run('state.videoReady'),true);
});

test('second idle stall exposes normal PLAY and preserves the exact original', async () => {
  const {run,file,videos,nodes} = importHarness(['empty','empty']);
  await run('openFile')(file);
  assert.equal(videos.length,2);
  assert.equal(run('recoveryFile'),file);
  assert.equal(nodes.videoRecovery.hidden,false);
  assert.equal(nodes.importButton.disabled,false);
  assert.equal(nodes.playButton.disabled,false);
  assert.equal(run('state.videoReady'),false);
});

test('PLAY after R0/N0 retains the working fresh decoder path within the tap', async () => {
  const {run,file,videos,nodes,revoked} = importHarness(['empty','empty','ok']);
  await run('openFile')(file);
  assert.equal(nodes.playButton.disabled,false);
  const attempt=run('togglePlay()');
  assert.equal(videos.length,3);
  assert.equal(videos[2].paused,false);
  await attempt;
  assert.equal(run('state.element'),videos[2]);
  assert.equal(run('state.videoReady'),true);
  assert.deepEqual(revoked,['blob:1','blob:2']);
});

test('active loading is never restarted at the empty-state deadline', async () => {
  const {run,file,videos} = importHarness(['busy']);
  await run('openFile')(file);
  assert.equal(videos.length,1);
  assert.equal(run('recoveryFile'),file);
});

test('blocked playback continues with normal PLAY on the same decoder and original URL', async () => {
  const shared = [];
  const {run,file,videos,nodes,revoked,uploaded,rendered,stageClasses} = importHarness([['blocked','ok']],{
    canShare:()=>true,share:async data=>{shared.push(data.files[0]);throw {name:'AbortError'};}
  });
  await run('openFile')(file);
  assert.equal(videos.length,1);
  assert.equal(nodes.videoRecovery.hidden,false);
  assert.equal(nodes.playButton.disabled,false);
  assert.equal(nodes.saveButton.disabled,true);
  assert.equal(nodes.recordButton.disabled,true);
  assert.equal(run('state.imageReady'),false);
  await run('saveOriginal()');
  assert.equal(shared[0],file);
  assert.equal(run('recoveryFile'),file);
  const attempt=run('togglePlay()');
  assert.equal(videos[0].paused,false);
  await attempt;
  assert.equal(videos.length,1);
  assert.deepEqual(revoked,[]);
  assert.equal(run('state.objectUrl'),'blob:1');
  assert.equal(run('state.element'),videos[0]);
  assert.equal(run('state.videoReady'),true);
  assert.equal(nodes.videoRecovery.hidden,true);
  assert.equal(nodes.saveButton.disabled,false);
  assert.equal(nodes.recordButton.disabled,false);
  assert.deepEqual(uploaded,[videos[0]]);
  assert.equal(rendered[0].loading,true);
  assert.equal(stageClasses.has('is-video-loading'),false);
  assert.equal(videos[0].controls,false);
});

test('automatic import activates GPU controls before revealing processed preview', async () => {
  const {run,file,videos,nodes,uploaded,rendered,stageClasses} = importHarness(['ok']);
  await run('openFile')(file);
  assert.deepEqual(uploaded,[videos[0]]);
  assert.equal(rendered[0].loading,true);
  assert.equal(stageClasses.has('is-video-loading'),false);
  assert.equal(nodes.recordButton.disabled,false);
  assert.equal(nodes.saveButton.disabled,false);
  assert.equal(run('state.sourceFile'),file);
  assert.equal(nodes.videoRecovery.hidden,true);
});

test('late native decoding advances to processing without a manual tap', async () => {
  const {run,file,videos,nodes,uploaded} = importHarness(['busy']);
  await run('openFile')(file);
  Object.assign(videos[0],{readyState:2,videoWidth:1080,videoHeight:1920});
  run('draw()');
  assert.equal(run('state.videoReady'),true);
  assert.equal(nodes.videoRecovery.hidden,true);
  assert.deepEqual(uploaded,[videos[0]]);
});

test('temporary frame read failure does not block editing of the last GPU frame', async () => {
  const {run,file,videos,rendered,nodes} = importHarness(['ok']);
  await run('openFile')(file);
  videos[0].currentTime=1;
  run("state.depth=.87; sourceCtx.drawImage=()=>{throw Error('temporary video frame failure')}; draw()");
  assert.equal(rendered.at(-1).depth,.87);
  assert.equal(run('state.frameDirty'),true);
  assert.equal(nodes.recordButton.disabled,false);
  run('sourceCtx.drawImage=()=>{}; draw()');
  assert.equal(run('state.frameDirty'),false);
  assert.equal(run('state.frameTime'),1);
  assert.equal(run('state.videoFrameError'),false);
});

test('failed first GPU upload cannot expose raw playback as a ready source', async () => {
  const {run,file,nodes,stageClasses} = importHarness(['ok']);
  run("sourceCtx.drawImage=()=>{throw Error('frame extraction failed')}");
  await run('openFile')(file);
  assert.equal(run('state.imageReady'),false);
  assert.equal(run('state.videoReady'),false);
  assert.equal(nodes.saveButton.disabled,true);
  assert.equal(nodes.recordButton.disabled,true);
  assert.equal(stageClasses.has('is-video-loading'),false);
  assert.equal(run('recoveryFile'),file);
});

test('separate TRY PLAY action has been removed', () => {
  assert.doesNotMatch(html, /TRY PLAY|id="retryVideo"/);
});

test('unsupported share falls back to the unmodified video download', async () => {
  const {run,file} = importHarness(['blocked']);
  await run('openFile')(file);
  run('downloadBlob=(blob,name)=>{globalThis.saved={blob,name}}');
  await run('saveOriginal()');
  assert.equal(run('saved.blob'),file);
  assert.equal(run('saved.name'),file.name);
});
