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
let enabled = true, dock = true, folders = true, roundness = 1, scheduled = false;
let hideShadow = false, reduceRim = false, trim = 0, stopRenewal = null;
let warned = false;

function report(error) {
  if (warned) return;
  warned = true;
  log("Round Icons skipped an unsupported view: " + String(error));
}

function folderOwner(image) {
  if (!iconClass || !image) return null;
  for (let parent = image.superview(); parent; parent = parent.superview()) {
    if (parent.isKindOfClass_(iconClass)) return parent;
  }
  return null;
}

// A folder image can be nested below a wrapper or have a separate background.
// The regular icon image getter may return a different image in that hierarchy.
function queueFolder(image, background) {
  if (!enabled || !folders || !roundness) return;
  try {
    const owner = folderOwner(image);
    if (owner) enqueue(owner, image, background);
  } catch (error) { report(error); }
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

function updateEffects(entry) {
  if (!hideShadow && !reduceRim) return restoreEffects(entry);
  const targets = [];
  function add(layer, property, key) {
    if (!targets.some(t => t.key === key && t.layer.isEqual_(layer))) {
      targets.push({ layer, property, key });
    }
  }
  const { view, image, background } = entry;
  const hosts = [view, image];
  if (view.respondsToSelector_("contentContainerView")) hosts.push(view.contentContainerView());
  if (background) hosts.push(background);
  const layers = hosts.filter(Boolean).map(host => host.layer());
  function decoration(layer, key) {
    if (!layers.some(l => l.isEqual_(layer))) add(layer, "opacity", key);
  }
  for (const host of hosts) {
    if (!host) continue;
    const layer = host.layer();
    if (hideShadow && layer.shadowOpacity() > 0) add(layer, "shadowOpacity", shadowKey);
    if (reduceRim) {
      if ((host === image || host === background) && layer.borderWidth() > 0) {
        add(layer, "borderWidth", rimKey);
      }
      // Some decorations are standalone layers without a UIView.
      for (const child of layer.sublayers() || []) {
        const name = String(child.name() || child.class());
        if (rimDecoration(name)) decoration(child, rimKey);
      }
    }
    const named = [];
    if (hideShadow) {
      for (const selector of ["shadowView", "shadowImageView"]) {
        if (host.respondsToSelector_(selector)) named.push(host.call(selector));
      }
    }
    for (const child of host.subviews()) {
      const name = String(child.class());
      if (/Badge|Label/.test(name) || child.isEqual_(image)) continue;
      if (reduceRim && rimDecoration(name)) decoration(child.layer(), rimKey);
      if (hideShadow && (/Shadow(Image)?View$/.test(name) || named.some(v => v && child.isEqual_(v)))) {
        decoration(child.layer(), shadowKey);
      }
    }
  }
  for (const old of entry.effects) {
    if (!targets.some(t => t.key === old.key && t.layer.isEqual_(old.layer))) {
      old.layer.removeAnimationForKey_(old.key);
    }
  }
  entry.effects = targets;
  for (const target of targets) suppress(target);
}

// Do not replace SpringBoard's own mask on folder artwork. An additional
// rounded clip works with it and also covers a separately drawn background.
function clearClip(clip) {
  const { target, original, radius, clipped } = clip;
  const layer = target.layer();
  if (layer.cornerRadius() === radius) layer.setCornerRadius_(original);
  if (!clipped && target.clipsToBounds()) target.setClipsToBounds_(false);
}

function clipFolder(entry, targets) {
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
      if (!clip.clipped) whenGone(target, "setClipsToBounds:", 0);
    } else if (current !== clip.radius) {
      clip.original = current;
    }
    const max = Math.min(width, height) / 2;
    const base = Math.min(max, clip.original);
    clip.radius = base + (max - base) * roundness;
    if (current !== clip.radius) layer.setCornerRadius_(clip.radius);
    if (!target.clipsToBounds()) target.setClipsToBounds_(true);
  }
}

function restore(key) {
  const entry = active.get(key);
  if (!entry) return;
  restoreEffects(entry);
  if (entry.clips) {
    for (const clip of entry.clips) clearClip(clip);
    active.delete(key);
    return;
  }
  const current = entry.image.maskView();
  if (current && current.isEqual_(entry.mask)) entry.image.setMaskView_(null);
  active.delete(key);
}

function update(view, preview, background) {
  const key = view.hash();
  const entry = active.get(key);
  if (!enabled || !roundness || !eligible(view)) return restore(key);
  if (!preview && entry && entry.preview) preview = entry.preview;
  if (preview && !view.isEqual_(folderOwner(preview))) preview = null;
  const image = preview || artwork(view);
  if (entry && (!image || !entry.image.isEqual_(image))) restore(key);
  if (!image) return;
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
    if (background === undefined) {
      background = image.respondsToSelector_("backgroundView") ? image.backgroundView() : group.background;
    }
    group.background = background;
    const targets = [image];
    if (background && !background.isEqual_(image) && !background.isEqual_(view)) targets.push(background);
    clipFolder(group, targets);
    updateEffects(group);
    return;
  }
  const [x, y, width, height] = image.bounds();
  if (!(width > 0 && height > 0) || Math.abs(width - height) > 1) {
    restore(key);
    return;
  }
  let mask = image.maskView();
  const previous = active.get(key);
  if (mask && (!previous || !mask.isEqual_(previous.mask))) {
    restore(key); // a different customization owns this mask
    return;
  }
  if (!mask) {
    if (image.layer().mask()) return restore(key);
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
  mask.layer().setCornerRadius_(nativeRadius + (maxRadius - nativeRadius) * roundness);
  if (!previous || !mask.isEqual_(previous.mask)) {
    if (previous) restoreEffects(previous);
    whenGone(image, "setMaskView:", 0);
    image.setMaskView_(mask);
    active.set(key, { view, image, mask, effects: [] });
  }
  updateEffects(active.get(key));
}

// Wait until the icon has its final bounds and combine duplicate updates.
function enqueue(view, preview, background) {
  if (!enabled || roundness === 0) return;
  const key = view.hash();
  const prior = pending.get(key);
  if (!prior || (preview && (background !== undefined || !preview.isEqual_(prior.preview)))) {
    pending.set(key, { view, preview, background });
  }
  if (scheduled) return;
  scheduled = true;
  after(0.1, () => {
    scheduled = false;
    const batch = Array.from(pending.values());
    pending.clear();
    for (const { view, preview, background } of batch) {
      try { update(view, preview, background); } catch (error) { report(error); }
    }
  });
}

function refresh() {
  pending.clear();
  scheduled = false;
  const oldDock = dock, oldFolders = folders, oldRadius = roundness;
  dock = Boolean(pref("dock"));
  folders = Boolean(pref("folders") ?? true);
  roundness = enabled ? Math.min(100, Math.max(0, Number(pref("roundness")))) / 100 : 0;
  hideShadow = roundness > 0 && Boolean(pref("hideShadow"));
  reduceRim = roundness > 0 && Boolean(pref("reduceRim"));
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
  if (active.size && oldRadius && dock === oldDock && folders === oldFolders) return;
  // A single views() result is capped. Include the children of each icon list.
  for (const view of views("SBIconView")) enqueue(view);
  if (folders && folderImageClass) {
    for (const preview of views("SBFolderIconImageView")) queueFolder(preview);
  }
  if (iconClass) {
    for (const list of views("SBIconListView")) {
      for (const child of list.subviews()) {
        if (child.isKindOfClass_(iconClass)) enqueue(child);
      }
    }
  }
}

hook("SBIconView", "didMoveToWindow", (view, orig) => { orig(); enqueue(view); });
hook("SBIconView", "_updateIconImageViewAnimated:", (view, orig, animated) => {
  orig(animated);
  enqueue(view);
});
if (folderImageClass) {
  hook("SBFolderIconImageView", "setBackgroundView:", (image, orig, background) => {
    orig(background);
    queueFolder(image, background);
  });
  hook("SBFolderIconImageView", "layoutSubviews", (image, orig) => {
    orig();
    queueFolder(image);
  });
}
onSwitch(on => { enabled = on; refresh(); });
onPrefs(refresh);
refresh();
