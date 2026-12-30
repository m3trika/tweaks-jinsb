// Island Offset moves the existing UIKit container, including its interactive content.
// It never changes the device model, display cutout, status bar or safe-area insets.
(() => {
  const name = "SBSystemApertureContainerView";
  if (!String(device.model).startsWith("iPhone") || device.duo) {
    log("Island Offset requires a standard iPhone display.");
    return;
  }
  const container = cls(name);
  if (!container) {
    log("No supported Dynamic Island container. Island Offset cannot create an Island.");
    return;
  }

  // These can be siblings of the content, or be hosted separately by iOS.
  const companions = ["_SBSystemApertureGainMapView", "_SBSystemApertureMagiciansCurtainView"]
    .filter(n => cls(n));
  const parts = new Map();
  const roots = new Map();
  const members = new Map();
  let resolving = false;
  const marker = "m3trikaIslandCenterV2";
  const oldMarker = "m3trikaIslandOffsetV1";
  const updating = new Set();
  let enabled = true, offset = 0, warned = false, waiting = false;

  function report(error) {
    if (warned) return;
    warned = true;
    log("Island Offset skipped an unsupported layout: " + String(error));
  }

  function portrait(win) {
    const scene = win.windowScene();
    const orientation = scene && scene.respondsToSelector_("interfaceOrientation") && scene.interfaceOrientation();
    if (orientation) return orientation === 1;
    const [, , width, height] = win.bounds();
    return width > 0 && height > width;
  }

  // Prefer one shared coordinate space for background, clip and controls.
  // Never move a window, the status bar or an arbitrary mixed-use parent.
  function rootFor(part, win) {
    let root = part;
    for (let parent = part.superview(); parent; parent = parent.superview()) {
      if (parent.isEqual_(win)) break;
      const type = String(parent.class());
      if (/Window|StatusBar|SpringBoardRoot|SceneRoot/.test(type)) break;
      if (parent.isKindOfClass_(container) || /^_?SBSystemAperture.*View$/.test(type)) {
        root = parent;
        continue;
      }
      if (type !== "SBFTouchPassThroughView" && type !== "UIView") break;
      const children = parent.subviews();
      const islandHost = type === "SBFTouchPassThroughView"
        && children.some(v => v.isKindOfClass_(container));
      if (!children.length || !children.every(v => v.isEqual_(root)
          || /^_?SBSystemAperture.*View$/.test(String(v.class()))
          || (islandHost && String(v.class()) === "MTMaterialView"))) break;
      // Do not climb a chain of generic full-screen wrappers.
      if (type === "UIView" && children.length === 1 && !parent.clipsToBounds()) break;
      root = parent;
    }
    return root;
  }

  function pair(value) {
    return Array.isArray(value) && value.length === 2 && value.every(Number.isFinite);
  }

  // Undo the previous version only when the transform still matches its last write.
  function migrate(view) {
    const layer = view.layer();
    const old = layer.valueForKey_(oldMarker);
    if (!pair(old)) return;
    const t = view.transform();
    if (Array.isArray(t) && t.length === 6 && t.every(Number.isFinite)
        && Math.abs(t[5] - old[1]) < 0.001) {
      view.setTransform_([...t.slice(0, 5), old[0]]);
    }
    layer.setValue_forKey_(null, oldMarker);
  }

  // Keep the offset out of the transform used by iOS for Island animations.
  // Compare top edges in untransformed coordinates. Expansion can change
  // center.y by the entire offset even when the native top never moved.
  function position(view, amount) {
    const center = view.center();
    if (!pair(center)) return;
    const [x, y] = center;
    const height = view.bounds()[3];
    if (!Number.isFinite(height) || height < 0) return;
    const top = y - height / 2;
    const layer = view.layer();
    const last = layer.valueForKey_(marker);
    if (!amount && !pair(last)) return;
    // Small relative moves near the shifted top already contain our offset.
    const shifted = pair(last) && Math.abs(top - last[1]) < Math.abs(top - last[0]);
    const baseline = shifted ? top - (last[1] - last[0]) : top;
    const target = baseline + amount;
    if (amount && shifted && last[1] === top && target === top) return;
    if (Math.abs(target - top) > 0.001) view.setCenter_([x, y + (target - top)]);
    layer.setValue_forKey_(amount ? [baseline, target] : null, marker);
  }

  function place(view, amount) {
    const key = view.hash();
    if (updating.has(key)) return;
    updating.add(key);
    try { position(view, amount); }
    catch (error) { report(error); }
    finally { updating.delete(key); }
  }

  function reconcile() {
    if (resolving) return;
    resolving = true;
    try {
      const next = new Map();
      const attached = [];
      let content = false;
      members.clear();
      for (const [key, part] of parts) {
        const win = part.window();
        if (!win) {
          parts.delete(key);
          continue;
        }
        const primary = part.isKindOfClass_(container);
        const portraitMode = portrait(win);
        if (primary && portraitMode) content = true;
        const root = rootFor(part, win);
        if (portraitMode) attached.push({ part, root });
        // Collect previous-version markers even when the slider starts at zero.
        if (!roots.has(root.hash())) roots.set(root.hash(), root);
      }
      if (enabled && offset && content) {
        for (const { part, root } of attached) {
          next.set(root.hash(), root);
          members.set(part.hash(), root);
        }
        // A nested part in an unrecognized wrapper can still share our root.
        for (const [key, root] of next) {
          for (let p = root.superview(); p; p = p.superview()) {
            if (next.has(p.hash())) { next.delete(key); break; }
          }
        }
        waiting = false;
      }
      // Restore old roots before applying the shift to a replacement parent.
      for (const [key, root] of roots) {
        if (!next.has(key)) place(root, 0);
      }
      roots.clear();
      for (const [key, root] of next) {
        roots.set(key, root);
        place(root, offset);
      }
    } catch (error) { report(error); }
    finally { resolving = false; }
  }

  function remember(view) {
    const key = view.hash();
    if (!parts.has(key)) {
      migrate(view);
      // v0.2 moved the content on its own. Undo that shift if moving a parent.
      if (view.layer().valueForKey_(marker)) roots.set(key, view);
    }
    parts.set(key, view);
  }

  function discover() {
    for (const type of [name, ...companions]) {
      for (const view of views(type)) remember(view);
    }
    reconcile();
    if (offset && !roots.size && !waiting) {
      log("Waiting for a portrait Dynamic Island view. Try an existing Live Activity.");
      waiting = true;
    }
  }

  function refresh(scan) {
    const oldOffset = offset;
    const requested = Number(pref("offsetY"));
    offset = Number.isFinite(requested) ? Math.min(96, Math.max(0, Math.round(requested))) : 0;
    if (enabled && (scan || (!oldOffset && offset))) discover();
    else reconcile();
    if (!enabled) parts.clear();
  }

  // Let native layout finish before applying a single shift to the outer host.
  // Geometry changes inside that host must not introduce another translation.
  function laidOut(view) {
    if (!enabled || !offset || resolving || updating.size) return;
    const key = view.hash();
    const root = members.get(key);
    if (!root) {
      remember(view);
      reconcile();
    } else if (roots.has(root.hash())) {
      const win = view.window();
      if (!win || !portrait(win)) reconcile();
      else place(root, offset);
    }
  }

  let observing = true;
  for (const type of [name, ...companions]) {
    const ok = hook(type, "didMoveToWindow", (view, orig) => {
      orig();
      if (!enabled) return;
      remember(view);
      reconcile();
    });
    if (!ok) observing = false;
    hook(type, "layoutSubviews", (view, orig) => { orig(); laidOut(view); });
  }
  for (const selector of ["setFrame:", "setCenter:"]) {
    hook(name, selector, (view, orig, value) => {
      orig(value);
      if (roots.has(view.hash())) laidOut(view);
    });
  }
  every(1, () => { if (enabled && offset) reconcile(); });
  if (!observing) every(30, () => { if (enabled && offset) discover(); });
  onPrefs(() => refresh(false));
  onSwitch(on => { enabled = on; refresh(on); });
  refresh(true);
})();
