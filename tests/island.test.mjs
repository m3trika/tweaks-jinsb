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
  orientation = 1;
  matrix = [0.8, 0, 0, 0.8, 7, 3];
  writes = 0;
  values = new Map();
  hash() { return this.id; }
  window() { return this.detached ? null : this; }
  windowScene() { return this; }
  respondsToSelector_(name) { return name === 'interfaceOrientation'; }
  interfaceOrientation() { return this.orientation; }
  bounds() { return this.rect || [0, 0, 375, 812]; }
  superview() { return this.parent || null; }
  isKindOfClass_(cls) { return cls === target; }
  transform() { return [...this.matrix]; }
  setTransform_(value) { this.matrix = [...value]; this.writes++; }
  layer() { return this; }
  valueForKey_(key) { return this.values.get(key); }
  setValue_forKey_(value, key) { if (value) this.values.set(key, value); else this.values.delete(key); }
}

function load(views, options = {}) {
  const state = { offset: options.offset ?? pkg.prefs[0].default, scans: 0, logs: [] };
  runInNewContext(pkg.script, {
    device: { model: 'iPhone13,1', ...options.device },
    cls: name => options.missing ? null : name,
    pref: key => { assert.equal(key, 'offsetY'); return state.offset; },
    views: name => { assert.equal(name, target); state.scans++; return views; },
    hook: (name, method, handler) => {
      assert.equal(name, target);
      assert.equal(method, 'didMoveToWindow');
      state.move = v => handler(v, () => { state.orig = true; });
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
  assert.deepEqual(view.matrix, [0.8, 0, 0, 0.8, 7, 43]);
  for (let i = 0; i < 10; i++) s.tick();
  assert.equal(view.writes, 1);
  s.adjust(51);
  assert.equal(view.matrix[5], 54);
  assert.equal(s.scans, 1);
  s.adjust(500);
  assert.equal(view.matrix[5], 99);
  s.adjust(0);
  assert.deepEqual(view.matrix, original);
  s.adjust(35);
  assert.equal(view.matrix[5], 38);
  s.toggle(false);
  assert.deepEqual(view.matrix, original);
  assert.equal(view.values.size, 0);
});

test('rotation, attachment, new system baseline and switch cleanup', () => {
  const v = new Island(), s = load([]);
  assert.ok(s.logs[0].includes('Waiting'));
  s.move(v); assert.ok(s.orig);
  assert.equal(v.matrix[5], 43);
  v.orientation = 3; s.tick();
  assert.equal(v.matrix[5], 3);
  v.orientation = 0; v.rect = [0, 0, 812, 375]; s.tick();
  assert.equal(v.matrix[5], 3);
  v.orientation = 1; s.tick();
  assert.equal(v.matrix[5], 43);
  v.matrix = [1, 0, 0, 1, 12, 9];
  s.tick();
  assert.equal(v.matrix[5], 49);
  v.detached = true; s.move(v);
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
  assert.equal(parent.matrix[5], 58);
  load([parent], { offset: 0 });
  assert.equal(parent.matrix[5], 3);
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
  assert.equal(v.matrix[5], 43);
  s.toggle(false); s.discover();
  assert.equal(v.matrix[5], 3);
  s.toggle(true);
  assert.equal(v.matrix[5], 43);
});
