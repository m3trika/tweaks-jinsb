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
  let resolving = false, geometryDepth = 0;
  let diagnostics = false, started = 0, lines = 0;
  const seen = new Map(), callbacks = [];

  function trace(event, detail) {
    if (!diagnostics || lines >= 60) return;
    const ms = Date.now() - started;
    const previous = seen.get(event);
    if (previous && (previous.detail === detail || ms - previous.ms < 150)) return;
    seen.set(event, { ms, detail });
    lines++;
    log("[IO] +" + ms + "ms " + event + " " + detail);
  }

  function observe(type, method, handler) {
    const ok = hook(type, method, handler);
    callbacks.push(type + "." + method + (ok ? "=yes" : "=no"));
    return ok;
  }

  function typeOfView(view) {
    const type = String(view.class());
    return /^(?:_?SB|_?UI|MT|CA)[A-Za-z0-9_]{0,80}$/.test(type) ? type : "other";
  }

  function describe(view) {
    const [, , w, h] = view.bounds();
    const [x, y] = view.center();
    return typeOfView(view) + "@" + Math.round(x) + "," + Math.round(y)
      + "/" + Math.round(w) + "x" + Math.round(h) + (view.clipsToBounds() ? " clip" : "");
  }

  let lastInspection = -Infinity;
  function logLayout() {
    if (!diagnostics || lines >= 60 || Date.now() - lastInspection < 500) return;
    lastInspection = Date.now();
    try {
      const summary = Array.from(roots.values()).slice(0, 5).map(describe);
      trace("layout", "offset=" + offset + " parts=" + parts.size + " hosts=" + roots.size + " roots=" + summary.join(" "));
      const main = Array.from(parts.values()).find(v => v.isKindOfClass_(container));
      if (!main) return;
      const chain = [];
      for (let v = main; v && chain.length < 5; v = v.superview()) {
        chain.push(describe(v));
        if (/Window/.test(typeOfView(v))) break;
      }
      trace("parents", chain.join(" > "));
      const parent = main.superview();
      if (parent) trace("siblings", parent.subviews().slice(0, 8).map(describe).join(" "));
      if (!seen.has("layers") && main.layer().respondsToSelector_("sublayers")) {
        const layers = main.layer().sublayers() || [];
        trace("layers", layers.slice(0, 8).map(l => typeOfView(l) + "/" +
          l.bounds().slice(2).map(Math.round).join("x")).join(" "));
      }
    } catch (error) { trace("layout", "geometry unavailable"); }
  }
  const marker = "m3trikaIslandCenterV2";
  const oldMarker = "m3trikaIslandOffsetV1";
  const updating = new Set();
  let enabled = true, offset = 0, warned = false, waiting = false;

  function report(error) {
    if (warned) return;
    warned = true;
    log("Island Offset skipped an unsupported layout.");
    trace("error", "layout callback failed");
  }

  function portrait(win) {
    const scene = win.windowScene();
    const orientation = scene && scene.respondsToSelector_("interfaceOrientation") && scene.interfaceOrientation();
    if (orientation) return orientation === 1;
    const [, , width, height] = win.bounds();
    return width > 0 && height > width;
  }

  // Some layouts leave a small, unlabelled decorative pill alongside the
  // content. Only accept inert views in the Island's own view hierarchy.
  // Never hide anything or move a control, privacy indicator or whole window.
  function stationaryPill(view, win) {
    const type = typeOfView(view);
    if (!["UIView", "MTMaterialView", "_SBGainMapView"].includes(type)) return false;
    if (!view.respondsToSelector_("convertRect:toView:") || view.isUserInteractionEnabled()
        || view.subviews().length || view.isAccessibilityElement()) return false;
    const [x, y, w, h] = view.convertRect_toView_(view.bounds(), win);
    const screenWidth = win.bounds()[2];
    if (![x, y, w, h, screenWidth].every(Number.isFinite) || screenWidth < 250
        || h < 20 || h > 50 || w < 60 || w > screenWidth * 0.4 || w/h < 1.8 || w/h > 4.5
        || Math.abs(x + w/2 - screenWidth/2) > 5) return false;
    if (type === "UIView" && view.layer().cornerRadius() < h * 0.4) return false;
    // A previous pass might have moved either this view or an ancestor.
    // Always classify the original position, so successive scans agree.
    if (y >= -2 && y <= 20) return true;
    for (let node = view; node && !node.isEqual_(win); node = node.superview()) {
      const last = node.layer().valueForKey_(marker);
      if (pair(last)) {
        const top = y - (last[1] - last[0]);
        return top >= -2 && top <= 20;
      }
    }
    return false;
  }

  function includeBackdrop(main, win, root, next) {
    const parent = root.superview();
    if (!parent || parent.isEqual_(win) || !/^(?:SBFTouchPassThroughView|_?SBSystemAperture.*View)$/.test(typeOfView(parent))) return;
    for (const sibling of parent.subviews()) {
      if (sibling.isEqual_(root) || sibling.isEqual_(main)) continue;
      if (stationaryPill(sibling, win)) {
        if (pair(sibling.layer().valueForKey_(marker))) roots.set(sibling.hash(), sibling);
        if (next) {
          next.set(sibling.hash(), sibling);
          trace("backdrop", typeOfView(sibling) + " follows content");
        }
      }
    }
  }

  // The device log shows three nested pass-through views. The innermost
  // contains only the controls. Gain maps and curtains live on other branches.
  // Choose the full-size host directly under the dedicated Island window.
  function apertureHost(part, win) {
    if (!win.respondsToSelector_ || !win.respondsToSelector_("class")
        || typeOfView(win) !== "SBSystemApertureWindow") return null;
    const chain = [];
    for (let node = part.superview(); node && chain.length < 16; node = node.superview()) {
      if (node.isEqual_(win)) {
        const host = chain[chain.length - 1];
        if (!host || typeOfView(host) !== "SBFTouchPassThroughView") return null;
        const bounds = host.bounds(), screen = win.bounds();
        if (Math.abs(bounds[2] - screen[2]) > 1 || Math.abs(bounds[3] - screen[3]) > 1) return null;
        if (host.subviews().some(v => /StatusBar|Keyboard/.test(typeOfView(v)))) return null;
        // A running 0.4 installation may have left the inner host shifted.
        for (const ancestor of chain) {
          if (!roots.has(ancestor.hash()) && pair(ancestor.layer().valueForKey_(marker))) {
            roots.set(ancestor.hash(), ancestor);
          }
        }
        return host;
      }
      if (/Window|StatusBar|Keyboard/.test(typeOfView(node))) break;
      chain.push(node);
    }
    return null;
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
          || (islandHost && (String(v.class()) === "MTMaterialView" || stationaryPill(v, win))))) break;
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
        const host = apertureHost(part, win);
        const root = host || rootFor(part, win);
        if (!primary && !host && part.bounds().slice(2).some(d => d <= 0)) continue;
        if (primary && !host) includeBackdrop(part, win, root, enabled && offset && portraitMode ? next : null);
        if (portraitMode) attached.push({ part, root });
        // Collect previous-version markers even when the slider starts at zero.
        if (!roots.has(root.hash())) roots.set(root.hash(), root);
      }
      if (enabled && offset && content) {
        for (const { part, root } of attached) {
          next.set(root.hash(), root);
          members.set(part.hash(), root);
        }
        // Resolve descendants to the final host, including their layout callbacks.
        for (const [key, root] of members) {
          let outer = root;
          for (let p = root.superview(); p; p = p.superview()) {
            if (next.has(p.hash())) outer = p;
          }
          members.set(key, outer);
        }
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
      logLayout();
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
    const debug = enabled && Boolean(pref("diagnostics"));
    if (debug && !diagnostics) {
      started = Date.now();
      lastInspection = -Infinity;
      lines = 0;
      seen.clear();
      diagnostics = true;
      trace("0.5.0", callbacks.join(" "));
    }
    diagnostics = debug;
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
    if (!enabled || !offset || resolving || updating.size || geometryDepth) return;
    const key = view.hash();
    const root = members.get(key);
    if (!root) {
      remember(view);
      reconcile();
    } else if (roots.has(root.hash())) {
      const win = view.window();
      if (!win || !portrait(win)) reconcile();
      else {
        place(root, offset);
        if (diagnostics && lines < 60 && Date.now() - started - (seen.get("resize")?.ms ?? -Infinity) >= 150) {
          try { trace("resize", describe(view)); } catch (error) { trace("resize", "geometry unavailable"); }
        }
      }
    }
  }

  let observing = true;
  for (const type of [name, ...companions]) {
    const ok = observe(type, "didMoveToWindow", (view, orig) => {
      orig();
      if (!enabled) return;
      remember(view);
      reconcile();
    });
    if (!ok) observing = false;
    observe(type, "layoutSubviews", (view, orig) => { orig(); laidOut(view); });
  }
  for (const selector of ["setFrame:", "setCenter:"]) {
    observe(name, selector, (view, orig, value) => {
      // setFrame can trigger setCenter and layout while bounds are only
      // partially updated. Correct the completed geometry exactly once.
      geometryDepth++;
      try { orig(value); }
      finally { geometryDepth--; }
      if (!geometryDepth && roots.has(view.hash())) laidOut(view);
    });
  }
  every(1, () => { if (enabled && offset) reconcile(); });
  if (!observing) every(30, () => { if (enabled && offset) discover(); });
  onPrefs(() => refresh(false));
  onSwitch(on => { enabled = on; refresh(on); });
  refresh(true);
})();
