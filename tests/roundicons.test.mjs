import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { runInNewContext } from 'node:vm';

const read = path => readFileSync(new URL('../' + path, import.meta.url));
const catalog = JSON.parse(read('repo.json'));
const entry = catalog.packages[0];
const pkg = JSON.parse(read(entry.file));

test('installable package and icons match their source files', () => {
  assert.equal(createHash('sha256').update(read(entry.file)).digest('hex'), entry.sha256);
  const source = 'source/tweaks/RoundIcons/';
  assert.deepEqual(pkg, { ...JSON.parse(read(source + 'package.json')), script: read(source + 'tweak.js').toString() });
  assert.equal(pkg.id, entry.id);
  assert.equal(pkg.version, entry.version);
  assert.deepEqual(read(catalog.icon), read('source/icon.png'));
  assert.deepEqual(read(entry.icon), read(source + 'icon.png'));
});

let id = 0;
class View {
  constructor(type = 'UIView') { this.type = type; this.id = ++id; }
  hash() { return this.id; }
  isEqual_(other) { return this === other; }
  isKindOfClass_(cls) { return this.type === cls; }
  respondsToSelector_(name) { return typeof this[name] === 'function'; }
  call(name) { return this[name](); }
  layer() { return this; }
  mask() { return this.foreignLayer; }
  setMaskView_(mask) { this.current = mask; }
  maskView() { return this.current; }
  bounds() { return [0, 0, 60, 60]; }
  setFrame_(frame) { this.frame = frame; }
  setCornerRadius_(radius) { this.radius = radius; }
  setClipsToBounds_() {}
  setBackgroundColor_() {}
  setUserInteractionEnabled_() {}
}

class Icon extends View {
  constructor(place = 'Root', kind = 'SBApplicationIcon') {
    super('SBIconView');
    this.place = place;
    this.item = new View(kind);
    this.image = new View('SBIconImageView');
  }
  location() { return 'SBIconLocation' + this.place; }
  window() { return !this.detached; }
  icon() { return this.item; }
  iconImageCornerRadius() { return 12; }
  iconImageView() { return this.image; }
  subviews() { return [this.image]; }
}

function load(icons) {
  const timers = [], hooks = {}, prefs = Object.fromEntries(pkg.prefs.map(p => [p.key, p.default]));
  const state = { hooks, prefs, flush() { while (timers.length) timers.shift()(); } };
  runInNewContext(pkg.script, {
    cls: name => ({ UIView: { new: () => new View() }, UIColor: { blackColor: () => 'black' } }[name] || name),
    views: name => name === 'SBIconView' ? icons.slice(0, 64) : [{ subviews: () => icons }],
    pref: key => prefs[key],
    onPrefs: fn => { state.change = fn; },
    onSwitch: fn => { state.toggle = fn; },
    after: (delay, callback) => timers.push(callback),
    hook: (cls, method, handler) => { hooks[method] = handler; },
    whenGone: (target, method, value) => {
      assert.equal(method, 'setMaskView:');
      assert.equal(value, 0);
    },
    log: error => assert.fail(error)
  }, { timeout: 1000 });
  state.flush();
  return state;
}

test('rounds artwork past the first 64 results and leaves other content alone', () => {
  const apps = Array.from({ length: 75 }, () => new Icon('RootWithWidgets'));
  const skipped = [new Icon('Root', 'SBWidgetIcon'), new Icon('Root', 'SBFolderIcon'), new Icon('AppLibrary'), new Icon('Folder')];
  const s = load([...apps, ...skipped]);
  for (const app of apps) {
    assert.equal(app.maskView(), undefined);
    assert.equal(app.image.maskView().radius, 30);
  }
  for (const other of skipped) assert.equal(other.image.maskView(), undefined);
  s.toggle(false);
  assert.ok(apps.every(app => !app.image.maskView()));
  s.toggle(true);
  s.flush();
  assert.ok(apps.every(app => app.image.maskView()));
});

test('roundness, dock switch, and zero restore', () => {
  const apps = [new Icon(), new Icon('Dock'), new Icon('FloatingDock')];
  const s = load(apps);
  assert.ok(apps.every(app => app.image.maskView().radius === 30));
  Object.assign(s.prefs, { roundness: 50, dock: false });
  s.change(); s.flush();
  assert.equal(apps[0].image.maskView().radius, 21);
  assert.ok(apps.slice(1).every(app => !app.image.maskView()));
  s.prefs.roundness = 0;
  s.change(); s.flush();
  assert.ok(apps.every(app => !app.image.maskView()));
});

test('protects other masks and skips non-square images', () => {
  const [a, b, c, d] = [new Icon(), new Icon(), new Icon(), new Icon()];
  const other = new View();
  a.image.setMaskView_(other);
  b.image.foreignLayer = other;
  c.image.bounds = () => [0, 0, 60, 100];
  const s = load([a, b, c, d]);
  assert.equal(a.image.maskView(), other);
  assert.ok(!b.image.maskView() && !c.image.maskView());
  d.image.setMaskView_(other);
  s.toggle(false);
  assert.equal(d.image.maskView(), other);
});

test('handles replacement, reuse, fallback lookup, and a pending disable', () => {
  const s = load([]);
  const app = new Icon();
  app.iconImageView = undefined;
  const move = () => s.hooks.didMoveToWindow(app, () => {});
  move(); s.flush();
  const old = app.image;
  assert.equal(old.maskView().radius, 30);
  app.image = new View('SBIconImageView');
  s.hooks['_updateIconImageViewAnimated:'](app, a => assert.equal(a, true), true);
  s.flush();
  assert.ok(!old.maskView() && app.image.maskView());
  app.detached = true;
  move(); s.flush();
  assert.ok(!app.image.maskView());
  app.detached = false;
  move(); s.toggle(false); s.flush();
  assert.ok(!app.image.maskView());
});
