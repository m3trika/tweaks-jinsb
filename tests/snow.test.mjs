import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { runInNewContext } from 'node:vm';

const read = path => readFileSync(new URL('../' + path, import.meta.url));
const catalog = JSON.parse(read('repo.json'));
const entry = catalog.packages.find(p => p.id === 'com.34306.snow');
const pkg = JSON.parse(read(entry.file));

test('Snow download matches its catalog entry, script, preferences and icon', () => {
  const source = 'source/tweaks/Snow/';
  assert.equal(createHash('sha256').update(read(entry.file)).digest('hex'), entry.sha256);
  assert.deepEqual(pkg, { ...JSON.parse(read(source + 'package.json')), script: read(source + 'tweak.js').toString() });
  for (const key of ['id', 'name', 'version', 'section', 'description']) assert.equal(pkg[key], entry[key]);
  assert.deepEqual(read(entry.icon), read(source + 'icon.png'));
});

function load(api) {
  const settings = Object.fromEntries(pkg.prefs.map(p => [p.key, p.default]));
  const state = { settings };
  runInNewContext(pkg.script, {
    pref: key => settings[key],
    onSwitch: fn => { state.toggle = fn; },
    onPrefs: fn => { state.refresh = fn; },
    every: (_, fn) => { state.tick = fn; },
    after: (_, fn) => fn(),
    whenGone() {},
    ...api
  }, { filename: 'Snow/tweak.js', timeout: 1000 });
  return state;
}

class View {
  children = [];
  parent = null;
  animations = new Map();
  rect = [0, 0, 375, 812];
  setUserInteractionEnabled_(on) { this.interactive = on; }
  setAccessibilityElementsHidden_() {}
  setClipsToBounds_() {}
  setAutoresizingMask_() {}
  setImage_() {}
  setTintColor_() {}
  setBackgroundColor_() {}
  setCornerRadius_() {}
  setAlpha_(alpha) { this.alpha = alpha; }
  setFrame_(rect) { this.rect = rect; }
  bounds() { return this.rect; }
  window() { return !this.detached; }
  superview() { return this.parent; }
  isEqual_(other) { return this === other; }
  insertSubview_atIndex_(v, i) { v.parent = this; this.children.splice(i, 0, v); }
  addSubview_(v) { this.insertSubview_atIndex_(v, this.children.length); }
  removeFromSuperview() {
    if (this.parent) this.parent.children = this.parent.children.filter(v => v !== this);
    this.parent = null;
  }
  layer() { return this; }
  animationForKey_(key) { return this.animations.get(key); }
  addAnimation_forKey_(a, key) { this.animations.set(key, a); }
  removeAnimationForKey_(key) { this.animations.delete(key); }
}

test('Snow recovers after animation loss, resizing, display replacement and switching', () => {
  const classes = {
    UIView: { new: () => new View() },
    UIImageView: { new: () => new View() },
    UIColor: { whiteColor: () => 'white' },
    UIImage: { systemImageNamed_: s => s },
    NSValue: { valueWithCGPoint_: p => p },
    CAKeyframeAnimation: { animationWithKeyPath_: () => ({
      setValues_(points) { this.points = points; },
      setCalculationMode_() {},
      setDuration_(seconds) { assert.ok(seconds > 0 && Number.isFinite(seconds)); },
      setTimeOffset_() {},
      setRepeatCount_() {}
    }) }
  };
  let root = new View();
  const s = load({ cls: name => classes[name], views: () => [root] });
  const field = root.children[0];
  s.tick();
  assert.equal(root.children.length, 1);
  assert.equal(field.alpha, 0.75);
  assert.equal(field.interactive, false);
  assert.equal(field.children.length, 32);
  field.children.forEach(f => f.animations.clear());
  s.tick();
  assert.ok(field.children.every(f => f.animationForKey_('snow.fall')));
  Object.assign(s.settings, { density: 12, speed: 150, opacity: 60 });
  s.refresh();
  assert.equal(field.children.length, 12);
  assert.equal(field.alpha, 0.6);
  root.rect = [0, 0, 812, 375];
  s.tick();
  assert.ok(field.children.every(f => f.animationForKey_('snow.fall').points.at(-1)[1] > 375));
  const previous = root;
  previous.detached = true;
  root = new View();
  s.tick();
  assert.equal(previous.children.length, 0);
  assert.equal(root.children.length, 1);
  s.toggle(false);
  assert.equal(root.children.length, 0);
  assert.equal(field.children.length, 0);
  s.toggle(true);
  s.tick();
  assert.equal(root.children.length, 1);
  assert.equal(root.children[0].children.length, 12);
});
