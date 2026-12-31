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

test('catalog contains only Island Offset and Round Icons, with matching package and icon', () => {
  assert.deepEqual(catalog.packages.map(p => p.id).sort(), ['com.m3trika.islandoffset', 'com.m3trika.roundicons']);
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
  const state = { diagnostics: !!options.diagnostics, offset: options.offset ?? pkg.prefs[0].default, scans: 0, logs: [] };
  runInNewContext(pkg.script, {
    device: { model: 'iPhone13,1', ...options.device },
    cls: name => options.missing || (name !== target && !options.companions) ? null : name,
    pref: key => { if (key === 'diagnostics') return state.diagnostics; assert.equal(key, 'offsetY'); return state.offset; },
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

test('diagnostic logs are opt-in, bounded and omit view content', () => {
  const parent = new Island('SBFTouchPassThroughView');
  const main = new Island(target, parent);
  main.text = 'SECRET MESSAGE';
  const s = load([main]);
  assert.equal(s.logs.length, 0);
  s.diagnostics = true;
  s.adjust(40);
  for (let i=0; i<100; i++) { s.tick(); s.layout(main); }
  assert.ok(s.logs.some(l => l.includes('parents') && l.includes('SBFTouchPassThroughView')));
  assert.ok(s.logs.some(l => l.includes('setFrame:')));
  assert.ok(s.logs.every(l => l.startsWith('[IO]') && !l.includes('SECRET')));
  assert.ok(s.logs.length < 10);
  const count = s.logs.length;
  s.diagnostics = false; s.adjust(25);
  s.tick();
  assert.equal(s.logs.length, count);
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
  const s = load(parts, {offset:68,companions:true,diagnostics:true});
  assert.equal(host.point[1],458);
  assert.equal(inner.point[1],390);
  assert.deepEqual(parts.map(p => p.point[1]), [30,30,0,30,30]);
  for (const width of [95,114,96,95]) {
    main.size = [0,0,width,width===114?44:37];
    s.layout(main); s.tick();
  }
  assert.equal(host.writes,1);
  assert.equal(win.writes + main.writes + middle.writes,0);
  assert.ok(s.logs.some(x => x.includes('parts=5') && x.includes('hosts=1')));
  win.orientation = 3; s.tick();
  assert.equal(host.point[1],390);
  win.orientation = 1; s.tick();
  assert.equal(host.point[1],458);
  s.toggle(false);
  assert.equal(host.point[1],390);
});
