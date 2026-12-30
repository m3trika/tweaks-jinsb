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

  const tracked = new Map();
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

  function topLevel(view) {
    for (let parent = view.superview(); parent; parent = parent.superview()) {
      if (parent.isKindOfClass_(container)) return false;
    }
    return true;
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

  function update(view) {
    const key = view.hash();
    if (updating.has(key)) return;
    updating.add(key);
    try {
      if (!tracked.has(key)) migrate(view);
      const win = enabled && offset ? view.window() : null;
      if (!win || !topLevel(view)) {
        position(view, 0);
        tracked.delete(key);
        return;
      }
      tracked.set(key, view);
      waiting = false;
      position(view, portrait(win) ? offset : 0);
    } catch (error) { report(error); }
    finally { updating.delete(key); }
  }

  function tick() {
    for (const view of tracked.values()) update(view);
  }

  function discover() {
    for (const view of views(name)) update(view);
    if (offset && !tracked.size && !waiting) {
      log("Waiting for a Dynamic Island view. Try an existing Live Activity.");
      waiting = true;
    }
  }

  function refresh(scan) {
    const oldOffset = offset;
    const requested = Number(pref("offsetY"));
    offset = Number.isFinite(requested) ? Math.min(96, Math.max(0, Math.round(requested))) : 0;
    tick();
    if (enabled && (scan || (!oldOffset && offset))) discover();
  }

  const observing = hook(name, "didMoveToWindow", (view, orig) => {
    orig();
    update(view);
  });
  // Correct layout resets in the same pass, before the next screen refresh.
  // Keep the timer as a fallback for changes that bypass these callbacks.
  hook(name, "layoutSubviews", (view, orig) => {
    orig();
    if (enabled && offset) update(view);
  });
  for (const selector of ["setFrame:", "setCenter:"]) {
    hook(name, selector, (view, orig, value) => {
      orig(value);
      if (enabled && offset) update(view);
    });
  }
  every(1, tick);
  if (!observing) every(30, () => { if (enabled && offset) discover(); });
  onPrefs(() => refresh(false));
  onSwitch(on => { enabled = on; refresh(on); });
  refresh(true);
})();
