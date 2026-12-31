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
let warned = false;

function report() {
  if (warned) return;
  warned = true;
  log("Round Icons skipped an unsupported view.");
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
  } catch { report(); }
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
  const entry = active.get(key);
  if (!enabled || !roundness || !eligible(view)) return restore(key);
  if (!preview && entry && entry.preview) preview = entry.preview;
  if (preview && !view.isEqual_(iconOwner(preview))) preview = null;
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
      group = { view, image, preview, clips: [] };
      active.set(key, group);
    }
    if (preview) group.preview = preview;
    const background = folderBackground(image);
    const targets = [image];
    if (background && !background.isEqual_(image) && !background.isEqual_(view)) targets.push(background);
    clipFolder(group, targets);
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
  const maxRadius = Math.min(width, height) / 2;
  const nativeRadius = roundness < 1 && view.respondsToSelector_("iconImageCornerRadius")
    ? Math.max(0, Math.min(maxRadius, view.iconImageCornerRadius())) : 0;
  mask.setFrame_([x, y, width, height]);
  mask.layer().setCornerRadius_(nativeRadius + (maxRadius - nativeRadius) * roundness);
  if (!previous || !mask.isEqual_(previous.mask)) {
    whenGone(image, "setMaskView:", 0);
    image.setMaskView_(mask);
    active.set(key, { view, image, mask });
  }
}

// Wait until the icon has its final bounds and combine duplicate updates.
function enqueue(view, preview) {
  if (!enabled || roundness === 0) return;
  const key = view.hash();
  if (!pending.has(key) || preview) pending.set(key, { view, preview });
  if (scheduled) return;
  scheduled = true;
  after(0.1, () => {
    scheduled = false;
    const batch = Array.from(pending.values());
    pending.clear();
    for (const { view, preview } of batch) {
      try { update(view, preview); } catch { report(); }
    }
  });
}

function refresh() {
  pending.clear();
  scheduled = false;
  const oldDock = dock, oldFolders = folders, oldRadius = roundness;
  dock = Boolean(pref("dock") ?? true);
  folders = Boolean(pref("folders") ?? true);
  const value = Number(pref("roundness") ?? 100);
  roundness = enabled ? (Number.isFinite(value) ? Math.min(100, Math.max(0, value)) / 100 : 1) : 0;
  if (!roundness) {
    for (const key of Array.from(active.keys())) {
      try { restore(key); } catch { report(); }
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
  hook("SBFolderIconImageView", "didMoveToWindow", (image, orig) => {
    orig();
    if (image.window()) queueFolder(image);
  });
  hook("SBFolderIconImageView", "layoutSubviews", (image, orig) => {
    orig();
    queueFolder(image);
  });
}
onSwitch(on => { enabled = on; refresh(); });
onPrefs(refresh);
refresh();
