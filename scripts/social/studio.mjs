// An offline, frame-addressable compositor. All measurements below are either
// capture-space CSS pixels, or output pixels in the final 1080p / 4:5 master.
import { pacific } from "./horizon.mjs";
import { createRequire } from "node:module";
import { readFileSync, existsSync } from "node:fs";
import { mkdir, writeFile, rename, rm } from "node:fs/promises";
import { spawn } from "node:child_process";
import { once } from "node:events";
import assert from "node:assert/strict";
import {
  fps,
  seconds,
  captions,
  chapters,
  cuts,
  subtitleFile,
} from "./edit.mjs";
const { createCanvas, GlobalFonts, loadImage, Path2D } = createRequire(
  import.meta.url,
)("@napi-rs/canvas");

const args = process.argv.slice(2);
const arg = (name, d) =>
  args.includes(name) ? args[args.indexOf(name) + 1] : d;
const isFeed = args[0] === "feed";
assert(isFeed || args[0] === "wide", "Choose wide or feed");
const format = args[0],
  root = "artifacts/nine",
  pub = "docs/social",
  view = root + "/capture/" + format;
const { shots, dpr } = JSON.parse(readFileSync(view + "/shots.json"));
const W = isFeed ? 1080 : 1920,
  H = isFeed ? 1350 : 1080;
const thumb = args.includes("--cover");
const proof = args.includes("--proof");
const hideCaptions = args.includes("--clean");
const scale = Number(arg("--scale", 1)),
  outW = Math.round((W * scale) / 2) * 2,
  outH = Math.round((H * scale) / 2) * 2;
const canvas = createCanvas(outW, outH);
let c = canvas.getContext("2d");
c.scale(outW / W, outH / H);
c.imageSmoothingEnabled = true;
c.imageSmoothingQuality = "high";
const clamp = (t, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, t));
const lerp = (a, b, k) => a + (b - a) * k;
const cosine = (t) => 0.5 - 0.5 * Math.cos(Math.PI * clamp(t));
const soft = (t) => {
  t = clamp(t);
  return t * t * (3 - 2 * t);
};
const ease = (t) => {
  t = clamp(t);
  return t * t * t * (t * (t * 6 - 15) + 10);
};
const quick = (t) => 1 - (1 - clamp(t)) ** 4;
const between = (t, a, b, curve = soft) => curve((t - a) / (b - a));
const bump = (t, a, b, inTime = 0.25, outTime = 0.25) =>
  between(t, a, a + inTime) * (1 - between(t, b - outTime, b));
const PI = Math.PI,
  TAU = PI * 2;
const center = (b) => [b.x + b.w / 2, b.y + b.h / 2];
const inset = (b, x, y = x) => ({
  x: b.x + x,
  y: b.y + y,
  w: b.w - 2 * x,
  h: b.h - 2 * y,
});
function bounds(...boxes) {
  const x = Math.min(...boxes.map((b) => b.x)),
    y = Math.min(...boxes.map((b) => b.y));
  return {
    x,
    y,
    w: Math.max(...boxes.map((b) => b.x + b.w)) - x,
    h: Math.max(...boxes.map((b) => b.y + b.h)) - y,
  };
}
function track(t, keys) {
  const index = keys.findIndex((k) => k[0] > t);
  if (index < 0) return keys.at(-1).slice(1);
  if (index === 0) return keys[0].slice(1);
  const a = keys[index - 1],
    b = keys[index];
  const u = between(t, a[0], b[0], b.curve ?? cosine);
  return a.slice(1).map((value, i) => lerp(value, b[i + 1], u));
}
function rand(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
function line(points, color = "#fff", width = 1, ctx = c) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  for (let i = 0; i < points.length; i++) {
    const [x, y] = points[i];
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
}
function circle(x, y, r, fill, stroke, width = 1, ctx = c) {
  if (r <= 0) return;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.lineWidth = width;
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }
}
function rect({ x, y, w, h }, r = 0, fill, stroke, width = 1, ctx = c) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.lineWidth = width;
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }
}
function opacity(a, fn, ctx = c) {
  if (a <= 0) return;
  ctx.save();
  ctx.globalAlpha *= clamp(a);
  fn();
  ctx.restore();
}
function vignette(x, y, r, tint, end = "#0000", ctx = c) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, tint);
  g.addColorStop(1, end);
  return g;
}
function glow(x, y, r, color = "#ffffff44", ctx = c) {
  ctx.fillStyle = vignette(x, y, r, color, "#ffffff00", ctx);
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
}
function gradient(x1, y1, x2, y2, stops, ctx = c) {
  const g = ctx.createLinearGradient(x1, y1, x2, y2);
  for (const [offset, color] of stops) g.addColorStop(offset, color);
  return g;
}
for (const weight of [400, 500, 600, 700])
  assert(
    GlobalFonts.registerFromPath(
      root + "/type/Inter" + weight + ".ttf",
      "FP" + weight,
    ),
  );
assert(GlobalFonts.registerFromPath(root + "/type/Plex.ttf", "Plex"));
function font(size, weight = 500, tracking = -0.022) {
  c.font = size + "px " + (weight === "code" ? "Plex" : "FP" + weight);
  c.letterSpacing = tracking * size + "px";
  c.textBaseline = "alphabetic";
}
function text(
  str,
  x,
  y,
  size,
  weight = 500,
  color = "#fafafa",
  align = "left",
  tracking = -0.022,
) {
  font(size, weight, tracking);
  c.textAlign = align;
  c.fillStyle = color;
  c.fillText(str, x, y);
}
function width(str, size, weight = 500, tracking = -0.022) {
  font(size, weight, tracking);
  return c.measureText(str).width;
}
function balanced(str, maxWidth, size, w = 500, tracking = -0.022) {
  const value = str.replaceAll("\n", " ");
  if (width(value, size, w, tracking) < maxWidth) return [value];
  if (
    str.includes("\n") &&
    str.split("\n").every((s) => width(s, size, w, tracking) < maxWidth)
  )
    return str.split("\n");
  const tokens = value.split(" ");
  let best,
    score = Infinity;
  for (let i = 1; i < tokens.length; i++) {
    const choices = [tokens.slice(0, i).join(" "), tokens.slice(i).join(" ")];
    const [a, b] = choices.map((line) => width(line, size, w, tracking));
    const penalty =
      Math.abs(a - b) +
      (/ (and|the|to|in|a|an|or|their|that)$/i.test(choices[0]) ? 120 : 0) +
      Math.max(0, Math.max(a, b) - maxWidth) * 10;
    if (penalty < score) {
      score = penalty;
      best = choices;
    }
  }
  assert(
    best.every((line) => width(line, size, w, tracking) < maxWidth),
    "Caption too long " + value,
  );
  return best;
}
const fileCache = new Map();
async function image(path) {
  if (!fileCache.has(path)) {
    while (fileCache.size >= 7) fileCache.delete(fileCache.keys().next().value);
    fileCache.set(path, await loadImage(path));
  }
  return fileCache.get(path);
}
const mark = await loadImage(
  Buffer.from(
    readFileSync("src/mark.svg", "utf8").replace(
      'width="52" height="42"',
      'width="520" height="420"',
    ),
  ),
);
function signature(x, y, size = 25, align = "left") {
  const w = 0.074,
    s = "FLIGHTPATH",
    logo = size * 1.94,
    gap = size * 0.54;
  const span = logo + gap + width(s, size, 600, w);
  if (align === "center") x -= span / 2;
  c.drawImage(mark, x, y - logo * 0.404, logo, logo * 0.808);
  text(s, x + logo + gap, y + size * 0.365, size, 600, "#fff", "left", w);
}
function caption(t) {
  const entry = captions.find(([a, b]) => t >= a && t < b);
  if (!entry || hideCaptions) return;
  const [a, b, body] = entry;
  if (a > 4 && a < 8) return; // Set as full-size opening titles instead.
  const size = isFeed ? 48 : 53;
  const lines = balanced(body, W * (isFeed ? 0.904 : 0.84), size, 500, -0.028);
  const k = bump(t, a, b, 0.113, 0.113);
  const y = (isFeed ? H * 0.858 : H * 0.849) + 7 * (1 - k);
  opacity(k, () => {
    c.shadowColor = "#000";
    c.shadowBlur = 12;
    lines.forEach((s, i) =>
      text(
        s,
        W / 2,
        y + size * 0.34 + (i - (lines.length - 1) / 2) * size * 1.175,
        size,
        500,
        "#fafafa",
        "center",
        -0.028,
      ),
    );
  });
}
function chapter(t) {
  const offset = isFeed ? 66 : 109,
    cy = isFeed ? 103 : 82;
  const current = chapters.findLastIndex(([a]) => t >= a);
  const [a, label] = chapters[current],
    b = chapters[current + 1]?.[0] ?? 77.7;
  const k = bump(t, 8.48, 77.78, 0.53, 0.48);
  opacity(k, () => {
    signature(offset, cy, isFeed ? 25.5 : 24);
    opacity(bump(t, a, b, 0.44, 0.27), () => {
      text(
        label.toUpperCase(),
        W - offset,
        cy + 8 + 6 * (1 - between(t, a, a + 0.48)),
        isFeed ? 22 : 21,
        "code",
        "#c8c8c8",
        "right",
        0.085,
      );
    });
    const left = offset,
      right = W - left,
      y = H * (isFeed ? 0.94 : 0.942);
    line(
      [
        [left, y],
        [right, y],
      ],
      "#ffffff33",
      1.3,
    );
    const x = lerp(left, right, (t - 8.48) / (77.78 - 8.48));
    line(
      [
        [left, y],
        [x, y],
      ],
      "#fbfbfbbb",
      1.65,
    );
    for (const [a] of chapters.slice(2)) {
      const xi = lerp(left, right, (a - 8.48) / (77.78 - 8.48));
      line(
        [
          [xi, y - 4],
          [xi, y + 4],
        ],
        "#a0a0a0",
        1.4,
      );
    }
    circle(x, y, 3.8, "#fff");
    glow(x, y, 29, "#fff3");
  });
}

// Opening shot. Project the plume in the same camera as the rotating model.
// The marker follows the service module, without suggesting a precise leak site.
const seed = rand(59099);
const points = Array.from({ length: 1380 }, () => ({
  x: seed(),
  y: seed(),
  z: 0.5 + seed() * 0.85,
  m: seed() ** 6,
  f: seed() * 7,
}));
const streaks = Array.from({ length: 3480 }, () => ({
  u: seed(),
  v: seed(),
  t: seed(),
  s: seed(),
  grain: seed() ** 4,
}));
const fullIndex = (i) => String(i).padStart(4, "0");
async function plate(sequence, i) {
  const file = root + "/plate/" + sequence + "/" + fullIndex(i);
  if (!existsSync(file + ".png")) throw Error("Render the shot " + file);
  return {
    frame: await image(file + ".png"),
    loc: JSON.parse(readFileSync(file + ".json", "utf8")),
  };
}
function stars(t, alpha = 1) {
  c.fillStyle = "#020203";
  c.fillRect(0, 0, W, H);
  const veil = vignette(W * 0.68, H * 0.39, H * 0.77, "#151618", "#04040500");
  c.fillStyle = veil;
  c.fillRect(0, 0, W, H);
  c.save();
  c.fillStyle = "#fffffc";
  for (const p of points) {
    const x =
      ((p.x * W * 1.14 - W * 0.07 - (t - 4) * 17 * p.z + W * 1.14) %
        (W * 1.14)) -
      W * 0.044;
    const y = p.y * H * 1.07 - H * 0.035 + (t - 4) * 3.1 * p.z;
    const r = (0.62 + p.m * 1.43) * p.z * (isFeed ? 0.98 : 1);
    c.globalAlpha = clamp(
      (0.12 + 0.482 * p.m + 0.12 * Math.sin(p.f + t * 0.68)) * 0.76 * alpha,
    );
    c.fillRect(x, y, r, r);
    if (p.m > 0.92) glow(x, y, r * 3.1, "#fff4");
    c.fillStyle = "#fffffc";
  }
  c.restore();
}
function jet(time, loc, x, y, w, h) {
  const intensity = between(time, 1.53, 4.62);
  if (intensity <= 0) return;
  const [ax, ay, z] = loc.bay;
  const basis = ([u, v, depth]) => [
    (u - ax) * depth,
    (v - ay) * depth,
    depth - z,
  ];
  const back = basis(loc.aft),
    down = basis(loc.low),
    outside = basis(loc.rim);
  c.save();
  c.globalCompositeOperation = "screen";
  // Backlit particles have a bright core and a diffuse component. Project
  // both through the same perspective basis, so the haze moves with the bay.
  const m = Math.min(w / 1380, 1.3);
  const reach = clamp((time - 1.42) * 0.284);
  for (let i = 0; i < 17; i++) {
    const age = (i + 0.55) / 19,
      r = 0.04 + age * 10.6;
    if (age > reach) break;
    const u = 0.34 * r,
      v = 0.69 * r;
    const depth = z + u * back[2] + v * down[2] + r * outside[2];
    const px =
      x + ax * w + ((u * back[0] + v * down[0] + r * outside[0]) * w) / depth;
    const py =
      y + ay * h + ((u * back[1] + v * down[1] + r * outside[1]) * h) / depth;
    const radius = 12 * m + (r * 0.419 * w) / depth;
    c.globalAlpha =
      (intensity * between(reach - age, 0, 0.12) * Math.pow(1 - age, 2.44)) /
      Math.sqrt(i + 1);
    glow(px, py, radius, "#f7f9ff26");
  }
  for (let i = 0; i < streaks.length; i++) {
    const p = streaks[i];
    const az = p.u * TAU,
      swirl = Math.sqrt(p.v);
    const age = (time * (0.21 + 0.18 * p.s) + p.t) % 1;
    const r = 0.03 + age * (7.5 + 5.51 * p.s);
    if (age > (time - 1.42) * 0.284) continue;
    const u = (0.34 + 0.42 * swirl * Math.cos(az)) * r,
      v = (0.69 + 0.45 * swirl * Math.sin(az)) * r;
    const px = u * back[0] + v * down[0] + r * outside[0],
      py = u * back[1] + v * down[1] + r * outside[1];
    const depth = z + u * back[2] + v * down[2] + r * outside[2];
    const offx = (px * w) / depth,
      offy = (py * h) / depth;
    const X = x + ax * w + offx,
      Y = y + ay * h + offy;
    const a = clamp((1 - age) ** 1.63 * intensity * (0.094 + p.grain * 0.97));
    if (a < 0.009 || X < 0 || X > W || Y < 0 || Y > H) continue;
    c.globalAlpha = a;
    const pace = (0.026 + 0.123 * p.s) / r;
    line(
      [
        [X, Y],
        [X - offx * pace, Y - offy * pace],
      ],
      "#fafafa",
      m * (0.48 + p.grain * 1.23),
    );
  }
  c.restore();
}
function titleJump(
  label,
  x,
  y,
  size,
  weight,
  phase,
  align = "left",
  spacing = -0.063,
) {
  const k = quick(phase);
  c.save();
  c.beginPath();
  c.rect(0, y - size * 1.03, W, size * 1.26);
  c.clip();
  text(
    label,
    x,
    y + size * (1 - k) * 1.13,
    size,
    weight,
    "#f7f7f7",
    align,
    spacing,
  );
  c.restore();
}
function filmCover() {
  const x = isFeed ? W / 2 : W * 0.071;
  const align = isFeed ? "center" : "left",
    s = isFeed ? 137 : 150;
  const y = isFeed ? 229 : 333;
  const codeSize = isFeed ? 32 : 30;
  text(
    "APOLLO 13   /   1970",
    x,
    y - s * 0.96 - 13,
    codeSize,
    "code",
    "#d5d5d5",
    align,
    0.121,
  );
  text("Nine", x, y, s, 600, "#f7f7f7", align, -0.066);
  text("seconds.", x, y + s * 0.98, s, 600, "#f7f7f7", align, -0.066);
  if (isFeed) {
    signature(x, H * 0.844, 46, "center");
    text(
      "Exploring Microsoft GraphRAG",
      x,
      H * 0.923,
      44,
      400,
      "#d4d4d4",
      align,
      -0.024,
    );
  } else {
    text(
      "Exploring Microsoft GraphRAG",
      x + 5,
      H * 0.556,
      43,
      400,
      "#d4d4d4",
      align,
      -0.024,
    );
    signature(x, H * 0.838, 40);
  }
}
function titleOpening(t) {
  const x = isFeed ? W / 2 : W * 0.071;
  const align = isFeed ? "center" : "left",
    s = isFeed ? 118 : 140;
  const y = isFeed ? 224 : 337;
  const local = t < 4.19 ? 0 : t < 6.2 ? 1 : 2;
  const a = [-0.48, 4.15, 6.12][local],
    b = [4.24, 6.23, 8.31][local];
  opacity(1 - between(t, b - 0.29, b), () => {
    const p = (t - a) / 0.68;
    const strings = [
      ["Nine", "seconds."],
      ["“Venting", "something.”"],
      ["What was", "escaping?"],
    ][local];
    let size =
      local === 0 ? s : local === 1 ? (isFeed ? 109 : 117) : isFeed ? 112 : 129;
    titleJump(strings[0], x, y, size, 600, p, align);
    titleJump(strings[1], x, y + size * 1.004, size, 600, p - 0.105, align);
  });
  const tagline =
    t < 4.2
      ? "APOLLO 13   /   MICROSOFT GRAPHRAG"
      : "APOLLO 13   /   056:09:07";
  const barHeight = y - s - 24;
  const codeSize = isFeed ? 27 : 26;
  opacity(1 - bump(t, 3.98, 4.52, 0.22, 0.32), () => {
    text(tagline, x, barHeight, codeSize, "code", "#c6c6c6", align, 0.116);
  });
}
async function opening(t, cover = false) {
  const i = clamp(Math.round(t * fps), 0, 259);
  const { frame, loc } = await plate("orbit", i);
  stars(t);
  // The matched 3D camera move fills a different part of each frame.
  const k = between(t, 0, 8.35, cosine);
  const w = isFeed
    ? lerp(W * 1.215, W * 1.083, k)
    : lerp(W * 0.687, W * 0.614, k);
  const h = (w * frame.height) / frame.width;
  const x = (isFeed ? 0.5 : 0.704) * W - w * (0.489 - 0.018 * k);
  const y = (isFeed ? 0.519 : 0.423) * H - h * 0.48;
  const pulse = between(t, 0, 3.8) * 0.21;
  glow(x + w * 0.51, y + h * 0.38, w * 0.366, "#ffffff0c");
  c.drawImage(frame, x, y, w, h);
  jet(t, loc, x, y, w, h);
  // Grazing light over the top of the service module.
  const beam = {
    x: x + (loc.service[0] + 0.019) * w,
    y: y + (loc.service[1] - 0.108) * h,
  };
  opacity(0.17 + pulse, () => glow(beam.x, beam.y, w * 0.131, "#ffffff5d"));
  const mask = isFeed
    ? gradient(0, H * 0.05, 0, H * 0.95, [
        [0, "#0008"],
        [0.22, "#0000"],
        [0.66, "#0000"],
        [0.9, "#000d"],
      ])
    : gradient(0, 0, W * 0.6, 0, [
        [0, "#000a"],
        [0.55, "#0008"],
        [0.85, "#0000"],
      ]);
  c.fillStyle = mask;
  c.fillRect(0, 0, W, H);
  if (cover) filmCover();
  else {
    titleOpening(t);
    if (!isFeed) signature(W * 0.074, 83, 22.4);
    const clockX = isFeed ? W / 2 : W * 0.073;
    const clockY = isFeed ? H * 0.837 : H * 0.603;
    const k = bump(t, 4.26, 8.4, 0.51, 0.36);
    opacity(k, () => {
      const size = 23;
      const label = "A2239   /   AIR TO GROUND";
      text(
        label,
        clockX,
        clockY,
        size,
        "code",
        "#b7b7b7",
        isFeed ? "center" : "left",
        0.109,
      );
    });
  }
}

// Camera coordinates are in the live app's unscaled CSS pixel grid. The
// third number controls framing. The feed gets its own marks, not a crop.
const windowBox = isFeed
  ? { x: 38, y: 166, w: 1004, h: 855 }
  : { x: 76, y: 139, w: 1768, h: 669 };
const framing = {
  home: [
    [
      [8, 633, 423, 1315],
      [10.27, 602, 423, 1227],
      [11.74, 640, 38, 617],
      [12.61, 640, 38, 614],
    ],
    [
      [8, 403, 422, 816],
      [10.27, 333, 437, 716],
      [11.74, 581, 40, 288],
      [12.61, 581, 40, 285],
    ],
  ],
  timeline: [
    [
      [11.99, 647, 278, 1174],
      [12.88, 660, 277, 1138],
      [13.93, 868, 219, 609],
      [14.79, 877, 209, 589],
    ],
    [
      [11.99, 310, 322, 621],
      [12.68, 310, 321, 615],
      [13.93, 202, 242, 404],
      [14.79, 202, 239, 400],
    ],
  ],
  radio: [
    [
      [14.19, 531, 269, 999],
      [14.75, 522, 269, 984],
      [15.86, 316, 256, 587],
      [16.4, 316, 256, 587],
    ],
    [
      [14.19, 270, 248, 555],
      [15.77, 270, 238, 533],
      [16.4, 270, 238, 533],
    ],
  ],
  words: [
    [
      [16.2, 316, 256, 587],
      [16.94, 314, 285, 586],
      [17.885, 520, 362, 992],
      [18.38, 520, 362, 992],
    ],
    [
      [16.2, 270, 238, 533],
      [16.9, 270, 265, 545],
      [17.92, 270, 326, 538],
      [18.4, 270, 326, 538],
    ],
  ],
  crew: [
    [
      [18.14, 520, 362, 992],
      [19.1, 291, 581, 482],
      [20.7, 291, 582, 474],
      [21.67, 520, 510, 1005],
      [22.24, 520, 510, 1005],
    ],
    [
      [18.14, 270, 326, 538],
      [19.1, 270, 486, 537],
      [20.85, 270, 504, 522],
      [21.76, 270, 468, 538],
      [22.3, 270, 468, 538],
    ],
  ],
  calls: [
    [
      [21.86, 520, 510, 1005],
      [22.89, 432, 610, 827],
      [24.35, 432, 608, 822],
      [25.86, 433, 609, 831],
      [28.82, 433, 609, 818],
      [29.24, 433, 609, 818],
    ],
    [
      [21.86, 270, 468, 538],
      [22.98, 270, 532, 535],
      [24.7, 270, 536, 526],
      [28.75, 270, 538, 531],
      [29.3, 270, 538, 531],
    ],
  ],
  ask: [
    [
      [28.59, 433, 609, 818],
      [29.73, 356, 892, 704],
      [31.11, 324, 926, 575],
      [32.42, 324, 926, 574],
    ],
    [
      [28.59, 270, 315, 531],
      [29.85, 269, 832, 543],
      [31.2, 269, 846, 539],
      [32.41, 269, 846, 539],
    ],
  ],
  vent: [
    [
      [31.59, 641, 400, 1379],
      [32.66, 650, 395, 1370],
      [33.57, 785, 377, 846],
      [34.5, 829, 404, 911],
      [35.48, 818, 457, 922],
      [36.28, 980, 495, 714],
      [36.86, 980, 495, 714],
      [37.86, 216, 485, 587],
      [38.61, 216, 485, 587],
    ],
    [
      [31.59, 650, 421, 767],
      [32.53, 676, 412, 677],
      [33.46, 630, 411, 570],
      [34.98, 672, 422, 590],
      [35.48, 672, 431, 600],
      [36.28, 784, 492, 445],
      [36.72, 784, 492, 445],
      [37.82, 165, 523, 378],
      [38.61, 165, 523, 378],
    ],
  ],
  methods: [
    [
      [37.99, 526, 435, 1037],
      [38.62, 517, 438, 1002],
      [39.53, 363, 399, 635],
      [40.35, 363, 399, 635],
    ],
    [
      [37.99, 280, 412, 569],
      [39.53, 280, 410, 542],
      [40.35, 280, 410, 542],
    ],
  ],
  matrix: [
    [
      [39.69, 363, 244.78, 635],
      [39.86, 363, 244.78, 635],
      [40.72, 528, 420, 1028],
      [41.45, 528, 414, 1018],
      [43.76, 528, 416, 992],
      [45.06, 527, 384, 1009],
      [46.09, 527, 382, 1009],
      [46.93, 371, 345, 674],
      [47.68, 371, 345, 674],
    ],
    [
      [39.69, 280, 253.81, 542],
      [39.86, 280, 253.81, 542],
      [40.58, 280, 348, 554],
      [41.65, 280, 345, 548],
      [43.84, 280, 335, 542],
      [45.98, 280, 311, 564],
      [46.92, 280, 306, 538],
      [47.49, 280, 306, 538],
    ],
  ],
  oxygen: [
    [
      [47, 295.5, 303, 731],
      [48.52, 295.5, 299, 679],
      [49.94, 292, 414, 601],
      [51.41, 289, 441, 596],
      [53.12, 296, 465, 588],
      [56.21, 304, 465, 582],
      [57.69, 296, 462, 593],
    ],
    [
      [47, 295.5, 355, 629],
      [48.44, 295.5, 350, 607],
      [50.8, 295.5, 401, 590],
      [53.15, 295.5, 421, 568],
      [55.98, 295.5, 444, 559],
      [57.67, 295.5, 440, 575],
    ],
  ],
  query: [
    [
      [57.05, 188, 270, 500],
      [57.84, 184, 270, 465],
      [60.43, 183, 270, 448],
      [61.3, 183, 270, 448],
    ],
    [
      [57.05, 168, 239, 387],
      [58.05, 165, 238, 357],
      [60.47, 165, 245, 342],
      [61.3, 165, 245, 342],
    ],
  ],
  power: [
    [
      [60.56, 648, 408, 1349],
      [61.41, 759, 396, 1190],
      [62.19, 991, 327, 589],
      [63.12, 996, 325, 566],
      [64.12, 231, 354, 646],
      [65.4, 190, 387, 552],
      [66.11, 190, 387, 552],
    ],
    [
      [60.56, 565, 438, 1033],
      [61.33, 762, 410, 660],
      [62.28, 822, 355, 419],
      [63.06, 825, 355, 408],
      [64.08, 176, 352, 413],
      [65.45, 169, 415, 358],
      [66.04, 169, 415, 358],
    ],
  ],
  valves: [
    [
      [65.48, 528, 402, 797],
      [66.28, 528, 426, 690],
      [68.8, 528, 455, 657],
      [71.13, 528, 462, 655],
      [72.31, 528, 467, 700],
    ],
    [
      [65.48, 280, 423, 586],
      [66.63, 280, 419, 553],
      [70.7, 280, 441, 539],
      [72.3, 280, 441, 547],
    ],
  ],
  boat: [
    [
      [71.58, 528, 443, 832],
      [72.67, 528, 485, 751],
      [74.73, 528, 531, 657],
      [76.02, 528, 530, 652],
    ],
    [
      [71.58, 280, 473, 583],
      [72.56, 280, 493, 563],
      [74.57, 280, 510, 543],
      [76.02, 280, 516, 538],
    ],
  ],
  safe: [
    [
      [75.25, 648, 384, 1232],
      [76.19, 642, 385, 1197],
      [77.22, 438, 550, 795],
      [78.54, 447, 549, 782],
    ],
    [
      [75.25, 342, 424, 688],
      [76.08, 342, 431, 682],
      [77.28, 339, 534, 678],
      [78.51, 339, 546, 663],
    ],
  ],
};
// Keep matching controls fixed between views. The final phone capture
// has scrolled the panel by 223 CSS pixels.
const match = {
  radio: ["words", "shortcut"],
  words: ["crew", "next"],
  crew: ["calls", "next"],
  calls: ["ask", "crew"],
  methods: ["matrix", "expand"],
};
function camera(name, t) {
  let [x, y, w] = track(t, framing[name][Number(isFeed)]);
  if (match[name]) {
    const [next, anchor] = match[name];
    const keys = framing[next][Number(isFeed)];
    if (t >= keys[0][0]) {
      const a = shots[name].boxes[anchor],
        b = shots[next].boxes[anchor];
      [x, y, w] = track(t, keys);
      x += a.x - b.x;
      y += a.y - b.y;
    }
  }
  const r = windowBox,
    zoom = r.w / w;
  const X = r.x + r.w / 2 - x * zoom,
    Y = r.y + r.h / 2 - y * zoom;
  return {
    X,
    Y,
    zoom,
    p: ([a, b]) => [X + zoom * a, Y + zoom * b],
    box: ({ x, y, w, h }) => ({
      x: X + zoom * x,
      y: Y + zoom * y,
      w: w * zoom,
      h: h * zoom,
    }),
  };
}
const typing = [
  0, 0.07, 0.155, 0.224, 0.28, 0.357, 0.45, 0.51, 0.638, 0.73, 0.789, 0.888,
  0.946, 1.012, 1.066, 1.136, 1.211, 1.296, 1.385, 1.428, 1.539, 1.61, 1.69,
  1.79, 1.871, 1.926, 1.994, 2.079, 2.18, 2.23, 2.301, 2.377, 2.492, 2.6,
];
function pageName(name, t) {
  if (name !== "query") return name;
  const n = typing.findLastIndex((time) => time <= t - 57.566);
  return "type-" + Math.max(n, 0);
}
function paintShot(img, shot, camera, ctx = c) {
  const { X, Y, zoom } = camera;
  const { x, y, width, height } = shot.clip;
  // A source rect avoids scaling the whole backing bitmap on close-ups.
  const left = clamp((windowBox.x - X) / zoom - x - 3, 0, width - 1);
  const top = clamp((windowBox.y - Y) / zoom - y - 3, 0, height - 1);
  const right = clamp(
    (windowBox.x + windowBox.w - X) / zoom - x + 3,
    left + 1,
    width,
  );
  const bottom = clamp(
    (windowBox.y + windowBox.h - Y) / zoom - y + 3,
    top + 1,
    height,
  );
  ctx.drawImage(
    img,
    left * dpr,
    top * dpr,
    (right - left) * dpr,
    (bottom - top) * dpr,
    X + (x + left) * zoom,
    Y + (y + top) * zoom,
    (right - left) * zoom,
    (bottom - top) * zoom,
  );
}
function spotlight(boxes, amount, scale = 1) {
  if (amount <= 0) return;
  const win = windowBox;
  c.save();
  c.beginPath();
  c.rect(win.x - 1, win.y - 1, win.w + 2, win.h + 2);
  for (const b of boxes)
    c.roundRect(b.x, b.y, b.w, b.h, Math.max(4, scale * 7));
  c.fillStyle = "rgba(0,0,0," + clamp(amount) + ")";
  c.fill("evenodd");
  c.restore();
}
function underline(rectangles, k, alpha = 0.94) {
  if (k <= 0) return;
  const total = rectangles.reduce((s, b) => s + b.w, 0);
  let spent = 0;
  for (const r of rectangles) {
    const progress = clamp((total * k - spent) / r.w);
    spent += r.w;
    if (!progress) break;
    opacity(alpha, () => {
      const d = progress * r.w;
      c.fillStyle = "#ffffff19";
      c.fillRect(r.x, r.y - 1, d, r.h + 3);
      line(
        [
          [r.x, r.y + r.h + 3],
          [r.x + d, r.y + r.h + 3],
        ],
        "#fff",
        2.4,
      );
      if (progress < 0.97) glow(r.x + d, r.y + r.h + 2, 16, "#ffffffaa");
    });
  }
}
function mergeLines(rectangles) {
  const out = [];
  for (const r of rectangles) {
    const i = out.findIndex(
      (b) => Math.abs(b.y - r.y) < 3 && b.x + b.w > r.x - 4,
    );
    if (i >= 0) out[i] = bounds(out[i], r);
    else out.push({ ...r });
  }
  return out;
}

// Animate the graph with a clipped reveal from the answer. Preserve its
// positions, click paths, text labels and numbered sources exactly.
const graphNodes = {
  vent: [
    ["lovell", 1, 32.27],
    ["vent", 4, 33.4],
    ["tank1", 3, 34.96],
    ["tank2", 2, 35.69],
  ],
  power: [
    ["accident", 3, 60.89],
    ["cells", 1, 61.78],
    ["oxygen", 2, 62.58],
    ["abort", 4, 61.45],
    ["activation", 5, 62.52],
  ],
};

function revealGraph(name, t, img, meta, cam) {
  const vent = name === "vent";
  const paths = vent
    ? [
        ["R77", 32.32, 33.78],
        ["R76", 33.75, 35.18, true],
        ["R75", 35.2, 35.98, true],
      ]
    : [
        ["R79", 61.16, 62.15],
        ["R81", 62.08, 62.92],
        ["R87", 61.68, 62.83],
      ];
  const nodes = graphNodes[name];
  const finished = vent ? 36.22 : 63.06;
  if (t > finished + 0.17) {
    paintShot(img, meta, cam);
    return;
  }
  const { zoom: z, box, p } = cam,
    b = meta.boxes;
  const head = [];
  function drawPart(fn, k) {
    if (k <= 0) return;
    opacity(k, () => {
      c.beginPath();
      fn();
      c.clip();
      paintShot(img, meta, cam);
    });
  }
  for (const [id, a, end, backward] of paths) {
    const value = between(t, a, end, ease);
    if (value <= 0) continue;
    const curve = backward ? meta.paths[id].slice().reverse() : meta.paths[id];
    const m = Math.ceil((curve.length - 1) * value);
    const pts = curve.slice(0, m + 1).map(p);
    c.save();
    c.lineJoin = "round";
    c.lineCap = "round";
    line(pts, "#f8f8f8", z * (vent ? 3.04 : 2.79));
    c.restore();
    head.push([pts.at(-1), bump(t, a, end, 0.22, 0.11)]);
  }
  for (const [id, n, a] of nodes) {
    const glyph = box(b["node-" + id]),
      label = box(b["label-" + id]),
      ref = box(b["source-" + n]);
    const [x, y] = center(glyph),
      [rx, ry] = center(ref);
    const rate = between(t, a, a + 0.26);
    const r = Math.max(glyph.w, glyph.h) / 2;
    drawPart(() => c.arc(x, y, r + 3.75 * z, 0, TAU), rate);
    drawPart(
      () => {
        const q = inset(label, -5);
        c.rect(q.x, q.y, q.w, q.h);
      },
      between(t, a + 0.05, a + 0.32),
    );
    drawPart(
      () => {
        const k = inset(ref, -1);

        const dx = y - ry,
          dy = rx - x,
          v = Math.max(0.001, Math.hypot(dx, dy));
        const w = 2.35 * z;
        // Both shapes use the same winding. Otherwise their intersection
        // punches a slit in the number while its dashed connector appears.
        c.moveTo(rx + (w * dx) / v, ry + (w * dy) / v);
        c.lineTo(x + (w * dx) / v, y + (w * dy) / v);
        c.lineTo(x - (w * dx) / v, y - (w * dy) / v);
        c.lineTo(rx - (w * dx) / v, ry - (w * dy) / v);
        c.closePath();
        c.rect(k.x, k.y, k.w, k.h);
      },
      between(t, a + 0.18, a + 0.51),
    );
    opacity(0.78 * bump(t, a, a + 0.78, 0.18, 0.55), () => {
      circle(
        x,
        y,
        r + 3 * z + between(t, a, a + 0.78, quick) * 13 * z,
        null,
        "#ffffffa8",
        1.3,
      );
      glow(x, y, r + 42 * z, "#ffffff1d");
    });
  }
  for (const [[x, y], k] of head)
    opacity(k, () => {
      glow(x, y, 34, "#ffffff9d");
      circle(x, y, 5, "#fff");
    });
  opacity(between(t, finished, finished + 0.17), () =>
    paintShot(img, meta, cam),
  );
}
// Compare timestamps, never imply a transit time for the radio signal.
const archive = JSON.parse(readFileSync("public/archive.json", "utf8"));
const ventingAt = (id, person) =>
  archive
    .find((p) => p.id === id)
    .rows.find(
      ([, who, words]) => who === person && words.includes("venting something"),
    )[0];
const clocks = [ventingAt("A2239", "CDR"), ventingAt("F777", "FLIGHT")];
const elapsed = (stamp) =>
  stamp.split(":").reduce((seconds, value) => seconds * 60 + Number(value), 0);
const interval = elapsed(clocks[1]) - elapsed(clocks[0]);
assert.equal(interval, 9);
function clockGap(t, flight) {
  const alpha = bump(t, 22.34, 28.47, 0.47, 0.38);
  if (t < 22.02 || t > 28.84) return;
  const b = windowBox,
    left = isFeed ? b.x : flight.x + flight.w;
  const end = b.x + b.w;
  const top = b.y,
    bottom = isFeed ? flight.y : b.y + b.h;
  const x = (left + end) / 2,
    y = (top + bottom) / 2;
  const space = end - left,
    span = isFeed ? space * 0.761 : space * 0.733;
  const n = between(t, 22.6, 23.93, soft),
    rise = 14 * (1 - quick((t - 22.34) / 0.62));
  const grad = isFeed
    ? gradient(0, bottom - 70, 0, bottom, [
        [0, "#090909"],
        [0.56, "#090909ef"],
        [1, "#09090900"],
      ])
    : gradient(left, 0, left + 67, 0, [
        [0, "#09090900"],
        [0.63, "#090909f4"],
        [1, "#090909"],
      ]);
  opacity(bump(t, 22.02, 28.71, 0.32, 0.24), () => {
    c.fillStyle = grad;
    c.fillRect(left, top, space, bottom - top);
  });
  opacity(alpha, () => {
    if (!isFeed && space < 520) return;
    const base = y + (isFeed ? 37 : 11) + rise;
    const a = x - span / 2,
      r = x + span / 2;
    for (const [i, p] of [a, r].entries()) {
      const align = i ? "right" : "left";
      opacity(i ? 0.56 + 0.44 * n : 1, () => {
        text(
          i ? "FLIGHT DIRECTOR" : "CREW",
          p,
          base - 72,
          isFeed ? 22 : 21,
          "code",
          "#aeaeae",
          align,
          0.079,
        );
        text(
          clocks[i],
          p,
          base - 23,
          isFeed ? 38 : 34,
          "code",
          "#f3f3f3",
          align,
          0.024,
        );
      });
    }
    line(
      [
        [a, base],
        [r, base],
      ],
      "#ffffff49",
      2,
    );
    for (let j = 1; j < interval; j++) {
      const px = lerp(a, r, j / interval);
      line(
        [
          [px, base - 7],
          [px, base + 7],
        ],
        n * interval >= j ? "#fff" : "#5f5f5f",
        2,
      );
    }
    const head = lerp(a, r, n);
    line(
      [
        [a, base],
        [head, base],
      ],
      "#fff",
      3,
    );
    circle(a, base, 6, "#fff");
    circle(head, base, 7, "#fff");
    glow(head, base, 38, "#ffffff83");
    opacity(between(t, 23.48, 24.08), () => {
      const size = isFeed ? 43 : 68;
      text(
        interval + " seconds",
        x,
        base + (isFeed ? 71 : 124) + 13 * (1 - between(t, 23.51, 24.01)),
        size,
        500,
        "#fff",
        "center",
        -0.046,
      );
    });
  });
}

function emphasize(name, t, meta, cam) {
  const b = meta.boxes,
    z = cam.zoom,
    box = (key) => cam.box(b[key]);
  const zone = (key, x = 0, y = x) => inset(box(key), -x * z, -y * z);
  const screen = (keys, a, end, tone = 0.6, wide = 3) =>
    spotlight(
      keys.map((k) => zone(k, wide)),
      tone * bump(t, a, end, 0.41, 0.42),
      z,
    );
  const shade = (key, a, b1, tone = 0.58, wide = 5) =>
    screen([key], a, b1, tone, wide);
  function word(key, a, d, b) {
    underline(
      mergeLines(meta.marks[key].map(cam.box)),
      between(t, a, a + d),
      1 - between(t, b - 0.22, b),
    );
  }
  switch (name) {
    case "timeline":
      shade("btn", 13.11, 14.48, 0.57, 5);
      break;
    case "radio":
      shade("shortcut", 15.04, 16.33, 0.58, 4);
      break;
    case "words":
      shade("field", 16.3, 17.41, 0.4, 4);
      shade("next", 17.43, 18.42, 0.51, 4);
      break;
    case "crew":
      shade("crew", 18.54, 21.34, 0.73, 3);
      word("phrase", 19.66, 0.57, 21.67);
      shade("next", 21.38, 22.17, 0.54, 3);
      break;
    case "calls": {
      const both = bump(t, 22, 29.3, 0.74, 0.36);
      spotlight(
        [zone("flight", 2), zone("crew", 2), zone("status", 3)],
        0.66 * both,
        z,
      );
      const accent = bump(t, 22.43, 25.9, 0.55, 0.72);
      opacity(accent, () => {
        rect(zone("flight", 0), 8 * z, "#ffffff05", "#ffffffb0", 1.4);
        rect(zone("flightTime", 2.5), 4 * z, "#ffffff1f");
        rect(zone("crewTime", 2.5), 4 * z, "#ffffff1f");
      });
      word("heard", 24.1, 0.7, 28.76);
      word("seen", 25.74, 0.65, 28.76);
      clockGap(t, box("flight"));
      break;
    }
    case "ask":
      shade("ask", 29.32, 31.98, 0.7, 11);
      opacity(bump(t, 29.71, 31.75, 0.6, 0.18), () =>
        rect(zone("ask", 10), 9 * z, "#ffffff0d", "#ffffff8e", 1.5),
      );
      break;
    case "vent":
      shade("compare", 37.36, 38.42, 0.7, 4);
      break;
    case "methods":
      shade("expand", 38.65, 40.13, 0.53, 5);
      break;
    case "matrix": {
      const basic = bump(t, 40.28, 44.38, 0.42, 0.49),
        graph = bump(t, 43.9, 47.51, 0.49, 0.33);
      const br = bounds(box("a"), box("b"));
      const headings = zone("head", 0),
        first = box("board");
      spotlight([br, headings], 0.77 * basic, z);
      spotlight([bounds(headings, first)], 0.79 * graph, z);
      const [x] = center(box("basic"));
      opacity(basic, () => {
        const { y, h } = box("basic");
        line(
          [
            [x - z * 17, y + h - 3],
            [x + z * 17, y + h - 3],
          ],
          "#fff",
          2.8,
        );
        rect(br, 5 * z, "#ffffff0a", "#ffffff70", 1.4);
        for (const [i, key] of ["a", "b"].entries()) {
          const start = 40.97 + i * 0.53;
          const [x, cy] = center(box(key + "Check"));
          opacity(between(t, start, start + 0.39), () => {
            circle(x, cy, z * 13, null, "#ffffffdc", 1.55);
            glow(x, cy, z * 28, "#ffffff27");
          });
        }
      });
      opacity(graph, () => {
        rect(first, 4 * z, "#ffffff0d", "#ffffff9d", 1.4);
        for (let i = 0; i < 3; i++) {
          const start = 44.43 + i * 0.34;
          const [xx, cy] = center(
            box(["localCheck", "globalCheck", "driftCheck"][i]),
          );
          opacity(between(t, start, start + 0.265), () => {
            circle(xx, cy, z * 13, null, "#ffffffed", 1.7);
            glow(xx, cy, z * 35, "#ffffff34");
          });
        }
      });
      break;
    }
    case "oxygen":
    case "valves":
    case "boat": {
      const hi =
        name === "oxygen"
          ? [
              ["tank2", 49.78, 0.93, 55.25],
              ["gas", 51.12, 1.04, 56.78],
              ["leak", 52.91, 2.77, 57.47],
            ]
          : name === "valves"
            ? [
                ["valves", 65.98, 1.42, 71.67],
                ["time", 68.36, 1.27, 71.87],
              ]
            : [["boat", 72.18, 2.14, 75.61]];
      const lo = hi[0][1] - 0.46;
      const all = bounds(...hi.flatMap(([k]) => meta.marks[k]).map(cam.box));
      const textArea = box("text");
      const read = {
        x: textArea.x - z * 6,
        y: all.y - z * 4,
        w: textArea.w + z * 12,
        h: all.h + z * 8,
      };
      if (name === "oxygen") {
        // Move the reader along the sentence, keeping the surrounding type in place.
        const [p, q, r] = hi.map(([k]) => cam.box(meta.marks[k][0]));
        const active = between(t, 51.01, 51.67),
          last = between(t, 52.6, 53.42);
        const y = lerp(p.y, q.y, active);
        const bottom = lerp(
          lerp(p.y + p.h, q.y + q.h, active),
          r.y + r.h,
          last,
        );
        const focus = inset(
          { x: textArea.x, y, w: textArea.w, h: bottom - y },
          -6 * z,
          -3.18 * z,
        );
        spotlight([focus], 0.77 * bump(t, lo, 57.56, 0.62, 0.44), z);
      } else
        spotlight(
          [read],
          0.71 * bump(t, lo, hi.at(-1)[3] + 0.26, 0.62, 0.47),
          z,
        );
      for (const [k, a, d, end] of hi) word(k, a, d, end);
      if (name === "oxygen") {
        shade("head", 47.27, 49.52, 0.5, 6);
        opacity(bump(t, 47.63, 49.48, 0.48, 0.41), () =>
          rect(zone("ref", 2), 5 * z, "#fff2", "#ffffff89", 1.15),
        );
      }
      break;
    }
    case "query":
      shade("box", 57.29, 60.92, 0.74, 4);
      break;
    case "power":
      screen(["first", "second"], 64.04, 65.35, 0.49, 4);
      word("elements", 63.97, 0.7, 65.31);
      opacity(bump(t, 64.64, 65.73, 0.35, 0.17), () => {
        const [x, y] = center(box("inlet"));
        circle(x, y, z * 15, null, "#fff", 2);
        glow(x, y, 53, "#ffffff4e");
      });
      break;
    case "safe":
      shade("title", 76.24, 78.35, 0.63, 7);
      break;
  }
}
const actions = {
  home: ["timeline", 10.84, 11.99, -237, 142],
  timeline: ["btn", 12.53, 14.2, -309, 100],
  radio: ["shortcut", 14.75, 16.2, 156, 67],
  words: ["next", 16.77, 18.14, -163, 80],
  crew: ["next", 20.95, 21.86, -142, 64],
  ask: ["ask", 29.47, 31.59, 172, -84],
  vent: ["compare", 37.03, 37.99, 124, -65],
  methods: ["expand", 38.54, 39.69, 187, 94],
  matrix: ["ref", 45.33, 47, 272, 113],
  query: ["send", 59.5, 60.56, -116, -50],
  power: ["inlet", 64.26, 65.48, -129, -74],
};
function clickPoint(key, b) {
  return [
    b.x +
      b.w *
        (key === "expand"
          ? 0.111
          : key === "ask"
            ? 0.725
            : key === "ref"
              ? 0.27
              : 0.569),
    b.y + b.h * 0.538,
  ];
}
const pointerShape = new Path2D(
  "M.4 1.4 Q0 -.8 2.4 .7 L28.8 20.7 Q30.4 22.2 28.1 22.6 L16.55 23.8 L10.25 34.35 Q8.94 36.22 8.38 33.67 Z",
);
function gesture(name, t, meta, cam) {
  // Move, settle and press before a cut. Let the ring finish over the outgoing image.
  if (!actions[name]) return;
  const [key, start, at, dx, dy] = actions[name];
  const alpha = bump(t, start, at + 0.304, 0.23, 0.2);
  if (!alpha) return;
  const [x, y] = clickPoint(key, cam.box(meta.boxes[key]));
  const u = between(t, start, at - 0.133, ease),
    pulse = between(t, at - 0.05, at + 0.336);
  opacity(alpha, () => {
    const X = x + dx * (1 - u),
      Y = y + dy * (1 - u) + Math.sin(u * PI) * 23;
    if (pulse > 0) {
      opacity(1 - pulse, () => {
        const color = key === "next" || key === "send" ? "#a8a8a8" : "#ffffff";
        circle(x, y, 7 + 51 * quick(pulse), "#ffffff2a", color, 2.8 - pulse);
        glow(x, y, 52, "#ffffff70");
      });
    }
    c.translate(X, Y);
    c.rotate(-0.27);
    const v =
      (isFeed ? 1.32 : 1.215) *
      (1 - 0.19 * bump(t, at - 0.11, at + 0.16, 0.085, 0.136));
    c.scale(v, v);
    c.lineJoin = "round";
    c.shadowColor = "#000a";
    c.shadowBlur = 6;
    c.shadowOffsetY = 3;
    c.fillStyle = "#fff";
    c.lineWidth = 2.4;
    c.strokeStyle = "#141414";
    c.fill(pointerShape);
    c.stroke(pointerShape);
  });
}

let coast;
async function end(t) {
  const elapsed = t - 77.42;
  const index = clamp(Math.round(elapsed * fps), 0, 138);
  const { frame, loc } = await plate("recovery", index);
  const pic = proof ? 0.64 : 1;
  const k = between(t, 77.56, 81.89, cosine);
  const f = between(t, 78.32, 80.34, soft);
  if (!coast) {
    const w = Math.round(W * pic),
      h = Math.round(H * pic);
    coast = { w, h, draw: pacific(createCanvas, w, h, isFeed) };
  }
  c.save();
  c.scale(W / coast.w, H / coast.h);
  coast.draw(c, elapsed);
  c.restore();
  const x = W * (isFeed ? 0.485 + 0.037 * k : 0.667 + 0.033 * k);
  const drop = lerp(0.623, 0.737, elapsed / 4.61);
  const w = H * lerp(isFeed ? 0.806 : 0.91, isFeed ? 0.636 : 0.741, k);
  const h = (w * frame.height) / frame.width;
  const left = x - w * 0.503,
    top = H * drop - loc.shield[1] * h;
  const point = ([x, y]) => [left + w * x, top + h * y];
  c.lineCap = "round";
  for (const [hub, ...perimeter] of loc.lines) {
    const from = point(hub);
    for (const to of perimeter)
      line([from, point(to)], "#100f0e78", clamp(w / 1442, 0.43, 0.84));
  }
  c.drawImage(frame, left, top, w, h);
  // Mist in front of the craft. Let the typography rise from the shadow side.
  c.fillStyle = vignette(W * 0.65, H * 0.545, H * 0.467, "#eeeeee15");
  c.fillRect(0, 0, W, H);
  const vign = isFeed
    ? gradient(0, 0, 0, H, [
        [0, "#000d"],
        [0.11, "#0009"],
        [0.29, "#0002"],
        [0.56, "#0000"],
        [0.75, "#0002"],
        [0.87, "#000b"],
        [1, "#000f"],
      ])
    : gradient(0, 0, W, 0, [
        [0, "#000e"],
        [0.27, "#000b"],
        [0.52, "#0002"],
        [0.75, "#0000"],
        [1, "#0006"],
      ]);
  c.fillStyle = vign;
  c.fillRect(0, 0, W, H);
  if (!isFeed) {
    c.fillStyle = gradient(0, H * 0.69, 0, H, [
      [0, "#0000"],
      [0.56, "#0009"],
      [1, "#000e"],
    ]);
    c.fillRect(0, H * 0.69, W, H * 0.31);
  }
  const anchor = isFeed ? W / 2 : W * 0.106;
  const y = (isFeed ? 0.11 : 0.435) * H + (1 - quick(f)) * 42;
  const align = isFeed ? "center" : "left";
  opacity(between(t, 78.72, 79.8), () => {
    signature(anchor, y, isFeed ? 68 : 74, align);
  });
  opacity(between(t, isFeed ? 79.3 : 79.12, 80.05), () => {
    text(
      "Apollo 13 with Microsoft GraphRAG",
      anchor + (isFeed ? 0 : 3),
      y + (isFeed ? 103 : 116) + 19 * (1 - f),
      isFeed ? 38 : 40,
      400,
      "#ededed",
      align,
      -0.023,
    );
  });
}

// Changes inside an open dialog keep the control under the pointer. The
// previous row slides down while the new record is revealed above it,
// avoiding a crossfade between two different lines of source text.
function paintDialog(name, t, img, meta, cam) {
  const calls = name === "calls";
  const prev = calls ? "crew" : "methods";
  const key = calls ? "crew" : "Local search result";
  const box = (which) =>
    calls ? shots[which].boxes[key] : shots[which].targets[key];
  const anchor = (which) => shots[which].boxes[calls ? "next" : "expand"];
  const distance =
    box(name).y - anchor(name).y - (box(prev).y - anchor(prev).y);
  const progress = calls
    ? between(t, 21.86, 22.26, ease)
    : between(t, 39.69, 40.22, ease);
  if (progress >= 1) return;
  const dy = (1 - progress) * distance * cam.zoom;
  const b = cam.box(calls ? meta.boxes.crew : meta.boxes.table);
  // Move the entire row, including its padding. Earlier rows and the summary
  // above it stay still within the scrolling panel.
  const y = calls
    ? b.y - dy - 4 * cam.zoom
    : b.y + progress * distance * cam.zoom;
  c.save();
  c.beginPath();
  c.rect(b.x - 2, y, b.w + 4, Math.max(0, windowBox.y + windowBox.h - y));
  c.clip();
  paintShot(img, meta, { ...cam, Y: cam.Y - dy });
  c.restore();
}
async function scene(name, t) {
  if (name === "cold") return opening(t);
  if (name === "recovery") return end(t);
  const cam = camera(name, t),
    key = pageName(name, t),
    meta = shots[key];
  const img = await image(view + "/" + key + ".png");
  c.save();
  const b = windowBox;
  rect(b, 23);
  c.clip();
  c.fillStyle = name === "home" ? "#000000" : "#0a0a0a";
  c.fillRect(0, 0, W, H);
  if (name === "vent" || name === "power") {
    paintShot(await image(view + "/" + key + "-base.png"), meta, cam);
    revealGraph(name, t, img, meta, cam);
  } else paintShot(img, meta, cam);
  if (name === "calls" || name === "matrix")
    paintDialog(name, t, img, meta, cam);
  emphasize(name, t, meta, cam);
  const edge = gradient(0, b.y, 0, b.y + b.h, [
    [0, "#0006"],
    [0.081, "#0000"],
    [0.864, "#0000"],
    [1, "#0009"],
  ]);
  c.fillStyle = edge;
  c.fillRect(0, 0, W, H);
  const side = gradient(b.x, 0, b.x + b.w, 0, [
    [0, "#0005"],
    [0.04, "#0000"],
    [0.96, "#0000"],
    [1, "#0005"],
  ]);
  c.fillStyle = side;
  c.fillRect(0, 0, W, H);
  if (
    name === "calls" ||
    name === "matrix" ||
    name === "words" ||
    name === "crew"
  ) {
    const prev = {
      words: "radio",
      crew: "words",
      calls: "crew",
      matrix: "methods",
    }[name];
    gesture(prev, t, shots[prev], camera(prev, t));
  }
  gesture(name, t, meta, cam);
  c.restore();
  rect(b, 23, null, "#ffffff2c", 1.3);
}
let transitionLayer, layerContext;
async function layer(name, t, k, s = 1, y = 0, defocus = 0) {
  if (k <= 0) return;
  // Flatten once, then apply opacity and defocus to the composed shot. Fading
  // every glyph, leader, mask and star independently creates ghost lettering.
  const main = c;
  if (!transitionLayer) {
    transitionLayer = createCanvas(outW, outH);
    layerContext = transitionLayer.getContext("2d");
    layerContext.scale(outW / W, outH / H);
    layerContext.imageSmoothingQuality = "high";
  }
  c = layerContext;
  try {
    c.clearRect(0, 0, W, H);
    c.save();
    await scene(name, t);
  } finally {
    c.restore();
    c = main;
  }
  c.save();
  c.globalAlpha = k;
  const [cx, cy] = center(windowBox);
  c.translate(cx, cy + y);
  c.scale(s, s);
  c.translate(-cx, -cy);
  if (defocus > 0.18)
    c.filter = "blur(" + ((defocus * outW) / W).toFixed(2) + "px)";
  c.drawImage(transitionLayer, 0, 0, W, H);
  c.restore();
}
// The camera moves much faster during long jumps between controls. Pull focus
// briefly off the text in transit, returning to sharp type before each click.
const pulls = {
  home: [10.26, 11.74, 5],
  words: isFeed ? null : [16.99, 17.92, 2.1],
  crew: isFeed ? [18.17, 19.04, 1.8] : [18.15, 19.11, 4.2],
  ask: [28.61, 29.88, isFeed ? 6.6 : 4.7],
  vent: [36.86, 37.83, 6.6],
  power: [63.02, 64.14, 6],
};
function focusPull(name, t) {
  const [start, finish, blur] = pulls[name] ?? [0, 0, 0];
  if (t <= start || t >= finish) return 0;
  return Math.sin(((t - start) / (finish - start)) * PI) ** 2.1 * blur;
}
async function shot(t) {
  c.fillStyle = "#050505";
  c.fillRect(0, 0, W, H);
  if (thumb) {
    await opening(t, true);
    return;
  }
  const idx = cuts.findLastIndex(([a]) => a <= t);
  const [a, name, d] = cuts[idx] || [0, "cold", 0];
  if (t < a + d) {
    const u = clamp((t - a) / d),
      k = soft(u);
    const from = cuts[idx - 1]?.[1] ?? "cold";
    if (["words", "crew", "calls", "matrix"].includes(name)) {
      const blur = focusPull(name, t);
      if (blur > 0.18) await layer(name, t, 1, 1, 0, blur);
      else await scene(name, t);
    } else if (name === "ask") {
      const on = between(u, 0, 0.72);
      // Keep focus continuous across a matched dissolve, even when the
      // incoming camera is already partway through its move.
      const blur = focusPull(name, t);
      await layer(from, t, 1 - on * 0.22, 1, 0, blur);
      await layer(name, t, on, 1, 0, blur);
    } else if (name === "recovery" || name === "home") {
      const fade = name === "home" ? between(t, a, 259 / fps) : soft(u);
      // Let the question clear before the home page title becomes readable.
      const opacityIn = name === "home" ? between(t, 8.29, 8.91) : k;
      await layer(from, t, 1 - fade, 1 - k * 0.035, -23 * k, 3 * k);
      await layer(
        name,
        t,
        opacityIn,
        1 + (1 - quick(u)) * 0.049,
        (1 - quick(u)) * 31,
        4 * (1 - opacityIn),
      );
    } else {
      const out = between(u, 0.04, 0.68),
        incoming = between(u, 0.25, 0.97);
      await layer(from, t, 1 - 0.93 * out, 1 - 0.028 * k, -k * 23, 8 * out);
      await layer(
        name,
        t,
        incoming,
        1 + 0.046 * (1 - k),
        32 * (1 - k),
        8 * (1 - incoming),
      );
    }
  } else {
    const blur = focusPull(name, t);
    if (blur > 0.18) await layer(name, t, 1, 1, 0, blur);
    else await scene(name, t);
  }
  chapter(t);
  caption(t);
}
// Check the targets, caption sizes and every fully visible citation during
// each reveal. Compare rendered numbers to their source at the same zoom.
async function preflight() {
  assert.equal(scale, 1, "Check at delivery resolution");
  const inside = (b, padding = 0) =>
    b.x >= windowBox.x + padding &&
    b.y >= windowBox.y + padding &&
    b.x + b.w <= windowBox.x + windowBox.w - padding &&
    b.y + b.h <= windowBox.y + windowBox.h - padding;
  for (const [name, [target, , time]] of Object.entries(actions)) {
    const shot = shots[pageName(name, time)],
      cam = camera(name, time);
    const [x, y] = clickPoint(target, cam.box(shot.boxes[target]));
    assert(
      inside({ x, y, w: 0, h: 0 }, 24),
      name + " pointer is outside the visible button",
    );
    const i = cuts.findIndex(([a]) => a === time);
    assert.equal(cuts[i - 1]?.[1], name, name + " click not synchronized");
  }
  for (const [a, b] of captions) caption((a + b) / 2);
  for (const [outgoing, [incoming, key]] of Object.entries(match)) {
    const [start, , span] = cuts.find(([, name]) => name === incoming);
    for (let i = Math.ceil(start * fps); i < fps * (start + span); i++) {
      const point = (name) =>
        center(camera(name, i / fps).box(shots[name].boxes[key]));
      const a = point(outgoing),
        b = point(incoming);
      assert(
        Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.05,
        "Unmatched " + key + " in " + incoming,
      );
    }
  }
  const words = [
    ["crew", "phrase", 20.32],
    ["calls", "heard", 25.06],
    ["calls", "seen", 26.93],
    ["oxygen", "tank2", 50.79],
    ["oxygen", "gas", 52.47],
    ["oxygen", "leak", 55.89],
    ["power", "elements", 64.79],
    ["valves", "valves", 67.67],
    ["valves", "time", 70.24],
    ["boat", "boat", 74.68],
  ];
  for (const [name, key, at] of words) {
    const cam = camera(name, at);
    for (const r of shots[name].marks[key]) {
      assert(inside(cam.box(r), 5), name + " · " + key + " cut off at " + at);
    }
  }
  for (const [key, at] of [
    ["aCheck", 41.64],
    ["bCheck", 42.21],
    ["localCheck", 44.83],
    ["globalCheck", 45.22],
    ["driftCheck", 45.53],
  ]) {
    const b = camera("matrix", at).box(shots.matrix.boxes[key]);
    assert(inside(b, 16), key + " was cropped");
  }
  const flat = createCanvas(W, H).getContext("2d");
  flat.imageSmoothingQuality = "high";
  let n = 0,
    frames = 0;
  for (const [name, first, last] of [
    ["vent", 32.27, 36.4],
    ["power", 60.89, 63.26],
  ]) {
    const base = await image(view + "/" + name + "-base.png"),
      img = await image(view + "/" + name + ".png"),
      meta = shots[name];
    for (let i = Math.ceil(first * fps); i < last * fps; i++) {
      const t = i / fps,
        cam = camera(name, t);
      c.clearRect(0, 0, W, H);
      flat.clearRect(0, 0, W, H);
      paintShot(base, meta, cam);
      revealGraph(name, t, img, meta, cam);
      paintShot(img, meta, cam, flat);
      for (const [, index, start] of graphNodes[name]) {
        if (t < start + 0.51) continue;
        const ref = cam.box(meta.boxes["source-" + index]);
        if (!inside(ref)) continue;
        const [x, y] = center(ref),
          r = cam.zoom * 7.9;
        const region = [
          Math.round(x - r),
          Math.round(y - r),
          Math.floor(2 * r),
          Math.floor(2 * r),
        ];
        const a = c.getImageData(...region).data,
          b = flat.getImageData(...region).data;
        let changed = 0;
        for (let j = 0; j < a.length; j += 4)
          if (Math.abs(a[j] - b[j]) > 25) changed++;
        assert(
          changed / (a.length / 4) < 0.013,
          "Citation " +
            index +
            " changed in " +
            name +
            " at " +
            t +
            ": " +
            changed,
        );
        n++;
      }
      frames++;
    }
  }
  assert(n > 100);
  console.log(
    format,
    captions.length,
    "cues,",
    Object.keys(actions).length,
    "clicks,",
    words.length,
    "quotes, 5 checkmarks,",
    frames,
    "graph frames,",
    n,
    "visible citation comparisons",
  );
}

const stills = arg("--frames", "");
const basename = "flightpath-" + (isFeed ? "linkedin" : "x");
const custom = args.includes("--out");
const prefix = arg(
  "--out",
  proof ? root + "/proof-" + format : pub + "/" + basename,
);
if (!proof && !custom && !stills) {
  assert(
    scale === 1 &&
      !hideCaptions &&
      !args.includes("--start") &&
      !args.includes("--end") &&
      !args.includes("--at"),
    "Use --out <prefix> for alternate exports",
  );
}
assert(scale > 0 && Number.isFinite(scale));
await mkdir(root + "/review", { recursive: true });
await mkdir(pub, { recursive: true });
if (args.includes("--check")) {
  await preflight();
} else if (thumb || stills) {
  for (const time of thumb
    ? [Number(arg("--at", 1.9))]
    : stills.split(",").map(Number)) {
    await shot(time);
    const label = thumb
      ? prefix + ".jpg"
      : root + "/review/" + format + "-" + time + ".jpg";
    await writeFile(label, canvas.toBuffer("image/jpeg", thumb ? 96 : 91));
    console.log(label);
  }
} else {
  const start = Number(arg("--start", 0)),
    finish = Number(arg("--end", seconds));
  assert(start >= 0 && finish > start && finish <= seconds);
  const count = Math.round((finish - start) * fps);
  // Publish only a complete file. A bad frame must leave the previous
  // master and caption file intact.
  const path = prefix + "." + process.pid + ".tmp.mp4";
  const enc = spawn(
    "ffmpeg",
    [
      "-v",
      "error",
      "-nostdin",
      "-y",
      "-f",
      "rawvideo",
      "-pix_fmt",
      "rgba",
      "-video_size",
      outW + "x" + outH,
      "-r",
      String(fps),
      "-i",
      "pipe:0",
      "-ss",
      String(start),
      "-t",
      String(count / fps),
      "-i",
      "scripts/social/score.flac",
      "-map",
      "0:v",
      "-map",
      "1:a",
      "-map_metadata",
      "-1",
      "-metadata",
      "title=Nine Seconds | Flightpath · Apollo 13 with Microsoft GraphRAG",
      "-vf",
      // FFmpeg 7 can clear the primaries and transfer on an RGB conversion
      // unless we mark the filtered frames as well as the output stream.
      "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,setsar=1,setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709",
      "-color_primaries",
      "bt709",
      "-colorspace",
      "bt709",
      "-color_trc",
      "bt709",
      "-c:v",
      "libx264",
      "-profile:v",
      "high",
      "-level:v",
      "4.1",
      "-preset",
      proof ? "veryfast" : "slow",
      "-threads",
      "3",
      "-crf",
      proof ? "20" : "15.4",
      "-maxrate",
      "9800k",
      "-bufsize",
      "14000k",
      "-g",
      String(fps * 2),
      "-c:a",
      "aac",
      "-ac",
      "2",
      "-b:a",
      "224k",
      "-ar",
      "48000",
      "-movflags",
      "+faststart",
      path,
    ],
    { stdio: ["pipe", "ignore", "inherit"] },
  );
  const endProcess = once(enc, "close");
  // A child-process error must also wake a writer waiting for backpressure.
  let failed;
  endProcess.catch((error) => {
    failed = error;
  });
  enc.stdin.on("error", (error) => {
    failed = error;
  });
  try {
    for (let i = 0; i < count; i++) {
      await shot(start + i / fps);
      if (i % 120 === 0)
        console.log(
          format,
          i,
          count,
          (process.memoryUsage().rss / 1e6).toFixed() + " MB",
        );
      if (failed) throw failed;
      assert(!enc.stdin.destroyed, "Encoder stopped");
      if (!enc.stdin.write(Buffer.from(canvas.data())))
        await once(enc.stdin, "drain");
    }
    enc.stdin.end();
    const [exit] = await endProcess;
    assert.equal(exit, 0);
    await rename(path, prefix + ".mp4");
  } finally {
    if (!enc.stdin.writableEnded) enc.stdin.end();
    await endProcess.catch(() => {});
    await rm(path, { force: true });
  }
  if (!proof && !custom && start === 0 && finish === seconds) {
    await writeFile(pub + "/nine-seconds.en.srt", subtitleFile());
  }
  console.log("Finished", format, start, finish);
}
