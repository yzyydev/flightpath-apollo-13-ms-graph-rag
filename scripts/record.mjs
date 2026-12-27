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
  reducedMotion: "reduce",
});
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
    await point({ x: -80, y: -80 });
  }
}
async function scene(chapter, line, seconds, target = null, click = true) {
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
  if (!targets.length) await shot(span);
  for (const item of targets) {
    await shot(span - (check ? 0 : click ? 20 : 15));
    await glide(item, click);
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
  await ready(".launch");
  await app.locator("body").evaluate(() => document.fonts.ready);
  const introduction = "01   /   Flightpath",
    evidence = "02   /   The rescue",
    compare = "03   /   Four searches",
    phrases = "04   /   Indexing",
    study = "05   /   Model audit",
    replay = "06   /   Search replay";
  const cite = (id) =>
    app
      .locator(".answers")
      .getByRole("button", { name: new RegExp("^Open source " + id + " ") })
      .last();
  await scene(
    introduction,
    "Explore the Apollo 13 rescue through the records NASA left behind.",
    4,
    button("Start exploring"),
  );
  await scene(
    introduction,
    "Microsoft GraphRAG can follow links across documents to find related evidence.",
    5,
    button("Next"),
  );
  await scene(
    introduction,
    "Flightpath connects radio traffic with the accident investigation.",
    4,
    button("Next"),
  );
  await scene(
    introduction,
    "In the Explorer, each numbered citation opens a record you can check.",
    4,
    button("Open Explorer"),
  );
  await ready(".map-node");
  await scene(
    evidence,
    "Three astronauts had to breathe in a lander built for two. How could a roll of tape help?",
    6,
    button("How did duct tape save lives?"),
  );
  await ready(".answers");
  await ready('.source-dot[data-citation="4"]');
  assert.equal((await cite("A5995").innerText()).trim(), "4");
  await scene(
    evidence,
    "Microsoft GraphRAG follows reviewed links from gray tape to the “mailbox,” an adapter for spare filters.",
    6,
    cite("A5995"),
    false,
  );
  await scene(
    evidence,
    "The same number appears beside a claim and on the graph. Open source 4.",
    4,
    app.locator('.source-dot[data-source="A5995"] circle:last-of-type'),
  );
  await ready(".reader");
  assert.match(await app.locator(".reader").innerText(), /form an arch/);
  await scene(
    evidence,
    "Jack Swigert repeats the instructions. Bend a cue card into an arch and tape it down.",
    6,
  );
  await escape();
  assert.equal((await cite("B7367").innerText()).trim(), "6");
  await scene(
    evidence,
    "But did it work? Source 6 takes us to the Review Board’s findings.",
    4,
    cite("B7367"),
  );
  await ready(".reader");
  assert.match(await app.locator(".reader").innerText(), /7.5mm/);
  await scene(
    evidence,
    "After the crew fitted the adapter, carbon dioxide pressure fell from 7.5 to about 0.1 mm Hg.",
    6,
  );
  await escape();
  await scene(
    compare,
    "Would a search for similar passages find that measurement?",
    4,
    button("Compare methods"),
  );
  await app.locator(".compare-grid .answers").nth(3).waitFor();
  assert.deepEqual([...seen].sort(), ["basic", "drift", "global", "local"]);
  await scene(
    compare,
    "The Explorer selects statements and quotations from the evidence each method retrieves.",
    5,
    app.locator(".overlap summary"),
  );
  await ready(".overlap tbody");
  await scene(
    compare,
    "Local, Global and DRIFT all cite B7367. Basic found radio calls about tape and missed the pressure drop.",
    6,
  );
  await escape();
  await app.getByRole("link", { name: "Index lab", exact: true }).click();
  await ready(".lab-plot");
  await scene(
    phrases,
    "Microsoft’s FastGraphRAG processed 15,143 radio calls twice. Look for Houston and Roger.",
    5,
    button("Passages (321)"),
  );
  await scene(
    phrases,
    "They occur together in 28 calls but 321 grouped passages. “Roger” often just acknowledges a message.",
    6,
    button("Model audit"),
  );
  await ready(".fact-check");
  await scene(
    study,
    "What if a language model builds the graph? Qwen3 indexed seven passages about the filter.",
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
    "Carbon dioxide became oxygen. Cartridges became carriages. Can a mistake reach the final answer?",
    6,
    button("Search replay"),
  );
  await ready(".recorded");
  await scene(
    replay,
    "In this saved run, Basic gave Qwen3 five passages. Its answer correctly describes the arch.",
    5,
    app.locator(".method-selector button").nth(1),
  );
  await scene(
    replay,
    "Local supplied those same passages in a different order with extra tables. Now the card is a “communication tool.”",
    7,
  );
  await app.getByText("Compare prompts", { exact: true }).click();
  await app
    .locator(".variants")
    .evaluate((el) => el.scrollIntoView({ block: "start" }));
  const reports = app.getByLabel("Community reports", { exact: true });
  await scene(
    replay,
    "Keep the five Local passages in place and switch off the generated community reports.",
    5,
    reports,
  );
  await scene(
    replay,
    "The communication claim disappears. The model still misses the arch.",
    5,
    app.locator(".readback .citation"),
  );
  await ready(".reader mark");
  await scene(
    replay,
    "The original call settles it. Follow the answer back to the crew’s own words.",
    6,
  );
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
