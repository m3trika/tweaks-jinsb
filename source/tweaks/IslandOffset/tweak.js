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
  const marker = "m3trikaIslandOffsetV1";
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

  function position(view, amount) {
    const t = view.transform();
    if (!Array.isArray(t) || t.length !== 6 || !t.every(Number.isFinite)) return;
    // Keep the baseline on the layer so restarting the script cannot stack shifts.
    // If iOS has supplied a different translation, that is the new baseline.
    const layer = view.layer();
    const last = layer.valueForKey_(marker);
    const ours = Array.isArray(last) && last.length === 2 && last.every(Number.isFinite)
      && Math.abs(t[5] - last[1]) < 0.001;
    const baseline = ours ? last[0] : t[5];
    const y = baseline + amount;
    if (amount && ours && Math.abs(y - t[5]) < 0.001) return;
    if (!amount && !last) return;
    if (amount) layer.setValue_forKey_([baseline, y], marker);
    if (Math.abs(t[5] - y) >= 0.001) {
      // Preserve current scale, rotation, and horizontal translation.
      view.setTransform_([t[0], t[1], t[2], t[3], t[4], y]);
    }
    if (!amount) layer.setValue_forKey_(null, marker);
  }

  function update(view) {
    try {
      const key = view.hash();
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
  // Recheck attached containers after rotation or a system layout reset.
  // Avoid searching the full view tree on every tick.
  every(1, tick);
  if (!observing) every(30, () => { if (enabled && offset) discover(); });
  onPrefs(() => refresh(false));
  onSwitch(on => { enabled = on; refresh(on); });
  refresh(true);
})();
