import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { runInNewContext } from 'node:vm';

const read = path => readFileSync(new URL('../' + path, import.meta.url));
const catalog = JSON.parse(read('repo.json'));
const entry = catalog.packages.find(p => p.id === 'com.m3trika.islandoffset');
const pkg = JSON.parse(read(entry.file));
const target = 'SBSystemApertureContainerView';

test('catalog lists all three tweaks and matches the Island Offset package and icon', () => {
  assert.deepEqual(catalog.packages.map(p => p.id).sort(), ['com.34306.snow', 'com.m3trika.islandoffset', 'com.m3trika.roundicons']);
  assert.equal(createHash('sha256').update(read(entry.file)).digest('hex'), entry.sha256);
  const source = 'source/tweaks/IslandOffset/';
  assert.deepEqual(pkg, { ...JSON.parse(read(source + 'package.json')), script: read(source + 'tweak.js').toString() });
  for (const key of ['id', 'version', 'only']) assert.equal(pkg[key], entry[key]);
  assert.deepEqual(read(entry.icon), read(source + 'icon.png'));
});

let id = 0;
class Island {
  id = ++id;
  constructor(type = target, parent = null) {
    this.type = type;
    this.parent = parent;
    this.children = [];
    parent?.children.push(this);
  }
  class() { return this.type; }
  isEqual_(v) { return this === v; }
  subviews() { return this.children; }
  clipsToBounds() { return Boolean(this.clipping); }
  orientation = 1;
  matrix = [0.8, 0, 0, 0.8, 7, 3];
  point = [187, 30];
  writes = 0;
  center() { return [...this.point]; }
  setCenter_(value) { this.point = [...value]; this.writes++; this.onSet?.(); }
  values = new Map();
  hash() { return this.id; }
  window() { return this.detached ? null : { windowScene: () => this, bounds: () => this.rect || [0, 0, 375, 812] }; }
  respondsToSelector_(name) { return name === 'interfaceOrientation'; }
  interfaceOrientation() { return this.orientation; }
  bounds() { return this.size || [0, 0, 374, 60]; }
  superview() { return this.parent || null; }
  isKindOfClass_(cls) { return cls === this.type; }
  transform() { return [...this.matrix]; }
  setTransform_(value) { this.matrix = [...value]; this.writes++; }
  layer() { return this; }
  valueForKey_(key) { return this.values.get(key); }
  setValue_forKey_(value, key) { if (value) this.values.set(key, value); else this.values.delete(key); }
}

function load(views, options = {}) {
  const state = { offset: options.offset ?? pkg.prefs[0].default, scans: 0, logs: [], timers: [] };
  runInNewContext(pkg.script, {
    device: { model: 'iPhone13,1', ...options.device },
    cls: name => options.missing || (name !== target && !options.companions) ? null : name,
    pref: key => { assert.equal(key, 'offsetY'); return state.offset; },
    views: name => { state.scans++; return views.filter(v => v.type === name); },
    hook: (name, method, handler) => {
      if (name !== target) {
        (state.aux ??= {})[name + method] = view => handler(view, () => {});
        return !options.noHook;
      }
      if (method === 'didMoveToWindow') state.move = v => handler(v, () => { state.orig = true; });
      else if (method === 'layoutSubviews') state.layout = (v, orig = () => {}) => handler(v, orig);
      else if (method === 'setCenter:') state.center = (v, point) => handler(v, p => {
        v.point = [...p];
      }, point);
      else if (method === 'setFrame:') state.frame = (v, frame) => handler(v, f => {
        assert.equal(f, frame);
        if (options.nested) state.center(v, [v.point[0], f[1] + f[3]/2]);
        v.size = [0, 0, f[2], f[3]];
        v.point = [f[0] + f[2]/2, f[1] + f[3]/2];
      }, frame);
      else assert.fail(method);
      return !options.noHook;
    },
    after: (delay, callback) => state.timers.push({ delay, callback }),
    every: (delay, callback) => { state[delay === 1 ? 'tick' : 'discover'] = callback; },
    onPrefs: callback => { state.adjust = value => { state.offset = value; callback(); }; },
    onSwitch: fn => { state.toggle = fn; },
    log: message => state.logs.push(message)
  }, { timeout: 1000 });
  return state;
}

test('default +40, slider and repeated refreshes preserve the original transform', () => {
  const view = new Island(), original = view.transform();
  const s = load([view]);
  assert.deepEqual(view.matrix, original);
  assert.deepEqual(view.point, [187, 70]);
  for (let i = 0; i < 10; i++) s.tick();
  assert.equal(view.writes, 1);
  s.adjust(51);
  assert.equal(view.point[1], 81);
  assert.equal(s.scans, 1);
  s.adjust(500);
  assert.equal(view.point[1], 126);
  s.adjust(0);
  assert.deepEqual(view.point, [187, 30]);
  assert.deepEqual(view.matrix, original);
  s.adjust(35);
  assert.equal(view.point[1], 65);
  s.toggle(false);
  assert.deepEqual(view.point, [187, 30]);
  assert.deepEqual(view.matrix, original);
  assert.equal(view.values.size, 0);
});

test('rotation, attachment, new system baseline and switch cleanup', () => {
  const v = new Island(), s = load([]);
  assert.ok(s.logs[0].includes('Waiting'));
  s.move(v); assert.ok(s.orig);
  assert.equal(v.point[1], 70);
  v.orientation = 3; s.tick();
  assert.equal(v.point[1], 30);
  v.orientation = 0; v.rect = [0, 0, 812, 375]; s.tick();
  assert.equal(v.point[1], 30);
  v.orientation = 1; s.tick();
  assert.equal(v.point[1], 70);
  v.matrix = [1, 0, 0, 1, 12, 9];
  s.tick();
  assert.equal(v.matrix[5], 9);
  assert.equal(v.point[1], 70);
  v.detached = true; s.move(v);
  assert.equal(v.point[1], 30);
  assert.deepEqual(v.matrix, [1, 0, 0, 1, 12, 9]);
  v.detached = false; s.move(v);
  v.matrix[5] = 17;
  s.toggle(false);
  assert.equal(v.matrix[5], 17);
});

test('does not shift nested islands twice or stack offsets after a script restart', () => {
  const parent = new Island(), child = new Island();
  child.parent = parent;
  load([parent, child]);
  assert.equal(child.writes, 0);
  load([parent], { offset: 55 });
  assert.equal(parent.point[1], 85);
  load([parent], { offset: 0 });
  assert.equal(parent.point[1], 30);
});

test('no effect on unsupported hardware or if the Island class is absent', () => {
  for (const opts of [{ missing: true }, { device: { model: 'iPad16,1' } }, { device: { duo: true } }]) {
    const v = new Island(), s = load([v], opts);
    assert.equal(s.scans, 0);
    assert.equal(v.writes, 0);
    assert.equal(s.tick, undefined);
    assert.equal(s.move, undefined);
    assert.equal(s.logs.length, 1);
  }
});

test('fallback discovery picks up a later view and does nothing while disabled', () => {
  const views = [], s = load(views, { noHook: true });
  const v = new Island();
  views.push(v);
  s.discover();
  assert.equal(v.point[1], 70);
  s.toggle(false); s.discover();
  assert.equal(v.point[1], 30);
  s.toggle(true);
  assert.equal(v.point[1], 70);
});

test('system resets and relative translations do not erase or stack the offset', () => {
  const v = new Island(), s = load([v]);
  for (let i = 1; i <= 80; i++) {
    v.matrix[5] += 1;
    s.layout(v);
    s.tick();
    assert.equal(v.matrix[5], 3 + i);
    assert.deepEqual(v.point, [187, 70]);
  }
  v.matrix = [1, 0, 0, 1, 0, 0];
  assert.equal(v.point[1], 70);
  assert.equal(v.writes, 1);
  s.toggle(false);
  assert.deepEqual(v.point, [187, 30]);
  assert.equal(v.matrix[5], 0);
});

test('layout and frame resets are corrected before the timer, including nested layout', () => {
  const v = new Island(), s = load([v]);
  v.onSet = () => { s.center(v, v.point); s.layout(v); };
  s.center(v, [183, 30]);
  assert.deepEqual(v.point, [183, 70]);
  s.layout(v, () => { v.point = [180, 30]; });
  assert.deepEqual(v.point, [180, 70]);
  s.frame(v, [0, 0, 380, 64]);
  assert.deepEqual(v.point, [190, 72]);
  v.point[1] += 1;
  s.layout(v);
  assert.deepEqual(v.point, [190, 73]);
  s.adjust(20);
  assert.deepEqual(v.point, [190, 53]);
  s.toggle(false);
  assert.deepEqual(v.point, [190, 33]);
  s.frame(v, [0, 0, 380, 64]);
  assert.deepEqual(v.point, [190, 32]);
  assert.deepEqual(s.logs, []);
});

test('upgrade removes only a matching legacy transform', () => {
  for (const y of [43, 7]) {
    const v = new Island();
    v.matrix[5] = y;
    v.values.set('m3trikaIslandOffsetV1', [3, 43]);
    const s = load([v]);
    assert.deepEqual(v.matrix, [0.8, 0, 0, 0.8, 7, y === 43 ? 3 : y]);
    assert.equal(v.point[1], 70);
    s.toggle(false);
    assert.equal(v.values.size, 0);
  }
});

test('expansion and collapse maintain the same top offset across height changes', () => {
  const v = new Island(), s = load([v]);
  for (const height of [140, 180, 60, 140, 60]) {
    s.frame(v, [0, 0, 374, height]);
    assert.equal(v.point[1] - height / 2, 40);
    s.layout(v);
    s.tick();
    assert.equal(v.point[1] - height / 2, 40);
  }
  s.toggle(false);
  assert.equal(v.point[1], 30);
});

const backing = '_SBSystemApertureGainMapView';
const curtain = '_SBSystemApertureMagiciansCurtainView';

test('one shared shift keeps background, clip and controls aligned through repeated expansion', () => {
  const parent = new Island('SBFTouchPassThroughView');
  const content = new Island(target, parent), bg = new Island(backing, parent);
  const clip = new Island(curtain, parent);
  const material = new Island('MTMaterialView', parent);
  const s = load([content, bg, clip], { companions: true });
  assert.equal(parent.point[1], 70);
  for (const height of [60, 140, 180, 90, 60, 160, 60]) {
    s.frame(content, [0, 0, 374, height]);
    s.layout(content);
    s.aux[backing + 'layoutSubviews'](bg);
    s.tick();
    assert.equal(content.point[1], height/2);
    assert.equal(parent.point[1], 70);
    assert.equal(bg.writes + content.writes + clip.writes + material.writes, 0);
  }
  s.adjust(28);
  assert.equal(parent.point[1], 58);
  s.toggle(false);
  assert.equal(parent.point[1], 30);
  assert.deepEqual(s.logs, []);
});

test('separate decoration follows the Island, never shifts status bar or unrelated siblings', () => {
  const host = new Island('SBFTouchPassThroughView');
  const bg = new Island(backing, host), bar = new Island('UIStatusBar', host);
  const main = new Island(target, host);
  const s = load([bg, main], { companions: true });
  assert.equal(host.writes + bar.writes, 0);
  assert.equal(main.point[1], 70);
  assert.equal(bg.point[1], 70);
  main.detached = true; s.move(main);
  assert.equal(main.point[1], 30);
  assert.equal(bg.point[1], 30);
  assert.equal(host.writes + bar.writes, 0);
  assert.deepEqual(s.logs, []);
});

test('migrates the old inner offset and transfers it to a clipping parent on reparenting', () => {
  const main = new Island(), wrap = new Island('UIView');
  wrap.clipping = true;
  main.point[1] = 70;
  main.values.set('m3trikaIslandCenterV2', [0, 40]);
  main.parent = wrap; wrap.children = [main];
  const s = load([main]);
  assert.equal(main.point[1], 30);
  assert.equal(wrap.point[1], 70);
  assert.ok(wrap.clipsToBounds());
  main.parent = null;
  s.move(main);
  assert.equal(wrap.point[1], 30);
  assert.equal(main.point[1], 70);
  s.toggle(false);
  assert.equal(main.point[1], 30);
  assert.deepEqual(s.logs, []);
});

function pill(parent, interactive = false) {
  const bg = new Island('UIView', parent);
  bg.point = [187.5, 28];
  bg.size = [0, 0, 100, 36];
  bg.cornerRadius = () => 18;
  bg.respondsToSelector_ = key => key === 'convertRect:toView:';
  bg.isUserInteractionEnabled = () => interactive;
  bg.isAccessibilityElement = () => false;
  bg.convertRect_toView_ = () => [bg.point[0] - 50, bg.point[1] - 18 + parent.point[1] - 30, 100, 36];
  return bg;
}

test('stationary decorative pill follows the controls while other siblings stay untouched', () => {
  const parent = new Island('SBFTouchPassThroughView');
  const main = new Island(target, parent), bg = pill(parent), button = pill(parent, true);
  const indicator = new Island('UIStatusBar', parent), other = pill(parent);
  other.point[0] = 50;
  const s = load([main]);
  assert.equal(bg.point[1], 68);
  assert.equal(main.point[1], 70);
  for (let i=0; i<10; i++) s.tick();
  assert.equal(bg.writes, 1);
  assert.equal(parent.writes + button.writes + indicator.writes + other.writes, 0);
  s.adjust(66);
  assert.equal(bg.point[1], 94);
  s.toggle(false);
  assert.equal(bg.point[1], 28);
  assert.equal(main.point[1], 30);
  assert.deepEqual(s.logs, []);
});

test('a shared decorative parent remains stable across repeat scans and restarts', () => {
  const parent = new Island('SBFTouchPassThroughView');
  const main = new Island(target, parent), bg = pill(parent);
  const s = load([main]);
  for (let i=0; i<8; i++) s.tick();
  assert.equal(parent.writes, 1);
  assert.equal(main.writes + bg.writes, 0);
  assert.equal(bg.convertRect_toView_()[1], 50);
  load([main], {offset: 0});
  assert.equal(parent.point[1], 30);
  assert.equal(bg.convertRect_toView_()[1], 10);
});

test('nested center and frame callbacks only apply a correction after the final bounds', () => {
  const main = new Island(), s = load([main], {nested: true});
  for (const height of [72, 140, 180, 90, 60]) {
    const count = main.writes;
    s.frame(main, [0, 0, 374, height]);
    assert.equal(main.point[1], height/2 + 40);
    assert.equal(main.writes, count + 1);
  }
  assert.deepEqual(s.logs, []);
});

test('only the position setting remains and repeated layouts stay quiet', () => {
  assert.deepEqual(pkg.prefs.filter(p => p.key).map(p => p.key), ['offsetY']);
  const main = new Island(target, new Island('SBFTouchPassThroughView'));
  const s = load([main]);
  s.adjust(40);
  for (let i = 0; i < 100; i++) { s.tick(); s.layout(main); }
  assert.deepEqual(s.logs, []);
});

test('logged 68 pt layout moves one outer Island host and clears stale inner shifts', () => {
  const win = new Island('SBSystemApertureWindow');
  win.windowScene = () => win;
  win.size = [0,0,360,780];
  win.respondsToSelector_ = key => ['class','interfaceOrientation'].includes(key);
  const wrapper = parent => {
    const v = new Island('SBFTouchPassThroughView', parent);
    v.size = [0,0,360,780]; v.point = [180,390];
    return v;
  };
  const host = wrapper(win), middle = wrapper(host), inner = wrapper(middle);
  const main = new Island(target, inner);
  const branches = [new Island('UIView', middle), new Island('UIView', host)];
  const parts = [main, ...branches.flatMap(parent => [new Island(backing, parent), new Island(curtain, parent)])];
  for (const part of parts) {
    part.window = () => win;
    part.size = [0,0,95,37]; part.point = [180,30];
  }
  parts[2].size = [0,0,0,0]; parts[2].point = [0,0];
  inner.point[1] += 68;
  inner.values.set('m3trikaIslandCenterV2',[0,68]);
  for (const part of parts.slice(1)) {
    const top = part.point[1] - part.size[3]/2;
    part.values.set('m3trikaIslandCenterV2',[top,top+68]);
    part.point[1] += 68;
  }
  const s = load(parts, {offset:68,companions:true});
  assert.equal(host.point[1],458);
  assert.equal(inner.point[1],390);
  assert.deepEqual(parts.map(p => p.point[1]), [30,30,0,30,30]);
  for (const width of [95,114,96,95]) {
    main.size = [0,0,width,width===114?44:37];
    s.layout(main); s.tick();
  }
  assert.equal(host.writes,1);
  const innerWrites = inner.writes;
  for (const timer of s.timers.splice(0)) timer.callback();
  assert.equal(host.point[1], 458);
  assert.equal(host.writes, 3);
  assert.equal(inner.writes, innerWrites);
  assert.deepEqual(parts.map(p => p.point[1]), [30,30,0,30,30]);
  assert.equal(win.writes + main.writes + middle.writes,0);
  assert.deepEqual(s.logs, []);
  win.orientation = 3; s.tick();
  assert.equal(host.point[1],390);
  win.orientation = 1; s.tick();
  assert.equal(host.point[1],458);
  s.toggle(false);
  assert.equal(host.point[1],390);
});

test('startup picks up late backgrounds and reapplies a saved 68 pt offset once', () => {
  const main = new Island(), views = [main];
  const s = load(views, { offset: 68, companions: true });
  assert.equal(main.point[1], 98);
  const bg = new Island(backing);
  views.push(bg); // Appeared after the initial scan without an attachment callback.
  s.tick();
  assert.equal(bg.point[1], 30);
  const [early, settled] = s.timers;
  assert.equal(s.timers.length, 2);
  assert.ok(early.delay > 0 && early.delay < settled.delay && settled.delay <= 3);
  early.callback();
  assert.equal(bg.point[1], 98);
  assert.equal(main.writes, 1);

  // The host still reports the right center, but the background has gone
  // stale and needs a real position change to follow the host again.
  let visibleY = 30;
  main.onSet = () => { visibleY = main.point[1]; };
  const mask = new Island(curtain);
  views.push(mask);
  settled.callback();
  assert.equal(visibleY, 98);
  assert.equal(main.writes, 3);
  for (const part of views) assert.equal(part.point[1], 98);
  const scans = s.scans;
  for (let n = 0; n < 10; n++) s.tick();
  assert.equal(s.scans, scans);
  assert.equal(main.writes, 3);
  assert.equal(s.timers.length, 2);
  s.toggle(false);
  for (const part of views) assert.equal(part.point[1], 30);
});

test('startup uses the latest preference and never reapplies a cancelled session', () => {
  const main = new Island(), s = load([main]);
  const old = s.timers.splice(0);
  s.toggle(false);
  s.toggle(true);
  const count = s.scans, writes = main.writes;
  for (const timer of old) timer.callback();
  assert.equal(s.scans, count);
  assert.equal(main.writes, writes);
  assert.equal(s.timers.length, 2);
  s.offset = 68; // Settings became available after the script started.
  s.timers.shift().callback();
  assert.equal(main.point[1], 98);
  s.adjust(56);
  s.timers.shift().callback();
  assert.equal(main.point[1], 86);
  assert.equal(s.offset, 56);
  s.toggle(false);
  assert.equal(main.point[1], 30);
});

test('startup callbacks respect zero, disable and rotation', () => {
  for (const mode of ['zero', 'disabled', 'landscape']) {
    const main = new Island(), s = load([main]);
    if (mode === 'zero') s.adjust(0);
    if (mode === 'disabled') s.toggle(false);
    if (mode === 'landscape') main.orientation = 3;
    const scans = s.scans;
    for (const timer of s.timers.splice(0)) timer.callback();
    assert.equal(main.point[1], 30);
    assert.equal(main.values.size, 0);
    if (mode !== 'landscape') assert.equal(s.scans, scans);
    else {
      main.orientation = 1;
      s.tick();
      assert.equal(main.point[1], 70);
    }
  }
});
