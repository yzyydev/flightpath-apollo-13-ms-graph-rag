// Optional silent tour. Capture real browser states from a running Flightpath server.
// node scripts/record.mjs [--check] uses 127.0.0.1:3000 and writes under artifacts/.
import { chromium } from "@playwright/test";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";

const check = process.argv.includes("--check");
const base = "http://127.0.0.1:" + (process.env.FLIGHTPATH_PORT || 3000);
const out = check ? "artifacts/recording-check" : "artifacts/recording";
await mkdir(out, { recursive: true });
const font = await readFile(
  "node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2",
  "base64",
);
// Keep the pointer and captions outside the app, including while dialogs are open.
const wrapper = `<!doctype html><meta charset=utf-8><style>
@font-face{font-family:Inter;src:url(data:font/woff2;base64,${font}) format("woff2");font-weight:100 900}
body{margin:0;color:#fafafa;background:#000000;font-family:Inter,sans-serif}
iframe{width:1600px;height:900px;display:block;border:0}
footer{height:107px;border-top:1px solid #333333;display:grid;grid-template-columns:296px auto;align-items:center;padding:0 36px;background:#0d0d0d}
#chapter{color:#d0d0d0;font:600 17px/1.5 Inter;letter-spacing:1.6px;text-transform:uppercase}
#title{font:500 25px/1.32 Inter;letter-spacing:-.4px;text-wrap:balance;padding-left:34px;border-left:1px solid #444444}
#pointer{position:absolute;left:0;top:0;pointer-events:none;filter:drop-shadow(0 1px 3px #000b);transform:translate(-80px,-80px)}
</style>
<iframe title="Flightpath" src="/"></iframe>
<footer><span id="chapter"></span><span id="title"></span></footer>
<svg id="pointer" width="70" height="70" viewBox="-35 -35 70 70">
<circle id="circle" r="13" fill="#ffffff22" stroke="#ffffff" stroke-width="2.3" opacity="0"/>
<path d="M0 0 L2 27 L8 20 L14 32 L20 29 L14 17 L24 17 Z" fill="white" stroke="#090909" stroke-width="2" stroke-linejoin="round"/>
</svg>`;
const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM_PATH ??
    (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined),
});
const page = await browser.newPage({
  viewport: { width: 1600, height: 1008 },
  reducedMotion: "no-preference",
});
// Film the app's own CSS, Web Animations and native View Transitions.
// Hold the browser's animation clock while screenshots are encoded so slow
// machines produce exactly the same 25 fps motion as fast ones.
const clock = await page.context().newCDPSession(page);
await clock.send("Animation.enable");
await clock.send("Animation.setPlaybackRate", { playbackRate: 0 });
page.setDefaultTimeout(18_000);
const errors = [];
const seen = new Set();
page.on("pageerror", (error) => errors.push(error.message));
page.on("response", (response) => {
  if (!response.ok()) errors.push([response.status(), response.url()]);
  if (response.url().endsWith("/api/ask"))
    seen.add(response.request().postDataJSON().mode);
});
const app = page.frameLocator("iframe");
const button = (name) => app.getByRole("button", { name, exact: true });
const fps = 25;
let frames = 0,
  shots = 0;
let last = { x: 836, y: 465 };
const formats = [],
  captions = [],
  chapters = [];
const stamp = (n) => new Date((n * 1000) / fps).toISOString().slice(11, 23);

async function shot(count) {
  const file = "frame-" + String(++shots).padStart(4, "0") + ".png";
  await page.screenshot({ path: out + "/" + file, caret: "hide" });
  formats.push("file " + file, "duration " + count / fps);
  frames += count;
}
const body = app.locator("body");
const settle = () =>
  body.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve)),
    );
  });
async function reveal(budget) {
  await settle();
  const length = await body.evaluate(() =>
    Math.max(
      0,
      ...document
        .getAnimations()
        .map((a) => a.effect.getComputedTiming().endTime),
    ),
  );
  const count = check
    ? 0
    : Math.min(budget - 1, Math.ceil((length * fps) / 1000));
  for (let frame = 0; frame < (check && length ? 1 : count); frame++) {
    await body.evaluate(
      (_, time) => {
        for (const a of document.getAnimations()) a.currentTime = time;
      },
      check ? length / 2 : (frame * 1000) / fps,
    );
    if (!check) await shot(1);
  }
  await body.evaluate(() => {
    for (const a of document.getAnimations()) {
      if (Number.isFinite(a.effect.getComputedTiming().endTime)) a.finish();
    }
  });
  await settle();
  return count;
}
async function hold(count) {
  const animated = await reveal(count);
  await shot(count - animated);
}
async function point({ x, y }, radius = 0) {
  await page.evaluate(
    ({ x, y, radius }) => {
      document.getElementById("pointer").style.transform =
        "translate(" + (x - 35) + "px," + (y - 35) + "px)";
      const circle = document.getElementById("circle");
      circle.setAttribute("r", radius);
      circle.setAttribute("opacity", radius ? 1 : 0);
    },
    { x, y, radius },
  );
}
async function glide(target, click) {
  await target.waitFor({ state: "visible" });
  const box = await target.boundingBox();
  const end = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  assert.ok(
    end.x > 0 && end.x < 1600 && end.y >= 0 && end.y < 900,
    String(target) + " is off screen " + JSON.stringify(end),
  );
  const count = check ? 0 : 15;
  for (let i = 1; i <= count; i++) {
    const k = (1 - Math.cos((Math.PI * i) / count)) / 2;
    await point({
      x: last.x + (end.x - last.x) * k,
      y: last.y + (end.y - last.y) * k,
    });
    await shot(1);
  }
  last = end;
  await page.mouse.move(end.x, end.y);
  await point(end);
  if (click) {
    if (!check)
      for (const r of [12, 16, 20, 23, 26]) {
        await point(end, r);
        await shot(1);
      }
    await target.click();
    await page.mouse.move(1, 1);
    await point({ x: -80, y: -80 });
    await settle();
  }
}
async function scene(
  chapter,
  line,
  seconds,
  target = null,
  click = true,
  afterClick = null,
) {
  console.log(stamp(frames), line);
  const duration = seconds * fps;
  if (chapters.at(-1)?.name !== chapter)
    chapters.push({ name: chapter, start: frames });
  captions.push(
    stamp(frames) + " --> " + stamp(frames + duration) + "\n" + line,
  );
  await page.evaluate(
    async ({ chapter, line }) => {
      document.getElementById("chapter").textContent = chapter;
      document.getElementById("title").textContent = line;
      await document.fonts.ready;
      if (document.getElementById("title").offsetHeight > 93)
        throw new Error("Caption too tall");
    },
    { chapter, line },
  );
  const targets = target ? [target].flat() : [];
  const span = duration / (targets.length || 1);
  assert.ok(Number.isInteger(span));
  if (!targets.length) await hold(span);
  for (const item of targets) {
    await hold(span - (check ? 0 : click ? 20 : 15) - (afterClick ? fps : 0));
    await glide(item, click);
    if (afterClick) await afterClick();
  }
}

const escape = () => page.keyboard.press("Escape");
const ready = (selector) =>
  app.locator(selector).first().waitFor({ state: "visible" });
try {
  await page.route(base + "/recording", (r) =>
    r.fulfill({ contentType: "text/html", body: wrapper }),
  );
  await page.goto(base + "/recording");
  await ready(".orbit-photo img[data-ready]");
  await app.locator("body").evaluate(() => document.fonts.ready);
  const introduction = "01   /   Flightpath",
    evidence = "02   /   The rescue",
    compare = "03   /   Four searches",
    phrases = "04   /   Indexing",
    study = "05   /   Model audit",
    replay = "06   /   Search replay";
  await scene(
    introduction,
    "Explore the Apollo 13 rescue through the records NASA left behind.",
    4,
    button("Start exploring"),
  );
  await ready(".intro-route");
  await scene(
    introduction,
    "Microsoft GraphRAG connects people, events and equipment across documents.",
    5,
    button("Next"),
  );
  await scene(
    introduction,
    "Flightpath connects the crew’s radio calls to the accident investigation.",
    4,
    button("Next"),
  );
  await scene(
    introduction,
    "Open Explorer to follow a guided search.",
    4,
    button("Open Explorer"),
  );
  await ready(".story-node[data-node=apollo]");
  await app.locator('.story-node image.portrait[opacity="1"]').nth(3).waitFor();
  // Hold the real response outside the app for one second of film time.
  // This samples the pending state without imposing a delay on visitors.
  const pending = Promise.withResolvers();
  await page.route(
    "**/api/ask",
    async (route) => {
      const response = await route.fetch();
      await pending.promise;
      await route.fulfill({ response });
    },
    { times: 1 },
  );
  await scene(
    evidence,
    "The lander was built for two. How did duct tape help three people breathe?",
    5,
    button("Ask the graph"),
    true,
    async () => {
      try {
        await ready(".tour-actions .mission-loader");
        await hold(fps);
      } finally {
        pending.resolve();
      }
    },
  );
  await ready(".story-verb");
  await scene(
    evidence,
    "Local search links the tape to a filter adapter nicknamed the “mailbox.”",
    5,
    button("Inspect a link"),
  );
  await scene(
    evidence,
    "Follow one link. Did the adapter really reduce carbon dioxide?",
    4,
    button("See the report"),
  );
  await ready(".reader mark");
  assert.match(await app.locator(".reader").innerText(), /7.5mm/);
  await scene(
    evidence,
    "NASA’s Review Board recorded a drop from 7.5 to about 0.1 mm Hg.",
    5,
  );
  await escape();
  await scene(
    evidence,
    "Source 4 takes us back to the crew.",
    3,
    button("4 Crew radio · Open source A5995"),
  );
  await ready(".reader mark");
  assert.match(await app.locator(".reader").innerText(), /form an arch/);
  await scene(evidence, "Swigert was told to bend a cue card into an arch.", 4);
  await escape();
  await scene(
    evidence,
    "See which people connect these records.",
    3,
    button("View community"),
  );
  await scene(
    evidence,
    "Jack Swigert connects the repair to a late crew change.",
    5,
    button("Explore on my own"),
  );
  await ready(".map-node");
  await scene(
    evidence,
    "Explore 14 landmarks or open all 65 entities.",
    4,
    button("Show all 65"),
  );
  await ready('[data-density="all"] .source-dot');
  await scene(
    evidence,
    "Try the same question on the full map.",
    3,
    button("How did duct tape save lives?"),
  );
  await ready(".answers");
  await ready('.source-dot[data-citation="4"]');
  const cite = app
    .locator(".answers")
    .getByRole("button", { name: /^Open source A5995 / })
    .last();
  assert.equal((await cite.innerText()).trim(), "4");
  await scene(
    evidence,
    "Match each citation in the answer with its number on the graph.",
    5,
    cite,
    false,
  );
  await scene(
    compare,
    "Which search found the measurement?",
    3,
    button("Compare methods"),
  );
  await app.locator(".compare-grid .answers").nth(3).waitFor();
  assert.deepEqual([...seen].sort(), ["basic", "drift", "global", "local"]);
  await scene(
    compare,
    "All four methods searched the same archive.",
    4,
    app.locator(".overlap summary"),
  );
  await ready(".overlap tbody");
  await scene(
    compare,
    "Local, Global and DRIFT cite B7367. Basic missed that source.",
    5,
  );
  await escape();
  await app.getByRole("link", { name: "Index lab", exact: true }).click();
  await ready(".lab-plot");
  await scene(
    phrases,
    "Microsoft’s FastGraphRAG processed 15,143 radio calls twice.",
    5,
    button("Passages (321)"),
  );
  await scene(
    phrases,
    "“Houston” and “Roger” occur together in 28 calls and 321 passages.",
    4,
    button("Model audit"),
  );
  await ready(".fact-check");
  await scene(
    study,
    "Qwen3 built another graph. Two words changed in its report.",
    5,
  );
  await scene(
    study,
    "Check a generated report against NASA’s words. Can you spot two mistakes?",
    6,
    [button("oxygen"), button("carriages"), button("Check answer")],
  );
  assert.match(
    await app.locator(".fact-check").innerText(),
    /You caught both changes/,
  );
  await scene(
    study,
    "Oxygen replaced carbon dioxide. Carriages replaced cartridges.",
    4,
    button("Search replay"),
  );
  await ready(".recorded");
  await scene(
    replay,
    "Basic gave Qwen3 five passages. It described the arch.",
    4,
    app.locator(".method-selector button").nth(1),
  );
  await scene(
    replay,
    "Local added tables. The same model called the cue card a communication tool.",
    5,
  );
  await app.getByText("Compare prompts", { exact: true }).click();
  await app
    .locator(".variants")
    .evaluate((el) => el.scrollIntoView({ block: "start" }));
  const reports = app.getByLabel("Community reports", { exact: true });
  await scene(
    replay,
    "Keep the five passages. Remove the community reports.",
    4,
    reports,
  );
  await scene(
    replay,
    "The claim disappears. The arch is still missing.",
    4,
    app.locator(".readback .citation"),
  );
  await ready(".reader mark");
  await scene(
    replay,
    "Check the model’s answer against the crew’s own words.",
    4,
  );
  assert.equal(frames, 120 * fps);
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
console.log(
  "Recorded",
  shots,
  "browser frames across",
  frames / fps,
  "seconds.",
);
await writeFile(
  out + "/flightpath.vtt",
  "WEBVTT\n\n" + captions.join("\n\n") + "\n",
);
if (!check) {
  const metadata = [
    ";FFMETADATA1",
    "title=Flightpath · A roll of tape on Apollo 13",
  ];
  for (const [i, c] of chapters.entries())
    metadata.push(
      "[CHAPTER]",
      "TIMEBASE=1/" + fps,
      "START=" + c.start,
      "END=" + (chapters[i + 1]?.start ?? frames),
      "title=" + c.name,
    );
  await writeFile(out + "/chapters.ffmeta", metadata.join("\n") + "\n");
  await writeFile(
    out + "/frames.ffconcat",
    ["ffconcat version 1.0", ...formats, formats.at(-2)].join("\n") + "\n",
  );
  execFileSync(
    "ffmpeg",
    [
      "-hide_banner",
      "-loglevel",
      "error",
      "-y",
      "-f",
      "concat",
      "-safe",
      "0",
      "-i",
      "frames.ffconcat",
      "-f",
      "ffmetadata",
      "-i",
      "chapters.ffmeta",
      "-map_metadata",
      "1",
      "-map_chapters",
      "1",
      "-vf",
      "fps=25,format=yuv420p",
      "-c:v",
      "libx264",
      "-threads",
      "3",
      "-preset",
      "medium",
      "-crf",
      "17",
      "-g",
      "125",
      "-t",
      String(frames / fps),
      "-an",
      "-movflags",
      "+faststart",
      "flightpath.mp4",
    ],
    { cwd: out, stdio: "inherit" },
  );
}
