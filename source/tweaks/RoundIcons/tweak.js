// Round Icons for jinsb. Only mask the artwork, never the outer icon or its badge.
const View = cls("UIView");
const solid = cls("UIColor").blackColor();
const iconClass = cls("SBIconView");
const imageClass = cls("SBIconImageView");
const widgetClass = cls("SBWidgetIcon");
const folderClass = cls("SBFolderIcon");
const active = new Map();
const pending = new Map();
let enabled = true, dock = true, roundness = 1, scheduled = false;
let warned = false;

function report(error) {
  if (warned) return;
  warned = true;
  log("Round Icons skipped an unsupported view: " + String(error));
}

function eligible(view) {
  if (!view.window()) return false;
  const location = String(view.location());
  const inDock = location === "SBIconLocationDock" || location === "SBIconLocationFloatingDock";
  if (!(location.startsWith("SBIconLocationRoot") || (dock && inDock))) return false;
  const icon = view.icon();
  if (!icon || (widgetClass && icon.isKindOfClass_(widgetClass))) return false;
  if (folderClass && icon.isKindOfClass_(folderClass)) return false;
  return !view.respondsToSelector_("isFolderIcon") || !view.isFolderIcon();
}

function artwork(view) {
  for (const selector of ["iconImageView", "_iconImageView"]) {
    if (!view.respondsToSelector_(selector)) continue;
    const image = view.call(selector);
    if (image && !image.isEqual_(view)) return image;
  }
  if (!imageClass) return null;
  const hosts = [view];
  if (view.respondsToSelector_("contentContainerView")) hosts.push(view.contentContainerView());
  for (const host of hosts) {
    if (!host) continue;
    for (const child of host.subviews()) {
      if (child.isKindOfClass_(imageClass)) return child;
    }
  }
  return null;
}

function restore(key) {
  const entry = active.get(key);
  if (!entry) return;
  const current = entry.image.maskView();
  if (current && current.isEqual_(entry.mask)) entry.image.setMaskView_(null);
  active.delete(key);
}

function update(view) {
  const key = view.hash();
  const image = enabled && roundness > 0 && eligible(view) ? artwork(view) : null;
  const entry = active.get(key);
  if (entry && (!image || !entry.image.isEqual_(image))) restore(key);
  if (!image) return;
  const [x, y, width, height] = image.bounds();
  if (!(width > 0 && height > 0) || Math.abs(width - height) > 1) {
    restore(key);
    return;
  }
  let mask = image.maskView();
  const previous = active.get(key);
  if (mask && (!previous || !mask.isEqual_(previous.mask))) {
    active.delete(key); // a different customization owns this mask
    return;
  }
  if (!mask) {
    if (image.layer().mask()) return;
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
function enqueue(view) {
  if (!enabled || roundness === 0) return;
  pending.set(view.hash(), view);
  if (scheduled) return;
  scheduled = true;
  after(0.1, () => {
    scheduled = false;
    const batch = Array.from(pending.values());
    pending.clear();
    for (const icon of batch) {
      try { update(icon); } catch (error) { report(error); }
    }
  });
}

function refresh() {
  pending.clear();
  scheduled = false;
  const oldDock = dock, oldRadius = roundness;
  dock = Boolean(pref("dock"));
  roundness = enabled ? Math.min(100, Math.max(0, Number(pref("roundness")))) / 100 : 0;
  if (!roundness) {
    for (const key of Array.from(active.keys())) {
      try { restore(key); } catch (error) { report(error); }
    }
    return;
  }
  for (const entry of active.values()) enqueue(entry.view);
  if (active.size && oldRadius && dock === oldDock) return;
  // A single views() result is capped. Include the children of each icon list.
  for (const view of views("SBIconView")) enqueue(view);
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
onSwitch(on => { enabled = on; refresh(); });
onPrefs(refresh);
refresh();
