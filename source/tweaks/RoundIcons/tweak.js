// Round Icons for jinsb. Only mask the artwork, never the outer icon or its badge.
const View = cls("UIView");
const solid = cls("UIColor").blackColor();
const iconClass = cls("SBIconView");
const imageClass = cls("SBIconImageView");
const folderImageClass = cls("SBFolderIconImageView");
const widgetClass = cls("SBWidgetIcon");
const folderClass = cls("SBFolderIcon");
const active = new Map();
const pending = new Map();
const fades = new Map();
const updating = new Set();
let enabled = true, dock = true, folders = true, roundness = 1, scheduled = false;
let hideShadow = false, reduceRim = false, trim = 0, stopRenewal = null;
let warned = false;
let generation = 0, diagnostics = false, started = 0, lines = 0;
const seen = new Map(), callbacks = [];
const repairs = new Map();

function trace(event, detail) {
  if (!diagnostics || lines >= 60) return;
  const ms = Date.now() - started;
  if (seen.has(event) && ms - seen.get(event) < 250) return;
  seen.set(event, ms);
  lines++;
  log("[RI] +" + ms + "ms " + event + " " + detail);
}

function traceIcon(event, view) {
  if (!diagnostics || lines >= 60 || (seen.has(event) && Date.now() - started - seen.get(event) < 250)) return;
  try {
    const entry = active.get(view.hash());
    const parts = view.subviews().slice(0, 6).map(child => {
      const type = String(child.class());
      const name = /^(?:_?SB|_?UI)[A-Za-z0-9_]{0,80}$/.test(type) ? type : "other";
      return name + "/" + child.bounds().slice(2).map(Math.round).join("x");
    });
    trace(event, "side=" + (entry?.side || 0) + " children=" + parts.join(" "));
  } catch (error) { trace(event, "geometry unavailable"); }
}

function observe(type, method, handler) {
  const ok = hook(type, method, handler);
  callbacks.push(type + "." + method + (ok ? "=yes" : "=no"));
}

function report(error) {
  if (warned) return;
  warned = true;
  log("Round Icons skipped an unsupported view.");
  trace("error", "view callback failed");
}

function iconOwner(image) {
  if (!iconClass || !image) return null;
  for (let parent = image.superview(); parent; parent = parent.superview()) {
    if (parent.isKindOfClass_(iconClass)) return parent;
  }
  return null;
}

// A folder image can be nested below a wrapper or have a separate background.
// The regular icon image getter may return a different image in that hierarchy.
function queueFolder(image) {
  if (!enabled || !folders || !roundness) return;
  try {
    const owner = iconOwner(image);
    if (owner) enqueue(owner, image);
  } catch (error) { report(error); }
}

// Resolve after layout, including on versions without a background setter.
function folderBackground(image) {
  for (const selector of ["backgroundView", "backgroundImageView"]) {
    if (!image.respondsToSelector_(selector)) continue;
    const bg = image.call(selector);
    if (bg && !bg.isEqual_(image)) return bg;
  }
  const [, , width, height] = image.bounds();
  for (const child of image.subviews()) {
    if (!/^(?:_?SBH?FolderIcon(?:Background|Backdrop)(?:Image)?View|MTMaterialView)$/.test(String(child.class()))) continue;
    const [, , w, h] = child.bounds();
    if (Math.abs(width - w) <= 2 && Math.abs(height - h) <= 2) return child;
  }
  return null;
}

function isFolder(view, icon) {
  return (folderClass && icon && icon.isKindOfClass_(folderClass))
    || (view.respondsToSelector_("isFolderIcon") && view.isFolderIcon());
}

function eligible(view) {
  if (!view.window()) return false;
  const location = String(view.location());
  const inDock = location === "SBIconLocationDock" || location === "SBIconLocationFloatingDock";
  const insideFolder = location === "SBIconLocationFolder";
  if (!(location.startsWith("SBIconLocationRoot") || (dock && inDock) || (folders && insideFolder))) return false;
  const icon = view.icon();
  if (!icon || (widgetClass && icon.isKindOfClass_(widgetClass))) return false;
  return folders || !isFolder(view, icon);
}

function artwork(view) {
  for (const selector of ["iconImageView", "_iconImageView"]) {
    if (!view.respondsToSelector_(selector)) continue;
    const image = view.call(selector);
    if (image && !image.isEqual_(view)) return image;
  }
  if (!imageClass && !folderImageClass) return null;
  const hosts = [view];
  if (view.respondsToSelector_("contentContainerView")) hosts.push(view.contentContainerView());
  for (const host of hosts) {
    if (!host) continue;
    for (const child of host.subviews()) {
      if (folderImageClass && child.isKindOfClass_(folderImageClass)) return child;
      if (imageClass && child.isKindOfClass_(imageClass)) return child;
    }
  }
  return null;
}

// Keep system values intact. These overrides expire if jinsb stops.
const shadowKey = "com.m3trika.roundicons.shadow";
const rimKey = "com.m3trika.roundicons.rim";
const transparent = {};

function suppress({ layer, property, key }) {
  if (!transparent[property]) {
    const animation = cls("CABasicAnimation").animationWithKeyPath_(property);
    animation.setFromValue_(0);
    animation.setToValue_(0);
    animation.setDuration_(60);
    transparent[property] = animation;
  }
  layer.addAnimation_forKey_(transparent[property], key);
}

function restoreEffects(entry) {
  for (const { layer, key } of entry.effects) {
    try { layer.removeAnimationForKey_(key); } catch (error) { report(error); }
  }
  entry.effects = [];
}

// Match only dedicated decorations, never generic glass, artwork or touch feedback.
function rimDecoration(name) {
  return !/badge|label|selection|pressed|progress/i.test(name)
    && /(?:specular(?:highlight|reflection)?|glint|shine|gloss|rimlight|edgelight|(?:glass|icon)(?:rim|glow)|glasshighlight)(?:overlay|effect|image)?(?:view|layer)?$/i.test(name.replace(/[ _-]/g, ""));
}

function shadowDecoration(name) {
  return !/badge|label|selection|pressed|progress|highlight/i.test(name)
    && /^(?:_?SBH?)?(?:app)?(?:icon(?:image)?)?(?:drop|outer|ambient|contact)?shadow(?:image|overlay)?(?:view|layer)?$/i.test(name.replace(/[ -]/g, ""));
}

// Only clip a dedicated artwork container. The same class can also hold
// labels, badges or a stretched app card. Leave those containers untouched.
function canRoundWrapper(wrapper, image, side) {
  const bounds = wrapper.bounds();
  if (Math.abs(bounds[2] - side) > 0.5 || Math.abs(bounds[3] - side) > 0.5 ||
      wrapper.maskView() || wrapper.layer().mask()) return false;
  const children = wrapper.subviews();
  if (!children.some(child => child.isEqual_(image)) || children.some(child => {
    if (child.isEqual_(image)) return false;
    const name = String(child.class());
    return !shadowDecoration(name) && !rimDecoration(name);
  })) return false;
  const frame = image.convertRect_toView_(image.bounds(), wrapper);
  return frame.length === 4 && frame.every((value, i) => Math.abs(value - bounds[i]) <= 0.5);
}

function updateWrapper(entry) {
  const { view, image, side } = entry;
  const parent = image.superview();
  const wrapper = parent && String(parent.class()) === "SBHTouchPassThroughView" &&
    view.isEqual_(parent.superview()) ? parent : null;
  entry.wrapper = wrapper;
  const round = wrapper && !Array.from(fades.values()).some(f => f.owner === view.hash() && !f.clips.length)
    && canRoundWrapper(wrapper, image, side);
  if (round || entry.outline) {
    if (!entry.outline) entry.outline = { clips: [] };
    clipArtwork(entry.outline, round ? [wrapper] : [], entry.outerRadius);
  }
  trace("outline", "wrapper=" + (round ? "rounded" : wrapper ? "shared" : "none"));
}

function updateEffects(entry) {
  if (!hideShadow && !reduceRim) return restoreEffects(entry);
  const targets = [];
  function add(layer, property, key) {
    if (!targets.some(t => t.key === key && t.layer.isEqual_(layer))) {
      targets.push({ layer, property, key });
    }
  }
  const { view, image, background } = entry;
  const hosts = [image];
  function include(host) {
    if (host && !hosts.some(v => v.isEqual_(host))) hosts.push(host);
  }
  include(view);
  include(entry.wrapper);
  if (view && view.respondsToSelector_("contentContainerView")) include(view.contentContainerView());
  include(background);
  const layers = hosts.map(host => host.layer());
  function decoration(layer, key) {
    if (!layers.some(l => l.isEqual_(layer))) add(layer, "opacity", key);
  }
  for (const [index, host] of hosts.entries()) {
    const layer = layers[index];
    if (hideShadow && layer.shadowOpacity() > 0) add(layer, "shadowOpacity", shadowKey);
    if (reduceRim && (host === image || host === background) && layer.borderWidth() > 0) {
      add(layer, "borderWidth", rimKey);
    }
    // Some decorations are standalone layers without a UIView.
    for (const child of layer.sublayers() || []) {
      const type = String(child.class());
      const name = String(child.name() || type);
      if (/badge|label|selection|pressed|progress/i.test(type + " " + name)) continue;
      if (reduceRim && rimDecoration(name)) decoration(child, rimKey);
      if (hideShadow && (shadowDecoration(name) || shadowDecoration(type))) decoration(child, shadowKey);
    }
    const named = [];
    if (hideShadow) {
      for (const selector of ["shadowView", "shadowImageView"]) {
        if (host.respondsToSelector_(selector)) named.push(host.call(selector));
      }
    }
    for (const child of host.subviews()) {
      const name = String(child.class());
      if (/badge|label|selection|pressed|progress/i.test(name) || child.isEqual_(image)) continue;
      if (reduceRim && rimDecoration(name)) decoration(child.layer(), rimKey);
      if (hideShadow && (shadowDecoration(name) || named.some(v => v && child.isEqual_(v)))) {
        decoration(child.layer(), shadowKey);
      }
    }
  }
  for (const old of entry.effects) {
    if (!targets.some(t => t.key === old.key && t.layer.isEqual_(old.layer))) {
      old.layer.removeAnimationForKey_(old.key);
    }
  }
  if (diagnostics) trace(entry.transient ? "fade-effects" : "effects",
    "shadows=" + targets.filter(t => t.key === shadowKey).length + " total=" + targets.length);
  entry.effects = targets;
  for (const target of targets) suppress(target);
}

// Do not replace SpringBoard's own mask on folder artwork. An additional
// rounded clip works with it and also covers a separately drawn background.
function clearClip(clip) {
  const { target, original, radius, clipped } = clip;
  const layer = target.layer();
  if (layer.cornerRadius() === radius) layer.setCornerRadius_(original);
  if (clip.curve && layer.cornerCurve() === "circular") layer.setCornerCurve_(clip.curve);
  if (!clipped && target.clipsToBounds()) target.setClipsToBounds_(false);
}

function clipArtwork(entry, targets, artworkRadius) {
  for (const clip of entry.clips) {
    if (!targets.some(t => t.isEqual_(clip.target))) clearClip(clip);
  }
  entry.clips = entry.clips.filter(c => targets.some(t => t.isEqual_(c.target)));
  for (const target of targets) {
    const [, , width, height] = target.bounds();
    if (!(width > 0 && height > 0) || Math.abs(width - height) > 1) continue;
    const layer = target.layer();
    let clip = entry.clips.find(c => target.isEqual_(c.target));
    const current = layer.cornerRadius();
    if (!clip) {
      clip = { target, original: current, clipped: target.clipsToBounds() };
      entry.clips.push(clip);
      if (!clip.clipped && !entry.transient) whenGone(target, "setClipsToBounds:", 0);
    } else if (current !== clip.radius) {
      clip.original = current;
    }
    const max = Math.min(width, height) / 2;
    const base = Math.min(max, clip.original);
    clip.radius = artworkRadius ?? (base + (max - base) * roundness);
    if ((entry.transient || artworkRadius != null) && layer.respondsToSelector_("cornerCurve") &&
        layer.respondsToSelector_("setCornerCurve:") && layer.cornerCurve() !== "circular") {
      clip.curve = layer.cornerCurve();
      layer.setCornerCurve_("circular");
    }
    if (current !== clip.radius) layer.setCornerRadius_(clip.radius);
    if (!target.clipsToBounds()) target.setClipsToBounds_(true);
  }
}

function releaseFade(key, detached = false) {
  const fade = fades.get(key);
  if (!fade) return;
  fades.delete(key);
  restoreEffects(fade);
  for (const clip of fade.clips) clearClip(clip);
  const live = active.get(fade.owner);
  if (detached && live?.outline && !live.outline.clips.length) enqueue(live.view);
}

function releaseOwner(key) {
  for (const [id, fade] of fades) {
    if (fade.owner === key) releaseFade(id);
  }
}

function restore(key, keepTransition = false) {
  if (!keepTransition) releaseOwner(key);
  const entry = active.get(key);
  if (!entry) return;
  restoreEffects(entry);
  if (entry.outline) clipArtwork(entry.outline, []);
  if (entry.clips) {
    for (const clip of entry.clips) clearClip(clip);
    active.delete(key);
    return;
  }
  const current = entry.image.maskView();
  if (current && current.isEqual_(entry.mask)) entry.image.setMaskView_(null);
  active.delete(key);
}

function update(view, preview) {
  const key = view.hash();
  if (updating.has(key)) return;
  updating.add(key);
  try { applyIcon(view, key, preview); }
  finally { updating.delete(key); }
}

function applyIcon(view, key, preview) {
  const entry = active.get(key);
  if (!enabled || !roundness || !eligible(view)) return restore(key);
  if (!preview && entry && entry.preview) preview = entry.preview;
  if (preview && !view.isEqual_(iconOwner(preview))) preview = null;
  const image = preview || artwork(view);
  if (entry && (!image || !entry.image.isEqual_(image))) restore(key, true);
  if (!image) { trace("skip", "no artwork"); return; }
  // Some versions expose a generic image with a native mask for the folder.
  const current = active.get(key);
  const ownMask = current && current.mask && current.mask.isEqual_(image.maskView());
  const clip = (folderImageClass && image.isKindOfClass_(folderImageClass))
    || (!ownMask && (image.maskView() || image.layer().mask() || image.respondsToSelector_("backgroundView"))
        && isFolder(view, view.icon()));
  if (current && Boolean(current.clips) !== Boolean(clip)) restore(key);
  if (clip) {
    if (!folders) return restore(key);
    let group = active.get(key);
    if (!group) {
      group = { view, image, preview, clips: [], effects: [] };
      active.set(key, group);
    }
    if (preview) group.preview = preview;
    const background = folderBackground(image);
    trace("folder", background ? "preview and background" : "preview only");
    group.background = background;
    const targets = [image];
    if (background && !background.isEqual_(image) && !background.isEqual_(view)) targets.push(background);
    clipArtwork(group, targets);
    updateEffects(group);
    return;
  }
  const [x, y, width, height] = image.bounds();
  if (!(width > 0 && height > 0) || Math.abs(width - height) > 1
      || width > 128 || (current?.side && width > current.side * 1.5)) {
    // The live artwork can become a 64x139 app card while its independent
    // 64x64 crossfade still needs a circular clip.
    trace("live-size", Math.round(width) + "x" + Math.round(height));
    restore(key, true);
    return;
  }
  let mask = image.maskView();
  const previous = active.get(key);
  if (mask && (!previous || !mask.isEqual_(previous.mask))) {
    trace("skip-mask", "existing view mask");
    restore(key); // a different customization owns this mask
    return;
  }
  if (!mask) {
    if (image.layer().mask()) { trace("skip-mask", "existing layer mask"); return restore(key); }
    mask = View.new();
    mask.setBackgroundColor_(solid);
    mask.setUserInteractionEnabled_(false);
    mask.setClipsToBounds_(true);
  }
  // A highlight baked into the icon pixels has no separate layer to hide.
  // Trim only our own artwork mask, leaving badge, label and hit area alone.
  const inset = Math.min(trim, Math.min(width, height) / 8);
  const maxRadius = Math.min(width, height) / 2 - inset;
  const nativeRadius = roundness < 1 && view.respondsToSelector_("iconImageCornerRadius")
    ? Math.max(0, Math.min(maxRadius, view.iconImageCornerRadius() - inset)) : 0;
  mask.setFrame_([x + inset, y + inset, width - 2 * inset, height - 2 * inset]);
  const radius = nativeRadius + (maxRadius - nativeRadius) * roundness;
  mask.layer().setCornerRadius_(radius);
  if (!previous || !mask.isEqual_(previous.mask)) {
    if (previous) restore(key, true);
    whenGone(image, "setMaskView:", 0);
    image.setMaskView_(mask);
    active.set(key, { view, image, mask, effects: [] });
  }
  const live = active.get(key);
  live.side = Math.min(width, height);
  live.outerRadius = radius + inset;
  updateWrapper(live);
  updateEffects(live);
}

// Wait until the icon has its final bounds and combine duplicate updates.
function enqueue(view, preview) {
  if (!enabled || roundness === 0) return;
  const key = view.hash();
  if (!pending.has(key) || preview) pending.set(key, { view, preview });
  scheduleBatch();
}

function scheduleBatch() {
  if (scheduled || !pending.size) return;
  scheduled = true;
  const pass = generation;
  after(0.02, () => {
    if (pass !== generation) return;
    let count = 0;
    for (const [key, { view, preview }] of pending) {
      pending.delete(key);
      try { update(view, preview); } catch (error) { report(error); }
      if (++count === 8) break;
    }
    scheduled = false;
    trace("batch", "processed=" + count + " pending=" + pending.size + " active=" + active.size);
    scheduleBatch();
  });
}

function refresh(force = false) {
  const pass = ++generation;
  repairs.clear();
  const debug = enabled && Boolean(pref("diagnostics"));
  if (debug && !diagnostics) {
    started = Date.now();
    lines = 0;
    seen.clear();
    diagnostics = true;
    trace("1.6.1", callbacks.join(" "));
  }
  diagnostics = debug;
  pending.clear();
  scheduled = false;
  for (const key of Array.from(fades.keys())) releaseFade(key);
  const oldDock = dock, oldFolders = folders, oldRadius = roundness;
  dock = Boolean(pref("dock") ?? true);
  folders = Boolean(pref("folders") ?? true);
  const value = Number(pref("roundness") ?? 100);
  roundness = enabled ? (Number.isFinite(value) ? Math.min(100, Math.max(0, value)) / 100 : 1) : 0;
  hideShadow = roundness > 0 && Boolean(pref("hideShadow"));
  reduceRim = roundness > 0 && Boolean(pref("reduceRim"));
  trace("settings", "roundness=" + roundness + " hideShadow=" + hideShadow + " reduceRim=" + reduceRim);
  const requested = Number(pref("edgeTrim") ?? 1);
  trim = reduceRim && Number.isFinite(requested) ? Math.min(3, Math.max(0, requested)) : 0;
  if (!hideShadow && !reduceRim && stopRenewal) {
    stopRenewal();
    stopRenewal = null;
  }
  if ((hideShadow || reduceRim) && !stopRenewal) {
    stopRenewal = every(30, () => {
      if (!enabled || (!hideShadow && !reduceRim)) return;
      for (const entry of active.values()) {
        try {
          for (const target of entry.effects) suppress(target);
        } catch (error) { report(error); }
      }
    });
  }
  if (!roundness) {
    for (const key of Array.from(active.keys())) {
      try { restore(key); } catch (error) { report(error); }
    }
    return;
  }
  for (const entry of active.values()) enqueue(entry.view);
  if (!force && active.size && oldRadius && dock === oldDock && folders === oldFolders) return;
  // Check visibility once per list, not once per icon. Start the visible
  // page and Dock before walking the other pages or doing global searches.
  const later = [];
  if (iconClass) {
    for (const list of views("SBIconListView")) {
      if (onScreen(list)) queueList(list);
      else later.push(list);
    }
  }
  trace("visible", "pending=" + pending.size + " deferredLists=" + later.length);
  after(0.06, () => {
    if (pass !== generation || !enabled || !roundness) return;
    for (const list of later) queueList(list);
  });
  // Cover icons outside the lists, including ones created after activation.
  for (const delay of [0.35, 1.2, 2.5]) {
    after(delay, () => {
      if (pass !== generation || !enabled || !roundness) return;
      if (delay === 0.35 || !active.size) scanMissing();
    });
  }
}

function onScreen(list) {
  try {
    if (!list.window || !list.convertRect_toView_) return true;
    const win = list.window();
    if (!win || list.isHidden()) return false;
    const [x,y,w,h] = list.convertRect_toView_(list.bounds(), win);
    const [, , width, height] = win.bounds();
    return w > 0 && h > 0 && x < width && y < height && x+w > 0 && y+h > 0;
  } catch (error) { return true; }
}

function queueList(list) {
  for (const child of list.subviews()) {
    if (child.isKindOfClass_(iconClass)) enqueue(child);
  }
}

function scanMissing() {
  for (const view of views("SBIconView")) {
    if (!active.has(view.hash())) enqueue(view);
  }
  if (folders && folderImageClass) {
    for (const preview of views("SBFolderIconImageView")) queueFolder(preview);
  }
  if (iconClass && !active.size) {
    for (const list of views("SBIconListView")) queueList(list);
  }
  trace("scan", "pending=" + pending.size + " active=" + active.size);
}

// The app transition briefly owns a different image from the Home Screen.
// Do not modify the source while iOS captures a full-size app snapshot.
function ensureLive(view, recheck = false) {
  if (!enabled || !roundness) return;
  try {
    const key = view.hash();
    if (updating.has(key)) return;
    const entry = active.get(key);
    if (entry?.clips) return;
    if (!entry || !entry.image.isEqual_(artwork(view)) || !entry.mask.isEqual_(entry.image.maskView())) {
      trace("repair", entry ? "mask or artwork replaced" : "new icon");
      update(view);
    } else if (recheck) update(view);
  } catch (error) { report(error); }
}

// A replacement image can arrive several frames after cleanup. Keep the
// retries local to this icon and cancel them on a new transition or switch.
function handoff(view, recheck = false) {
  if (!enabled || !roundness) return;
  const key = view.hash();
  if (updating.has(key)) return;
  ensureLive(view, recheck);
  if (repairs.has(key)) return;
  const token = {};
  repairs.set(key, token);
  for (const delay of [0.04, 0.24, 0.7]) {
    after(delay, () => {
      if (repairs.get(key) !== token) return;
      if (delay === 0.7) repairs.delete(key);
      if (enabled && roundness && view.window()) ensureLive(view, delay === 0.7);
    });
  }
}

function transitionRadius(view, native) {
  if (!enabled || !roundness || !Number.isFinite(native)) return native;
  const key = view.hash();
  for (const fade of fades.values()) {
    if (fade.owner === key && fade.clips.length) return Math.max(native, fade.clips[0].radius);
  }
  return native;
}

// While a large preview is visible, restore its normal corners but keep
// the icon size and owner. Scaling alone may not cause another layout.
function pauseFade(image, id, fade, retry) {
  for (const clip of fade.clips) clearClip(clip);
  fade.clips = [];
  restoreEffects(fade);
  const outline = active.get(fade.owner)?.outline;
  if (outline?.clips.length) clipArtwork(outline, []);
  if (retry || fade.checking) return;
  fade.checking = true;
  for (const delay of [0.06, 0.15, 0.28, 0.48]) {
    after(delay, () => {
      if (fades.get(id) !== fade) return;
      if (delay === 0.48) fade.checking = false;
      if (!fade.clips.length) shapeFade(image, true);
    });
  }
}

function shapeFade(image, retry = false) {
  const id = image.hash();
  try {
    if (!enabled || !roundness || !image.window()) return releaseFade(id, true);
    let owner = iconOwner(image);
    if (!owner && image.respondsToSelector_("iconView")) {
      const candidate = image.iconView();
      if (candidate && iconClass && candidate.isKindOfClass_(iconClass)) owner = candidate;
    }
    if (!owner || !eligible(owner)) {
      trace("fade-skip", owner ? "excluded" : "missing icon owner");
      return releaseFade(id);
    }
    const key = owner.hash();
    if (fades.get(id)?.owner !== key) releaseFade(id);
    let fade = fades.get(id);
    if (!fade) {
      if (!active.has(key)) ensureLive(owner);
      const side = active.get(key)?.side;
      if (!side) return;
      fade = { owner: key, side, image, transient: true, clips: [], effects: [] };
      fades.set(id, fade);
    }
    const bounds = image.bounds();
    const [, , width, height] = bounds;
    if (!(width > 0 && height > 0) || Math.abs(width - height) > 1 || width > fade.side * 1.5) {
      trace("fade-pause", "local " + Math.round(width) + "x" + Math.round(height));
      return pauseFade(image, id, fade, retry);
    }
    // A scaled icon still has a square local coordinate system. Keep its
    // radius in those units while it grows, but exclude large app previews.
    let rendered = width;
    if (image.respondsToSelector_("convertRect:toView:")) {
      const win = image.window();
      const [, , w, h] = image.convertRect_toView_(bounds, win);
      rendered = Math.max(w, h);
      const limit = Math.min(fade.side * 3, win.bounds ? win.bounds()[2] * 0.6 : 192);
      if (!(w > 0 && h > 0) || rendered > limit || Math.abs(w-h) > rendered * 0.15) {
        trace("fade-pause", "screen " + Math.round(w) + "x" + Math.round(h));
        return pauseFade(image, id, fade, retry);
      }
    }
    trace("fade-clip", "local=" + Math.round(width) + " screen=" + Math.round(rendered));
    const starting = !fade.clips.length;
    clipArtwork(fade, [image]);
    if (starting) {
      const live = active.get(key);
      if (live?.outline && !live.outline.clips.length) updateWrapper(live);
    }
    // Avoid walking the view and layer trees on every animation frame.
    if (starting || ((hideShadow || reduceRim) && Date.now() - fade.lastCheck >= 100)) {
      fade.lastCheck = Date.now();
      updateEffects(fade);
    }
  } catch (error) { report(error); }
}

observe("SBIconView", "setCrossfadeCornerRadius:", (view, orig, radius) => {
  orig(transitionRadius(view, radius));
});
observe("SBIconView", "iconImageSnapshot", (view, orig) => {
  repairs.delete(view.hash());
  traceIcon("snapshot", view);
  const result = orig();
  if (enabled && roundness) handoff(view);
  return result;
});
observe("SBIconView", "cleanupAfterCrossfade", (view, orig) => {
  orig();
  traceIcon("cleanup", view);
  releaseOwner(view.hash());
  handoff(view, true);
});
// An icon-sized temporary image can be attached without a crossfade
// container. Scope the fallback to a direct child of an active app icon.
if (imageClass) {
  observe("SBIconImageView", "didMoveToWindow", (image, orig) => {
    orig();
    if (!enabled || !roundness) return;
    try {
      if (!image.window()) return releaseFade(image.hash(), true);
      const owner = image.superview();
      if (!owner || !iconClass || !owner.isKindOfClass_(iconClass)) return;
      const live = active.get(owner.hash());
      if (!live?.side || isFolder(owner, owner.icon())) return;
      if (image.isEqual_(artwork(owner))) {
        releaseFade(image.hash());
        handoff(owner);
      } else if (image.bounds()[2] >= live.side * 0.8) {
        trace("temporary", "additional icon image");
        shapeFade(image);
      }
    } catch (error) { report(error); }
  });
}
if (cls("SBIconImageCrossfadeView")) {
  for (const method of ["didMoveToWindow", "layoutSubviews"]) {
    observe("SBIconImageCrossfadeView", method, (image, orig) => {
      orig();
      shapeFade(image);
    });
  }
}
observe("SBIconView", "didMoveToWindow", (view, orig) => {
  orig();
  if (view.window()) ensureLive(view);
  enqueue(view);
});
observe("SBIconView", "_updateIconImageViewAnimated:", (view, orig, animated) => {
  orig(animated);
  if (animated) traceIcon("animated", view);
  if (animated && active.has(view.hash())) handoff(view);
  else if (active.has(view.hash())) ensureLive(view);
  enqueue(view);
});
if (folderImageClass) {
  observe("SBFolderIconImageView", "didMoveToWindow", (image, orig) => {
    orig();
    if (image.window()) queueFolder(image);
  });
  observe("SBFolderIconImageView", "layoutSubviews", (image, orig) => {
    orig();
    queueFolder(image);
  });
}
onSwitch(on => { enabled = on; refresh(true); });
onPrefs(() => refresh(false));
refresh(true);
