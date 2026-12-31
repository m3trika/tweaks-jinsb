import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { runInNewContext } from 'node:vm';

const read = path => readFileSync(new URL('../' + path, import.meta.url));
const catalog = JSON.parse(read('repo.json'));
const entry = catalog.packages.find(p => p.id === 'com.m3trika.roundicons');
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
  animations = new Map();
  shadow = 0;
  class() { return this.type; }
  subviews() { return []; }
  shadowOpacity() { return this.shadow; }
  borderWidth() { return this.border ?? 0; }
  sublayers() { return this.parts ?? null; }
  name() { return this.layerName; }
  addAnimation_forKey_(a, key) { this.animations.set(key, { ...a }); }
  removeAnimationForKey_(key) { this.animations.delete(key); }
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
  cornerRadius() { return this.radius ?? 0; }
  clipsToBounds() { return this.clip ?? false; }
  setClipsToBounds_(clip) { this.clip = clip; }
  superview() { return this.parent || null; }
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

function load(icons, previews = [], options = {}) {
  const timers = [], hooks = {}, prefs = Object.fromEntries(pkg.prefs.map(p => [p.key, p.default]));
  Object.assign(prefs, options.prefs);
  const state = { hooks, prefs, logs: [], step() { timers.shift()(); }, flush() { while (timers.length) timers.shift()(); } };
  runInNewContext(pkg.script, {
    cls: name => ({
      UIView: { new: () => new View() },
      UIColor: { blackColor: () => 'black' },
      CABasicAnimation: { animationWithKeyPath_: property => ({
        property,
        setFromValue_(value) { this.from = value; },
        setToValue_(value) { this.to = value; },
        setDuration_(seconds) { this.duration = seconds; }
      }) }
    }[name] || name),
    views: name => name === 'SBIconView' ? icons.slice(0, 64)
      : name === 'SBFolderIconImageView' ? previews : (options.lists || [{ subviews: () => icons }]),
    pref: key => prefs[key],
    onPrefs: fn => { state.change = fn; },
    onSwitch: fn => { state.toggle = fn; },
    after: (delay, callback) => timers.push(callback),
    every: (delay, callback) => {
      assert.equal(delay, 30);
      assert.equal(state.renew, undefined);
      state.renew = callback;
      return () => { delete state.renew; };
    },
    hook: (cls, method, handler) => {
      const prefix = cls === 'SBFolderIconImageView' && method === 'didMoveToWindow' ? 'folder.' : cls === 'SBIconImageCrossfadeView' ? 'fade.' : cls === 'SBIconImageView' ? 'image.' : '';
      hooks[prefix + method] = handler;
      return true;
    },
    whenGone: (target, method, value) => {
      assert.ok(['setMaskView:', 'setClipsToBounds:'].includes(method));
      assert.equal(value, 0);
    },
    log: msg => msg.startsWith("[RI]") ? state.logs.push(msg) : assert.fail(msg)
  }, { timeout: 1000 });
  if (!options.defer) state.flush();
  return state;
}

const shadowKey = 'com.m3trika.roundicons.shadow';
test('shadow hiding is opt-in and reversible without overwriting system values', () => {
  const app = new Icon(), dock = new Icon('Dock'), widget = new Icon('Root', 'SBWidgetIcon');
  app.shadow = 0.4;
  app.image.shadow = dock.shadow = widget.shadow = 0.55;
  app.animations.set('stock', 'keep');
  const s = load([app, dock, widget]);
  assert.equal(s.renew, undefined);
  assert.equal(app.animations.has(shadowKey), false);
  s.prefs.hideShadow = true;
  s.change(); s.flush();
  for (const layer of [app, app.image, dock]) {
    const a = layer.animations.get(shadowKey);
    assert.equal(a.property, 'shadowOpacity');
    assert.equal(a.from, 0);
    assert.equal(a.to, 0);
    assert.equal(a.duration, 60);
  }
  assert.equal(widget.animations.size, 0);
  app.shadow = 0.7;
  app.animations.delete(shadowKey);
  s.renew();
  assert.ok(app.animations.has(shadowKey));
  s.prefs.dock = false;
  s.change(); s.flush();
  assert.equal(dock.animations.size, 0);
  s.prefs.hideShadow = false;
  s.change(); s.flush();
  assert.equal(s.renew, undefined);
  assert.equal(app.shadow, 0.7);
  assert.deepEqual([...app.animations], [['stock', 'keep']]);
  assert.equal(app.image.animations.size, 0);
  assert.equal(app.image.maskView().radius, 30);
});

test('only identified shadow views are hidden and cleanup handles reuse and disable', () => {
  const app = new Icon(), container = new View();
  const shadow = new View('SBIconShadowView'), named = new View('UIImageView');
  const untouched = ['UIImageView', 'SBBadgeShadowView', 'SBIconLabelShadowView'].map(t => new View(t));
  app.contentContainerView = () => container;
  container.subviews = () => [shadow, named, ...untouched];
  container.shadowImageView = () => named;
  const s = load([app]);
  s.prefs.hideShadow = true;
  s.change(); s.flush();
  assert.equal(shadow.animations.get(shadowKey).property, 'opacity');
  assert.equal(named.animations.get(shadowKey).property, 'opacity');
  assert.ok(untouched.every(v => !v.animations.size));
  container.subviews = () => [shadow];
  s.hooks.didMoveToWindow(app, () => {}); s.flush();
  assert.equal(named.animations.size, 0);
  app.image.setMaskView_(new View());
  s.hooks.didMoveToWindow(app, () => {}); s.flush();
  assert.equal(shadow.animations.size, 0);
  app.image.setMaskView_(null);
  s.hooks.didMoveToWindow(app, () => {}); s.flush();
  assert.ok(shadow.animations.has(shadowKey));
  s.prefs.roundness = 0;
  s.change(); s.flush();
  assert.equal(shadow.animations.size, 0);
  assert.equal(s.renew, undefined);
  s.prefs.roundness = 100;
  s.change(); s.flush();
  assert.ok(shadow.animations.has(shadowKey));
  s.toggle(false);
  assert.equal(shadow.animations.size, 0);
  assert.equal(s.renew, undefined);
});

test('rounds artwork past the first 64 results and leaves other content alone', () => {
  const apps = Array.from({ length: 75 }, () => new Icon('RootWithWidgets'));
  const skipped = [new Icon('Root', 'SBWidgetIcon'), new Icon('Folder', 'SBWidgetIcon'),
    new Icon('AppLibrary'), new Icon('AppLibrary', 'SBFolderIcon'), new Icon('FolderSuggestion')];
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

test('rounds folder previews and contents by default and restores both independently of the Dock', () => {
  const app = new Icon(), folder = new Icon('Root', 'SBFolderIcon'), inside = new Icon('Folder');
  const dock = new Icon('Dock', 'SBFolderIcon'), reported = new Icon('RootWithWidgets');
  reported.isFolderIcon = () => true;
  const groups = [folder, inside, dock, reported];
  const s = load([app, ...groups]);
  assert.equal(s.prefs.folders, true);
  assert.ok(groups.every(v => v.image.maskView().radius === 30 && !v.maskView()));
  s.prefs.folders = false;
  s.change(); s.flush();
  assert.ok(groups.every(v => !v.image.maskView()));
  assert.equal(app.image.maskView().radius, 30);
  Object.assign(s.prefs, { folders: true, roundness: 50, dock: false });
  s.change(); s.flush();
  assert.ok(!dock.image.maskView());
  for (const v of [folder, inside, reported]) assert.equal(v.image.maskView().radius, 21);
  s.prefs.dock = true;
  s.change(); s.flush();
  assert.equal(dock.image.maskView().radius, 21);
  s.toggle(false);
  assert.ok(groups.every(v => !v.image.maskView()));
});

test('uses folder artwork without masking badges or miniatures, including after opening and closing', () => {
  const folder = new Icon('Root', 'SBFolderIcon'), inside = new Icon('Folder');
  const badge = new View('SBBadgeView'), miniature = new View('SBIconImageView');
  const preview = new View('SBFolderIconImageView'), host = new View();
  preview.subviews = () => [miniature];
  preview.shadow = 0.6;
  folder.iconImageView = undefined;
  folder.subviews = () => [badge, host];
  folder.contentContainerView = () => host;
  host.subviews = () => [preview];
  const s = load([folder]);
  s.prefs.hideShadow = true;
  s.change(); s.flush();
  assert.equal(preview.cornerRadius(), 30);
  assert.ok(preview.clipsToBounds());
  assert.ok(preview.animations.has(shadowKey));
  for (const v of [badge, miniature, host, folder]) assert.ok(!v.maskView());
  const attach = (view, attached) => {
    s.hooks.didMoveToWindow(view, () => { view.detached = !attached; });
    s.flush();
  };
  attach(folder, false);
  attach(inside, true);
  assert.ok(!preview.clipsToBounds() && !preview.animations.size);
  assert.equal(inside.image.maskView().radius, 30);
  attach(inside, false);
  attach(folder, true);
  assert.ok(!inside.image.maskView());
  assert.equal(preview.cornerRadius(), 30);
  assert.ok(preview.clipsToBounds());
  s.prefs.folders = false;
  s.change(); s.flush();
  assert.ok(!preview.clipsToBounds() && !preview.animations.size);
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

test('nested previews take priority over a generic image and preserve native masks', () => {
  const folder = new Icon('Root', 'SBFolderIcon'), wrapper = new View();
  const preview = new View('SBFolderIconImageView'), background = new View(), mask = new View();
  preview.parent = wrapper;
  wrapper.parent = folder;
  preview.setMaskView_(mask);
  preview.setCornerRadius_(12);
  background.foreignLayer = mask;
  background.setClipsToBounds_(true);
  background.setCornerRadius_(10);
  preview.backgroundView = () => background;
  const s = load([folder], [preview]);
  assert.ok(!folder.maskView() && !folder.image.maskView());
  for (const v of [preview, background]) {
    assert.equal(v.cornerRadius(), 30);
    assert.ok(v.clipsToBounds());
  }
  assert.equal(preview.maskView(), mask);
  assert.equal(background.mask(), mask);
  s.prefs.roundness = 50;
  s.change(); s.flush();
  assert.equal(preview.cornerRadius(), 21);
  assert.equal(background.cornerRadius(), 20);
  s.prefs.folders = false;
  s.change(); s.flush();
  assert.equal(preview.cornerRadius(), 12);
  assert.equal(background.cornerRadius(), 10);
  assert.ok(!preview.clipsToBounds() && background.clipsToBounds());
  assert.equal(preview.maskView(), mask);
  assert.equal(background.mask(), mask);
});

test('updates a rebuilt folder background and recovers when layout resets clipping', () => {
  const dock = new Icon('Dock', 'SBFolderIcon');
  const preview = new View('SBFolderIconImageView'), first = new View(), second = new View();
  preview.parent = dock;
  const s = load([dock]);
  assert.equal(s.hooks['setBackgroundView:'], undefined);
  const replace = bg => {
    bg.type = 'SBFolderIconBackgroundView';
    s.hooks.layoutSubviews(preview, () => { preview.subviews = () => [bg]; });
    s.flush();
  };
  replace(first);
  assert.equal(first.cornerRadius(), 30);
  assert.ok(!dock.image.maskView());
  replace(second);
  assert.equal(first.cornerRadius(), 0);
  assert.ok(!first.clipsToBounds());
  assert.equal(second.cornerRadius(), 30);
  s.hooks.layoutSubviews(preview, () => {
    second.setCornerRadius_(9);
    preview.setClipsToBounds_(false);
  });
  s.flush();
  assert.equal(second.cornerRadius(), 30);
  assert.ok(preview.clipsToBounds());
  s.prefs.dock = false;
  s.change(); s.flush();
  assert.equal(second.cornerRadius(), 9);
  assert.ok(!preview.clipsToBounds() && !second.clipsToBounds());
});

test('folder discovery skips unattached and App Library previews', () => {
  const library = new Icon('AppLibrary', 'SBFolderIcon');
  const preview = new View('SBFolderIconImageView'), detached = new View('SBFolderIconImageView');
  preview.parent = library;
  load([], [preview, detached]);
  assert.ok(!preview.clipsToBounds() && !detached.clipsToBounds());
});

test('generic folder images with pre-existing masks also receive a reversible clip', () => {
  const folder = new Icon('Root', 'SBFolderIcon');
  const native = new View();
  folder.image.setMaskView_(native);
  const s = load([folder]);
  assert.equal(folder.image.cornerRadius(), 30);
  assert.ok(folder.image.clipsToBounds());
  assert.equal(folder.image.maskView(), native);
  folder.item = new View('SBApplicationIcon');
  s.hooks.didMoveToWindow(folder, () => {});
  s.flush();
  assert.ok(!folder.image.clipsToBounds());
  assert.equal(folder.image.cornerRadius(), 0);
  assert.equal(folder.image.maskView(), native);
});

const rimKey = 'com.m3trika.roundicons.rim';
test('rim reduction hides only decorative layers and works independently of shadows', () => {
  const app = new Icon(), glass = new View('SBGlassView'), shine = new View('SBIconShineView');
  const specular = new View('CALayer'), glint = new View('SBGlassGlintLayer');
  const keep = ['SBIconBadgeGlowView', 'SBIconLabelShineView', 'SBIconHighlightView',
    'UIImageView', 'SBIconProgressView', 'SBIconSelectionGlowView'].map(t => new View(t));
  specular.layerName = 'specular highlight';
  app.image.layerName = 'shine'; // never hide the backing layer of the artwork itself
  app.image.border = 1;
  app.image.shadow = 0.6;
  app.parts = [app.image, glass];
  app.image.parts = [specular, glint, ...keep];
  app.image.subviews = () => [shine, glass, ...keep];
  const s = load([app]);
  assert.equal(s.prefs.reduceRim, false);
  assert.equal(shine.animations.size, 0);
  s.prefs.reduceRim = true;
  s.change(); s.flush();
  assert.equal(app.image.animations.get(rimKey).property, 'borderWidth');
  assert.equal(app.image.animations.has(shadowKey), false);
  for (const layer of [shine, glint, specular]) {
    assert.equal(layer.animations.get(rimKey).property, 'opacity');
    assert.equal(layer.animations.get(rimKey).to, 0);
  }
  for (const layer of [app, glass, ...keep]) assert.equal(layer.animations.size, 0);
  s.prefs.hideShadow = true;
  s.change(); s.flush();
  assert.equal(app.image.animations.get(shadowKey).property, 'shadowOpacity');
  assert.equal(app.image.animations.get(rimKey).property, 'borderWidth');
  s.prefs.reduceRim = false;
  s.change(); s.flush();
  for (const layer of [shine, glint, specular, app.image]) assert.ok(!layer.animations.has(rimKey));
  assert.equal(app.image.animations.get(shadowKey).property, 'shadowOpacity');
  assert.equal(app.image.border, 1);
  s.toggle(false);
  assert.equal(app.image.animations.size, 0);
});

test('trim crops the artwork symmetrically and zero restores the whole icon', () => {
  const app = new Icon(), widget = new Icon('Root', 'SBWidgetIcon');
  app.image.bounds = () => [4, 6, 60, 60];
  const s = load([app, widget]);
  const mask = app.image.maskView();
  assert.deepEqual([...mask.frame], [4, 6, 60, 60]);
  s.prefs.reduceRim = true;
  s.change(); s.flush();
  assert.deepEqual([...mask.frame], [5, 7, 58, 58]);
  assert.equal(mask.radius, 29);
  assert.ok(!app.maskView() && !widget.image.maskView());
  for (const [value, inset] of [[1.5, 1.5], [100, 3], [-1, 0], [0, 0]]) {
    s.prefs.edgeTrim = value;
    s.change(); s.flush();
    assert.deepEqual([...mask.frame], [4 + inset, 6 + inset, 60 - 2*inset, 60 - 2*inset]);
    assert.equal(mask.radius, 30 - inset);
  }
  Object.assign(s.prefs, { edgeTrim: 2, roundness: 50 });
  s.change(); s.flush();
  assert.equal(mask.radius, 19);
  s.prefs.reduceRim = false;
  s.change(); s.flush();
  assert.equal(mask.radius, 21);
  assert.deepEqual([...mask.frame], [4, 6, 60, 60]);
  assert.equal(s.renew, undefined);
});

test('replacing a shine layer, exclusion and disable clean up rim overrides', () => {
  const app = new Icon('Dock'), old = new View('SBGlassRimLayer'), next = new View('SBIconGlowLayer');
  app.image.parts = [old];
  const s = load([app]);
  Object.assign(s.prefs, { reduceRim: true, edgeTrim: 0 });
  s.change(); s.flush();
  assert.ok(old.animations.has(rimKey));
  assert.equal(app.image.maskView().radius, 30);
  app.image.parts = [next];
  s.hooks['_updateIconImageViewAnimated:'](app, () => {}, false); s.flush();
  assert.ok(!old.animations.size && next.animations.has(rimKey));
  next.animations.clear();
  s.renew();
  assert.ok(next.animations.has(rimKey));
  s.prefs.dock = false;
  s.change(); s.flush();
  assert.equal(next.animations.size, 0);
  s.prefs.dock = true;
  s.change(); s.flush();
  assert.ok(next.animations.has(rimKey));
  s.toggle(false);
  assert.ok(!next.animations.size && !app.image.maskView());
  assert.equal(s.renew, undefined);
});

test('native snapshot is left alone and live icon returns before the deferred queue runs', () => {
  const app = new Icon(), s = load([app]), h = s.hooks;
  const snapshot = {};
  app.image.setMaskView_(null);
  const result = h.iconImageSnapshot(app, () => {
    assert.equal(app.image.maskView(), null);
    return snapshot;
  });
  assert.equal(result, snapshot);
  assert.equal(app.image.maskView().radius, 30);
  const old = app.image;
  h['_updateIconImageViewAnimated:'](app, () => { app.image = new View('SBIconImageView'); }, true);
  assert.ok(!old.maskView());
  assert.equal(app.image.maskView().radius, 30);
  h.cleanupAfterCrossfade(app, () => app.image.setMaskView_(null));
  assert.equal(app.image.maskView().radius, 30);
  s.flush();
  assert.equal(app.image.maskView().radius, 30);
  s.toggle(false);
  assert.equal(h.iconImageSnapshot(app, () => app.image.maskView()), null);
});

test('native transition radius follows roundness once and skips excluded locations', () => {
  const app = new Icon(), dock = new Icon('Dock'), widget = new Icon('Root', 'SBWidgetIcon');
  const s = load([app, widget, dock]), h = s.hooks;
  assert.equal(h.iconImageCornerRadius, undefined);
  const temp = new View('SBIconImageCrossfadeView');
  temp.parent = app;
  temp.window = () => true;
  temp.setCornerRadius_(12);
  h['setCrossfadeCornerRadius:'](app, radius => assert.equal(radius, 12), 12);
  h['fade.layoutSubviews'](temp, () => {});
  h['setCrossfadeCornerRadius:'](app, radius => assert.equal(radius, 30), 12);
  h['setCrossfadeCornerRadius:'](app, radius => assert.equal(radius, 44), 44);
  h['setCrossfadeCornerRadius:'](widget, radius => assert.equal(radius, 12), 12);
  Object.assign(s.prefs, { roundness: 50, dock: false });
  s.change(); s.flush();
  h['fade.layoutSubviews'](temp, () => {});
  h['setCrossfadeCornerRadius:'](app, radius => assert.equal(radius, 21), 12);
  assert.equal(app.image.maskView().radius, 21);
  h['setCrossfadeCornerRadius:'](dock, radius => assert.equal(radius, 12), 12);
  s.toggle(false);
  h['setCrossfadeCornerRadius:'](app, radius => assert.equal(radius, 12), 12);
});

test('crossfade rounds the temporary icon and leaves the rectangular app card intact', () => {
  const app = new Icon(), temp = new View('SBIconImageCrossfadeView');
  temp.parent = app;
  temp.window = () => !temp.detached;
  temp.setCornerRadius_(13);
  temp.curve = 'continuous';
  temp.cornerCurve = () => temp.curve;
  temp.setCornerCurve_ = value => { temp.curve = value; };
  temp.respondsToSelector_ = name => ['cornerCurve', 'setCornerCurve:'].includes(name);
  const s = load([app]), h = s.hooks;
  const layout = (w, height) => h['fade.layoutSubviews'](temp, () => {
    temp.bounds = () => [0, 0, w, height];
  });
  layout(375, 812);
  assert.equal(temp.cornerRadius(), 13);
  assert.ok(!temp.clipsToBounds());
  layout(80, 80);
  assert.equal(temp.cornerRadius(), 40);
  assert.equal(temp.curve, 'circular');
  layout(60, 60);
  assert.equal(temp.cornerRadius(), 30);
  assert.ok(temp.clipsToBounds());
  assert.ok(!app.clipsToBounds());
  h.cleanupAfterCrossfade(app, () => {});
  assert.equal(temp.cornerRadius(), 13);
  assert.equal(temp.curve, 'continuous');
  assert.ok(!temp.clipsToBounds());
  layout(60, 60);
  h['fade.didMoveToWindow'](temp, () => { temp.detached = true; });
  assert.ok(!temp.clipsToBounds());
  assert.equal(temp.cornerRadius(), 13);
  temp.detached = false;
  layout(60, 60);
  s.toggle(false);
  assert.ok(!temp.clipsToBounds());
  assert.equal(temp.cornerRadius(), 13);
});

test('transition starts before queued attachment and respects native masks on reuse', () => {
  const app = new Icon(), temp = new View('SBIconImageCrossfadeView');
  temp.parent = app;
  temp.window = () => true;
  const s = load([]), h = s.hooks;
  h.didMoveToWindow(app, () => {});
  h['fade.didMoveToWindow'](temp, () => {});
  assert.equal(temp.cornerRadius(), 30);
  assert.equal(app.image.maskView().radius, 30);
  const external = new View();
  h.cleanupAfterCrossfade(app, () => app.image.setMaskView_(external));
  s.flush();
  assert.equal(app.image.maskView(), external);
  assert.equal(temp.cornerRadius(), 0);
});

test('activation retries a missing Home Screen, honors zero and ignores cancelled batches', () => {
  const icons = [], app = new Icon(), dock = new Icon('Dock');
  const s = load(icons, [], { defer: true, prefs: { roundness: null, dock: null } });
  icons.push(app, dock);
  s.flush();
  assert.equal(app.image.maskView().radius, 30);
  assert.equal(dock.image.maskView().radius, 30);
  s.toggle(false);
  s.toggle(true);
  s.prefs.roundness = 0;
  s.change(); s.flush();
  assert.ok(!app.image.maskView() && !dock.image.maskView());
  assert.equal(s.logs.length, 0);
});

test('rejects full-screen and scaled previews and repairs artwork replaced after cleanup', () => {
  const app = new Icon(), temp = new View('SBIconImageCrossfadeView');
  const s = load([app]), h = s.hooks;
  temp.parent = app; temp.window = () => true;
  temp.respondsToSelector_ = key => key === 'convertRect:toView:';
  temp.convertRect_toView_ = () => [0, 0, 340, 340];
  h['fade.layoutSubviews'](temp, () => {});
  assert.ok(!temp.clipsToBounds());
  h['setCrossfadeCornerRadius:'](app, r => assert.equal(r, 10), 10);
  app.image.bounds = () => [0, 0, 360, 360];
  app.image.setMaskView_(null);
  h.iconImageSnapshot(app, () => ({}));
  assert.ok(!app.image.maskView());
  h.cleanupAfterCrossfade(app, () => {});
  app.image = new View('SBIconImageView');
  s.flush();
  assert.equal(app.image.maskView().radius, 30);
});

test('diagnostic logs are opt-in, bounded and do not contain app labels', () => {
  const app = new Icon(), s = load([app]), h = s.hooks;
  app.label = 'SECRET APP';
  s.prefs.diagnostics = true;
  s.change(); s.flush();
  const temp = new View('SBIconImageView');
  temp.parent = app; temp.window = () => true;
  h['image.didMoveToWindow'](temp, () => {});
  assert.equal(temp.cornerRadius(), 30);
  for (let i=0; i<100; i++) h.cleanupAfterCrossfade(app, () => {});
  assert.ok(!temp.clipsToBounds());
  assert.ok(s.logs.some(l => l.includes('cleanup')));
  assert.ok(s.logs.some(l => l.includes('temporary')));
  assert.ok(s.logs.length < 15);
  assert.ok(!s.logs.join(' ').includes('SECRET'));
  const count = s.logs.length;
  s.prefs.diagnostics = false;
  s.change(); s.flush();
  assert.equal(s.logs.length, count);
});

test('logged 64x64 crossfade survives scaling and temporary 64x139 live artwork', () => {
  const app = new Icon(), fade = new View('SBIconImageCrossfadeView');
  app.image.bounds = fade.bounds = () => [0,0,64,64];
  fade.parent = app;
  fade.window = () => true;
  fade.respondsToSelector_ = key => key === 'convertRect:toView:';
  let screen = [0,0,64,64];
  fade.convertRect_toView_ = () => screen;
  const s = load([app]), h = s.hooks;
  const layout = () => h['fade.layoutSubviews'](fade, () => {});
  layout();
  assert.equal(fade.cornerRadius(), 32);
  screen = [0,0,140,140];
  layout();
  assert.equal(fade.cornerRadius(), 32);
  app.image.bounds = () => [0,0,64,139];
  h['_updateIconImageViewAnimated:'](app, () => {}, false);
  s.flush();
  assert.ok(!app.image.maskView());
  assert.equal(fade.cornerRadius(), 32);
  h['setCrossfadeCornerRadius:'](app, radius => assert.equal(radius,32), 14);
  screen = [0,0,344,344];
  layout();
  assert.ok(!fade.clipsToBounds());
  screen = [0,0,108,108];
  s.flush();
  assert.equal(fade.cornerRadius(),32);
  app.image.bounds = () => [0,0,64,64];
  h.cleanupAfterCrossfade(app, () => {});
  assert.equal(app.image.maskView().radius,32);
  assert.ok(!fade.clipsToBounds());
  s.flush();
  assert.ok(!fade.clipsToBounds());
});

test('visible icon lists are rounded before offscreen pages and batches yield', () => {
  const apps = Array.from({length:80}, () => new Icon()), dock = new Icon('Dock');
  function page(icons, x) {
    return { window: () => ({bounds: () => [0,0,360,780]}), isHidden: () => false,
      bounds: () => [0,0,360,780], convertRect_toView_: () => [x,0,360,780], subviews: () => icons };
  }
  const s = load([...apps,dock],[],{defer:true,lists:[page(apps,380),page([dock],0)]});
  s.step();
  assert.equal(dock.image.maskView().radius,30);
  assert.ok(!apps[79].image.maskView());
  assert.ok(apps.filter(app => app.image.maskView()).length <= 8);
  s.flush();
  assert.ok(apps.every(app => app.image.maskView().radius === 30));
});

function wrappedApp() {
  const app = new Icon(), wrapper = new View('SBHTouchPassThroughView');
  wrapper.parent = app;
  app.image.parent = wrapper;
  wrapper.bounds = app.image.bounds = () => [0, 0, 64, 64];
  app.image.convertRect_toView_ = () => [0, 0, 64, 64];
  wrapper.subviews = () => [app.image];
  app.subviews = () => [wrapper];
  return { app, wrapper };
}

test('rounds a dedicated 64pt artwork wrapper with shadow hiding off and restores it on reuse', () => {
  const { app, wrapper } = wrappedApp();
  wrapper.radius = 11;
  wrapper.shadow = 0.4;
  const s = load([app], [], { prefs: { diagnostics: true } });
  assert.equal(s.prefs.hideShadow, false);
  assert.equal(wrapper.cornerRadius(), 32);
  assert.ok(wrapper.clipsToBounds());
  assert.equal(wrapper.animations.size, 0);
  assert.ok(!app.clipsToBounds());
  assert.ok(s.logs.some(line => line.includes('wrapper=rounded')));
  s.prefs.roundness = 50;
  s.change(); s.flush();
  assert.equal(wrapper.cornerRadius(), app.image.maskView().radius);
  app.image.parent = app;
  s.hooks.cleanupAfterCrossfade(app, () => {});
  s.flush();
  assert.equal(wrapper.cornerRadius(), 11);
  assert.ok(!wrapper.clipsToBounds());
  app.image.parent = wrapper;
  s.hooks.didMoveToWindow(app, () => {}); s.flush();
  assert.ok(wrapper.clipsToBounds());
  s.toggle(false);
  assert.equal(wrapper.cornerRadius(), 11);
  assert.ok(!wrapper.clipsToBounds());
});

test('never clips mixed, masked, misaligned, stretched or unrelated wrappers', () => {
  for (const change of [
    (w, v) => { w.subviews = () => [v, new View('SBIconBadgeView')]; },
    (w, v) => { w.subviews = () => [v, new View('SBIconLabelView')]; },
    w => { w.bounds = () => [0, 0, 64, 78]; },
    w => { w.foreignLayer = new View(); },
    w => { w.type = 'UIView'; },
    (w, v) => { v.convertRect_toView_ = () => [3, 0, 64, 64]; },
    (w, v) => { v.convertRect_toView_ = () => [0, 0, 375, 375]; }
  ]) {
    const { app, wrapper } = wrappedApp();
    change(wrapper, app.image);
    load([app]);
    assert.ok(!wrapper.clipsToBounds() && !app.clipsToBounds());
    assert.equal(app.image.maskView().radius, 32);
  }
});

test('shadow switch covers wrapper and separate layers, including replacements after closing', () => {
  const { app, wrapper } = wrappedApp();
  const first = new View('CALayer'), next = new View('SBIconDropShadowLayer');
  const badge = new View('SBIconBadgeShadowLayer'), progress = new View('SBIconProgressShadowView');
  const label = new View('SBIconLabelShadowLayer');
  first.layerName = 'drop shadow';
  wrapper.shadow = 0.5;
  wrapper.parts = [app.image, first, badge, label];
  wrapper.subviews = () => [app.image, progress];
  app.image.layerName = 'shadow';
  const s = load([app], [], { prefs: { hideShadow: true } });
  assert.equal(wrapper.animations.get(shadowKey).property, 'shadowOpacity');
  assert.equal(first.animations.get(shadowKey).property, 'opacity');
  for (const v of [progress, label, badge, app.image]) assert.equal(v.animations.size, 0);
  assert.ok(!wrapper.clipsToBounds());
  s.hooks.cleanupAfterCrossfade(app, () => { wrapper.parts = [app.image, next]; });
  s.flush();
  assert.equal(first.animations.size, 0);
  assert.equal(next.animations.get(shadowKey).property, 'opacity');
  s.prefs.hideShadow = false;
  s.change(); s.flush();
  assert.equal(next.animations.size + wrapper.animations.size, 0);
});

test('crossfade shadow suppression pauses for the full app preview and ends on cleanup', () => {
  const { app, wrapper } = wrappedApp(), fade = new View('SBIconImageCrossfadeView');
  const shadow = new View('SBIconShadowLayer');
  fade.parent = app;
  fade.window = () => ({ bounds: () => [0, 0, 375, 812] });
  fade.shadow = 0.6;
  fade.parts = [shadow];
  fade.bounds = () => [0, 0, 64, 64];
  fade.respondsToSelector_ = key => key === 'convertRect:toView:';
  const s = load([app], [], { prefs: { hideShadow: true } });
  const layout = side => s.hooks['fade.layoutSubviews'](fade, () => {
    fade.convertRect_toView_ = () => [0, 0, side, side];
  });
  layout(140);
  assert.equal(fade.animations.get(shadowKey).property, 'shadowOpacity');
  assert.equal(shadow.animations.get(shadowKey).property, 'opacity');
  layout(375);
  assert.equal(fade.animations.size + shadow.animations.size, 0);
  assert.ok(!wrapper.clipsToBounds());
  layout(64);
  assert.ok(shadow.animations.has(shadowKey));
  s.hooks.cleanupAfterCrossfade(app, () => {}); s.flush();
  assert.equal(fade.animations.size + shadow.animations.size, 0);
  assert.ok(wrapper.clipsToBounds());
});

test('wrapper recovers on shrink or detach even without a crossfade cleanup callback', () => {
  const { app, wrapper } = wrappedApp(), fade = new View('SBIconImageCrossfadeView');
  fade.parent = app;
  fade.window = () => !fade.detached;
  const s = load([app]);
  const layout = side => s.hooks['fade.layoutSubviews'](fade, () => {
    fade.bounds = () => [0, 0, side, side];
  });
  layout(375);
  assert.ok(!wrapper.clipsToBounds());
  layout(64);
  assert.equal(wrapper.cornerRadius(), 32);
  layout(375);
  s.hooks['fade.didMoveToWindow'](fade, () => { fade.detached = true; });
  s.flush();
  assert.ok(wrapper.clipsToBounds());
  assert.equal(wrapper.cornerRadius(), 32);
  const badge = new View('SBBadgeView');
  wrapper.subviews = () => [app.image, badge];
  s.hooks['_updateIconImageViewAnimated:'](app, () => {}, false); s.flush();
  assert.ok(!wrapper.clipsToBounds());
  assert.equal(wrapper.cornerRadius(), 0);
});
