// Capture the real app and the geometry of the controls used in the film.
// The edit animates only between verified states, never against a mock API.
import { chromium } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import assert from "node:assert/strict";

const root =
  "artifacts/nine/" + (process.argv.includes("--draft") ? "proof" : "capture");
const port = Number(process.env.FLIGHTPATH_PORT || 4277);
const origin = "http://127.0.0.1:" + port;
const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM_PATH ||
    (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined),
});
const draft = process.argv.includes("--draft");

async function film(format) {
  const narrow = format === "feed";
  const dir = root + "/" + format;
  await mkdir(dir, { recursive: true });
  // Record the sections at the resolution used in the final framing. Use the
  // desktop panel for map shots and the compact comparison table for mobile.
  const dpr = draft ? 1 : 3;
  let width = 0,
    height = 0;
  const page = await browser.newPage({
    viewport: { width: 1280, height: 840 },
    deviceScaleFactor: dpr,
    reducedMotion: "reduce",
    locale: "en-US",
  });
  page.setDefaultTimeout(22000);
  const errors = [],
    api = [],
    shots = {};
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("requestfailed", (r) => {
    if (r.failure()?.errorText !== "net::ERR_ABORTED")
      errors.push(new URL(r.url()).pathname);
  });
  page.on("response", (response) => {
    const route = new URL(response.url()).pathname;
    if (response.status() >= 400) errors.push([route, response.status()]);
    if (route.startsWith("/api/")) api.push(route);
  });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const wait = (selector) => page.locator(selector).first().waitFor();
  const frames = () =>
    page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(
        [...document.images]
          .filter((el) => el.currentSrc)
          .map((el) => el.decode().catch(() => {})),
      );
      await new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve)),
      );
    });
  const shot = async (name, selectors = {}, quotes = [], region) => {
    await page.mouse.move(1, 1);
    await frames();
    const meta = await page.evaluate(
      ({ selectors, quotes }) => {
        const $ = (selector) => document.querySelector(selector);
        const rect = ({ x, y, width: w, height: h }) => ({ x, y, w, h });
        const boxes = {};
        const targets = {};
        for (const [key, selector] of Object.entries(selectors)) {
          const el = $(selector);
          if (!el || !el.getClientRects().length)
            throw Error(key + " missing " + selector);
          boxes[key] = rect(el.getBoundingClientRect());
        }
        for (const node of document.querySelectorAll(
          "button,a,summary,.map-node,.source-dot,textarea,input",
        )) {
          if (!node.getClientRects().length) continue;
          const key =
            node.getAttribute("aria-label") ||
            node.innerText ||
            node.getAttribute("data-node");
          if (key?.length && key.length < 92)
            targets[key.trim()] = rect(node.getBoundingClientRect());
        }
        // Map a quotation to one or more exact line rectangles via the browser.
        const marks = {};
        for (const [key, selector, q] of quotes) {
          const el = $(selector);
          const iter = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
          let text = "",
            node;
          const runs = [];
          while ((node = iter.nextNode())) {
            runs.push({ node, start: text.length });
            text += node.nodeValue;
          }
          const start = text.indexOf(q),
            end = start + q.length;
          if (start < 0)
            throw Error("Missing quote " + q + " from " + text.slice(0, 120));
          const first = runs.findLast((r) => r.start <= start),
            last = runs.findLast((r) => r.start < end);
          const range = document.createRange();
          range.setStart(first.node, start - first.start);
          range.setEnd(last.node, end - last.start);
          marks[key] = Array.from(range.getClientRects(), rect);
        }
        const paths = {};
        if (selectors.chart) {
          for (const e of document.querySelectorAll(
            '.edge-line[stroke="#fff"][opacity="1"]',
          )) {
            const path = e.closest("[data-edge]").getAttribute("data-edge"),
              m = e.getScreenCTM(),
              length = e.getTotalLength();
            paths[path] = Array.from({ length: 121 }, (_, i) => {
              const p = e
                .getPointAtLength((i * length) / 120)
                .matrixTransform(m);
              return [p.x, p.y];
            });
          }
          for (const e of document.querySelectorAll(
            ".source-dot[data-citation]",
          )) {
            boxes["source-" + e.dataset.citation] = rect(
              e.getBoundingClientRect(),
            );
          }
          for (const e of document.querySelectorAll('.map-node[opacity="1"]')) {
            const id = e.getAttribute("data-node");
            boxes["node-" + id] = rect(
              e.querySelector(".node-glyph").getBoundingClientRect(),
            );
            const label = e.querySelector("text");
            if (label)
              boxes["label-" + id] = rect(label.getBoundingClientRect());
          }
        }
        return { boxes, targets, marks, paths };
      },
      { selectors, quotes },
    );
    const clip = region || { x: 0, y: 0, width, height };
    await page.screenshot({
      path: dir + "/" + name + ".png",
      clip,
      caret: "hide",
      animations: "disabled",
    });
    // Expose the layer under the answer for a travelling reveal. The moving
    // matte uses the actual SVG paths from the rendered answer above.
    if (selectors.chart) {
      const cover = await page.addStyleTag({
        content:
          '.edge:has(.edge-line[stroke="#fff"][opacity="1"]),.map-node[opacity="1"],.source-links,.source-dot[data-citation]{visibility:hidden !important;}',
      });
      await page.screenshot({
        path: dir + "/" + name + "-base.png",
        clip,
        caret: "hide",
        animations: "disabled",
      });
      await cover.evaluate((el) => el.remove());
    }
    shots[name] = { width, height, clip, ...meta };
    console.log(format, name, width, height);
  };
  const size = async (w, h) => {
    width = w;
    height = h;
    await page.setViewportSize({ width, height });
    await frames();
  };
  const click = async (name) => {
    await button(name).click();
    await frames();
  };
  const close = async (selector) => {
    await page.keyboard.press("Escape");
    await page.locator(selector).waitFor({ state: "detached" });
    await frames();
  };
  const nav = async (name) => {
    if (width < 981) await click("Menu");
    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name, exact: true })
      .click();
    await frames();
  };
  const context = {
    page: ".page-title",
    clock: ".flight-clock",
    route: ".route",
    journey: ".journey",
    event: ".event-detail",
    step: ".slider",
    btn: ".page-actions button",
    title: ".mission-log h2",
  };
  await size(1280, 812);
  // A returning visitor has completed the one-time introduction.
  await page.addInitScript(() =>
    localStorage.setItem("flightpath-introduction-v1", "seen"),
  );
  await page.goto(origin + "/");
  await wait(".launch-cta");
  const home = {
    hero: ".launch-copy",
    heading: ".launch-copy h1",
    product: ".launch-copy p",
    brand: "header",
    nav: "#site-navigation",
    timeline: "#site-navigation a:nth-child(3)",
    lm: ".label-aquarius",
  };
  await shot("home", home);
  await nav("Timeline");
  await wait(".flight-clock");
  if (narrow) await size(620, 954);
  await shot("timeline", context);
  await click("Radio search");
  await wait(".radio-hit");
  const air = {
    modal: ".radio-search",
    title: ".radio-search .dialog-title",
    tags: ".radio-tags.shortcuts",
    shortcut: ".radio-tags.shortcuts button:nth-child(2)",
    field: ".radio-field",
    clock: ".radio-clock",
    nav: ".radio-nav",
    next: ".radio-nav .primary",
    lhs: ".radio-comparison section:first-child",
    exact: ".radio-comparison h3",
    status: ".radio-comparison section:first-child .note",
  };
  const airSize = () => size(narrow ? 540 : 1040, 1060);
  await airSize();
  await shot("radio", air);
  await click("Venting");
  await wait(".radio-hit");
  assert.equal(
    await page.getByLabel("Search spoken words").inputValue(),
    "venting something",
  );
  await shot("words", air);
  await click("Next mention");
  await wait(".radio-call");
  await wait(".radio-hit");
  const stamps = () => page.locator(".radio-call time").allInnerTexts();
  assert.deepEqual(await stamps(), ["056:09:07"]);
  assert.match(await page.locator(".radio-call").innerText(), /A2239/);
  const call = {
    ...air,
    crew: ".radio-call",
    stamp: ".radio-call time",
    phrase: ".radio-call mark",
  };
  await shot("crew", call, [["phrase", ".radio-call p", "venting something"]]);
  await click("Next mention");
  await wait(".radio-call:nth-of-type(2)");
  await wait(".radio-hit");
  assert.deepEqual(await stamps(), ["056:09:16", "056:09:07"]);
  assert.match(await page.locator(".radio-call").first().innerText(), /F777/);
  const mission = {
    ...air,
    crew: ".radio-call:nth-of-type(2)",
    flight: ".radio-call",
    flightTime: ".radio-call time",
    crewTime: ".radio-call:nth-of-type(2) time",
    ask: ".radio-more button",
  };
  const phrases = [
    ["heard", ".radio-call p", "venting something"],
    ["seen", ".radio-call:nth-of-type(2) p", "venting something"],
  ];
  await shot("calls", mission, phrases);
  assert.match(
    await page.locator(mission.status).first().innerText(),
    /9 seconds apart/,
  );
  const toGraph = button("What was venting into space?");
  await toGraph.scrollIntoViewIfNeeded();
  await shot("ask", mission, phrases);
  await click("What was venting into space?");
  await button("Compare methods").waitFor();
  const graphSize = () => size(narrow ? 1024 : 1280, narrow ? 860 : 818);
  await graphSize();
  const chart = {
    chart: ".graph-stage",
    panel: ".rail",
    question: ".question",
    tabs: ".method-tabs",
    answers: ".answers",
    compare: ".answer-actions button",
    first: ".answers>div:nth-child(1)",
    second: ".answers>div:nth-child(2)",
    third: ".answers>div:nth-child(3)",
    next: ".detail-body>button",
  };
  const edges = async (ids) => {
    await page.waitForFunction(
      () =>
        document.querySelectorAll('.edge-line[stroke="#fff"][opacity="1"]')
          .length === 3,
    );
    const paths = await page
      .locator('.edge-line[stroke="#fff"][opacity="1"]')
      .evaluateAll((els) =>
        els.map((e) => e.closest("[data-edge]").dataset.edge),
      );
    assert.deepEqual(paths.sort(), [...ids].sort());
  };
  await edges(["R75", "R76", "R77"]);
  await shot("vent", chart);
  await click("Compare methods");
  await wait(".overlap summary");
  const tableSize = () => size(narrow ? 560 : 1056, 1100);
  await tableSize();
  const methods = {
    modal: ".comparison",
    title: ".comparison .dialog-title",
    q: ".comparison h3",
    expand: ".overlap summary",
  };
  await shot("methods", methods);
  await page.locator(".overlap summary").click();
  await wait(".overlap button");
  const rows = await page
    .locator(".overlap tbody tr")
    .evaluateAll((els) =>
      els.map((row) => [
        row.querySelector(".ref-code").textContent,
        ...[...row.querySelectorAll("td")]
          .slice(1)
          .map((d) => Boolean(d.querySelector("svg"))),
      ]),
    );
  assert.deepEqual(rows[0], ["B4633", true, true, true, false]);
  assert.deepEqual(
    rows.filter((r) => r.at(-1)).map((r) => r[0]),
    ["A5897", "A6821"],
  );
  await shot("matrix", {
    ...methods,
    table: ".overlap table",
    head: ".overlap thead",
    board: ".overlap tbody tr",
    ref: ".overlap tbody button",
    basic: ".overlap th:last-child",
    localCheck: ".overlap tbody tr:first-child td:nth-child(2) svg",
    globalCheck: ".overlap tbody tr:first-child td:nth-child(3) svg",
    driftCheck: ".overlap tbody tr:first-child td:nth-child(4) svg",
    aCheck: ".overlap tbody tr:nth-child(5) td:nth-child(5) svg",
    bCheck: ".overlap tbody tr:nth-child(6) td:nth-child(5) svg",
    a: ".overlap tbody tr:nth-child(5)",
    b: ".overlap tbody tr:nth-child(6)",
  });
  await page.locator(".overlap button").filter({ hasText: "B4633" }).click();
  const source = {
    modal: ".reader",
    head: ".reader .source-heading",
    ref: ".reader .ref-code",
    title: ".reader h3",
    text: ".reader .report-text",
    close: ".reader .dialog-title button",
  };
  const report = async (name, id, quotes) => {
    await wait(".reader .report-text");
    assert.equal(
      await page.locator(".reader .source-heading .ref-code").innerText(),
      id,
    );
    await shot(
      name,
      source,
      quotes.map(([key, s]) => [key, ".reader .report-text", s]),
    );
  };
  // This real responsive width keeps both tank numbers and the three quoted
  // phrases on their respective lines in the source reader.
  await size(591, 1100);
  await report("oxygen", "B4633", [
    ["tank2", "oxygen tank no. 2"],
    ["gas", "oxygen escaping from the tank"],
    [
      "leak",
      "a relatively slow leak in oxygen tank no. 1 or its lines or valves.",
    ],
  ]);
  for (const rects of Object.values(shots.oxygen.marks))
    assert.equal(rects.length, 1);
  await close(".reader");
  await close(".comparison");
  await graphSize();
  await click("New question");
  const field = page.getByRole("textbox", { name: "Ask about Apollo 13" });
  await field.click();
  const compose = {
    heading: ".ask-heading",
    box: ".composer",
    input: ".composer textarea",
    send: ".composer .send",
  };
  const typing = async (n) =>
    shot("type-" + n, compose, [], { x: 0, y: 0, width: 440, height: 460 });
  const followup = "How did oxygen loss affect power?";
  await typing(0);
  for (let i = 0; i < followup.length; i++) {
    await field.pressSequentially(followup[i]);
    if (!draft || followup[i] === " " || i === followup.length - 1)
      await typing(i + 1);
  }
  assert.equal(await field.inputValue(), followup);
  await click("Ask the graph");
  await button("Compare methods").waitFor();
  await edges(["R81", "R79", "R87"]);
  const inlet = '.answers [aria-label^="Open source B5216"]',
    lifeboat = '.answers [aria-label^="Open source B7186"]';
  await shot("power", { ...chart, inlet, lifeboat }, [
    ["elements", ".answers", "oxygen and hydrogen"],
    ["time", ".answers", "about three minutes"],
  ]);
  await page.locator(inlet).first().click();
  await tableSize();
  await report("valves", "B5216", [
    [
      "valves",
      "closed valves in the oxygen supply lines to fuel cells 1 and 3.",
    ],
    ["time", "ceased to provide power in about 3 minutes"],
  ]);
  await close(".reader");
  await graphSize();
  await page.locator(lifeboat).first().click();
  await tableSize();
  await report("boat", "B7186", [
    [
      "boat",
      'use the lunar module (LM) as a "lifeboat" for the return to Earth.',
    ],
  ]);
  await close(".reader");
  await graphSize();
  await nav("Timeline");
  await wait(".flight-clock");
  if (narrow) await size(684, 880);
  await shot("coast", context);
  await page.getByRole("slider", { name: "Mission event" }).press("End");
  await page
    .getByText("Safe in the Pacific", { exact: true })
    .first()
    .waitFor();
  await shot("safe", context);
  await size(1280, 812);
  await nav("Overview");
  await wait(".label-aquarius");
  await click("Aquarius");
  await wait(".craft-info");
  await shot("lander", {
    info: ".craft-info",
    description: ".craft-info .scroll-dialog",
  });
  assert.deepEqual(errors, []);
  assert.equal(api.filter((x) => x === "/api/ask").length, 2);
  assert.equal(api.filter((x) => x === "/api/compare").length, 1);
  await writeFile(
    dir + "/shots.json",
    JSON.stringify({ dpr, shots, api }, null, 1),
  );
  await page.close();
}
try {
  for (const name of ["wide", "feed"])
    if (!process.argv.includes("--feed") || name === "feed") await film(name);
} finally {
  await browser.close();
}
