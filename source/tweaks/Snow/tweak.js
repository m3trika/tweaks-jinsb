// Snow lives below the icon pages. Core Animation moves the flakes between updates.
const View = cls("UIView");
const ImageView = cls("UIImageView");
const Point = cls("NSValue");
const Animation = cls("CAKeyframeAnimation");
const white = cls("UIColor").whiteColor();
const crystal = cls("UIImage").systemImageNamed_("snowflake");
const fields = [];
let roots = [];
let lastSearch = 0;
let revision = 0;

function makeField() {
  const view = View.new();
  view.setUserInteractionEnabled_(false);
  view.setAccessibilityElementsHidden_(true);
  view.setClipsToBounds_(true);
  view.setAutoresizingMask_(2 | 16); // flexible width and height
  whenGone(view, "removeFromSuperview", 0);
  return { view, flakes: [], width: 0, height: 0, speed: 0 };
}

function addFlake(field, index) {
  const depth = Math.random();
  const detailed = crystal && index % 7 === 0;
  const size = detailed ? 10 + depth * 5 : 1.5 + depth * 3;
  const flake = detailed ? ImageView.new() : View.new();
  flake.setFrame_([0, -size, size, size]);
  const layer = flake.layer();
  if (detailed) {
    flake.setImage_(crystal);
    flake.setTintColor_(white);
  } else {
    flake.setBackgroundColor_(white);
    layer.setCornerRadius_(size / 2);
  }
  flake.setAlpha_(0.35 + depth * 0.65);
  // Spread the starting positions across the screen. Near flakes fall faster.
  const x = field.width * ((index * 0.618034 + Math.random() * 0.08) % 1);
  const sway = 6 + depth * 13;
  const phase = Math.random() * Math.PI * 2;
  const points = [];
  for (let i = 0; i <= 6; i++) {
    const dx = sway * Math.sin(phase + i * 1.7) + (i - 3) * 3;
    const y = -size + (field.height + 2 * size) * i / 6;
    points.push(Point.valueWithCGPoint_([x + dx, y]));
  }
  const fall = Animation.animationWithKeyPath_("position");
  fall.setValues_(points);
  fall.setCalculationMode_("cubic");
  const seconds = (field.height + 2 * size) / ((38 + depth * 52) * field.speed);
  fall.setDuration_(seconds);
  fall.setTimeOffset_(seconds * Math.random());
  fall.setRepeatCount_(1e9);
  field.view.addSubview_(flake);
  field.flakes.push(flake);
  layer.addAnimation_forKey_(fall, "snow.fall");
}

function trim(field, count) {
  while (field.flakes.length > count) {
    const flake = field.flakes.pop();
    flake.layer().removeAnimationForKey_("snow.fall");
    flake.removeFromSuperview();
  }
}

function detach(field) {
  field.view.removeFromSuperview();
  trim(field, 0);
}

function update(root, index) {
  const bounds = root.bounds();
  const width = bounds[2], height = bounds[3];
  if (width <= 0 || height <= 0) return;
  const field = fields[index] || (fields[index] = makeField());
  const speed = Math.min(200, Math.max(25, Number(pref("speed")) || 100)) / 100;
  const count = Math.min(64, Math.max(8, Math.round(Number(pref("density")) || 32)));
  const opacity = Math.min(100, Math.max(10, Number(pref("opacity")) || 75)) / 100;
  // UIKit may remove animations when the Home Screen leaves its window.
  const stopped = field.flakes.length && !field.flakes[0].layer().animationForKey_("snow.fall");
  if (stopped || field.width !== width || field.height !== height || field.speed !== speed) {
    trim(field, 0);
    field.width = width;
    field.height = height;
    field.speed = speed;
    field.view.setFrame_(bounds);
  }
  if (!field.view.superview()) {
    trim(field, 0);
    root.insertSubview_atIndex_(field.view, 0);
  }
  if (field.opacity !== opacity) {
    field.view.setAlpha_(opacity);
    field.opacity = opacity;
  }
  trim(field, count);
  while (field.flakes.length < count) addFlake(field, field.flakes.length);
}

function refresh() {
  // Reuse a single container per display. A full window search is expensive.
  const stale = Date.now() - lastSearch >= (roots.length ? 300000 : 30000);
  if (stale || roots.some(root => !root.window())) {
    const found = views("SBRootFolderView").filter(root => root.window());
    fields.forEach((field, i) => {
      if (!found[i] || !roots[i] || !found[i].isEqual_(roots[i])) detach(field);
    });
    roots = found;
    lastSearch = Date.now();
  }
  roots.forEach(update);
}

onSwitch(on => {
  revision++;
  if (on) refresh();
  else {
    fields.forEach(detach);
    roots = [];
    lastSearch = 0;
  }
});
onPrefs(() => {
  const current = ++revision;
  after(0.35, () => { if (current === revision) refresh(); });
});
every(5, refresh);
refresh();
