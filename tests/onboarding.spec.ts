import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { readFileSync } from "node:fs";
import type { Graph, Passage } from "../src/model";

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const link = (page: Page, name: string) =>
  page.getByRole("link", { name, exact: true });
const title = (page: Page) => page.getByRole("heading", { level: 1 });
const archive: Passage[] = JSON.parse(
  readFileSync("public/archive.json", "utf8"),
);
const graph: Graph = JSON.parse(readFileSync("public/graph.json", "utf8"));
const source = (id: string) => archive.find((p) => p.id === id)!;
const normalize = (s: string) =>
  s.replaceAll("’", "'").replace(/[“”…]/g, "").replace(/\s+/g, " ").trim();
const audit = async (page: Page) => {
  const result = await new AxeBuilder({ page })
    .withTags([
      "wcag2a",
      "wcag2aa",
      "wcag21a",
      "wcag21aa",
      "wcag22aa",
      "best-practice",
    ])
    .analyze();
  expect(
    result.violations.map((v) => [
      v.id,
      v.nodes.map((n) => [n.target, n.failureSummary]),
    ]),
  ).toEqual([]);
};

test("a cold visit teaches through real records before loading the graph", async ({
  page,
}) => {
  const heavy: string[] = [];
  page.on("request", (r) => {
    const path = new URL(r.url()).pathname;
    if (/(^\/api\/|\.json$|\.mp4$|\/assets\/(App|crew|patch)-)/.test(path))
      heavy.push(path);
  });
  await page.goto("/");
  await expect(title(page)).toHaveText("Apollo 13");
  await expect(page.locator(".launch-copy p")).toHaveCount(1);
  await expect(page.locator(".launch-copy dl")).toHaveCount(0);
  await expect(button(page, "Start exploring")).toBeInViewport({ ratio: 1 });
  await button(page, "Start exploring").click();
  await expect(title(page)).toBeFocused();
  await expect(page).toHaveTitle(/Introduction 1 of 3/);
  await expect(
    page.getByRole("link", { name: /Microsoft GraphRAG/ }),
  ).toHaveAttribute("href", "https://github.com/microsoft/graphrag");
  await button(page, "Next").click();
  const transmissions = archive.reduce((n, p) => n + (p.rows?.length ?? 0), 0);
  await expect(page.locator(".intro-copy")).toContainText(
    transmissions.toLocaleString("en-US"),
  );
  const excerpt = normalize(await page.locator("blockquote").innerText());
  expect(normalize(source("A5995").rows![0][2])).toContain(excerpt);
  await button(page, "Back").click();
  await expect(title(page)).toHaveText("Meet Microsoft GraphRAG");
  await button(page, "Next").click();
  await page.reload();
  await expect(title(page)).toHaveText("Inside Apollo 13");
  await button(page, "Next").click();
  await expect(page).toHaveURL(/#intro\/3$/);
  const proof = button(page, "1 Open source");
  await proof.focus();
  await page.keyboard.press("Enter");
  const hide = button(page, "1 Hide source");
  await expect(hide).toBeFocused();
  await expect(hide).toHaveAttribute("aria-expanded", "true");
  expect(normalize(source("B7367").text!)).toContain(
    normalize(await page.locator("#sample-report blockquote").innerText()),
  );
  await hide.click();
  await expect(page.locator("#sample-report")).toBeHidden();
  expect(heavy).toEqual([]);
  await button(page, "Open Explorer").click();
  await expect(page).toHaveURL(/#explorer$/);
  await expect(page.locator(".story-node")).toHaveCount(4);
  const pictures = page.locator('.story-node image.portrait[opacity="1"]');
  await expect(pictures).toHaveCount(4);
  const bytes = await page.evaluate(() =>
    (performance.getEntriesByType("resource") as PerformanceResourceTiming[])
      .filter((entry) => /\/(crew|patch)-.+\.webp$/.test(entry.name))
      .map((entry) => entry.encodedBodySize),
  );
  expect(bytes).toHaveLength(4);
  expect(bytes.reduce((sum, size) => sum + size, 0)).toBeLessThan(100_000);
  await expect(title(page)).toHaveText("How did duct tape save lives?");
  await expect(title(page)).toBeFocused();
  expect(heavy).toContain("/graph.json");
  expect(heavy).not.toContain("/api/ask");
  await expect(
    page.locator(".workspace,.rail,.map-node,.graph-tools"),
  ).toHaveCount(0);
  await page.goBack();
  await expect(button(page, "Open Explorer")).toBeVisible();
  await page.reload();
  await button(page, "Open Explorer").click();
  await expect(title(page)).toHaveText("Ask the graph");
  await link(page, "How it works").click();
  await button(page, "About").click();
  await expect(page.locator(".guide-stats dd")).toHaveText([
    archive.length.toLocaleString("en-US"),
    String(graph.nodes.length),
    String(graph.edges.length),
    String(graph.groups.length),
  ]);
  await button(page, "Replay introduction").click();
  await expect(page).toHaveURL(/#intro$/);
  await button(page, "Skip intro").click();
  await expect(page.locator(".map-node")).toHaveCount(14);
});

test("navigation opens shareable sections in a new tab without moving the original page", async ({
  page,
  context,
}) => {
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Main" });
  const links = await nav
    .getByRole("link")
    .evaluateAll((items) => items.map((a) => a.getAttribute("href")));
  expect(links).toEqual([
    "/",
    "/#explorer",
    "/#timeline",
    "/#archive",
    "/#lab",
    "/#guide",
  ]);
  const opened = context.waitForEvent("page");
  await link(page, "Timeline").click({ modifiers: ["ControlOrMeta"] });
  const timeline = await opened;
  await expect(title(timeline)).toHaveText("Mission timeline");
  await expect(title(page)).toHaveText("Apollo 13");
  await timeline.close();
  await link(page, "Explorer").press("Enter");
  await expect(title(page)).toHaveText("Meet Microsoft GraphRAG");
  await link(page, "Flightpath home").click();
  await expect(title(page)).toHaveText("Apollo 13");
});

test("cold Explorer links support Skip, reload and unavailable storage", async ({
  page,
}) => {
  await page.addInitScript(() =>
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new DOMException("Unavailable", "SecurityError");
      },
    }),
  );
  await page.goto("/#explorer");
  await expect(page).toHaveURL(/#intro$/);
  await button(page, "Skip intro").click();
  await expect(title(page)).toHaveText("Ask the graph");
  await link(page, "Overview").click();
  await button(page, "Open Explorer").click();
  await expect(title(page)).toHaveText("Ask the graph");
  await page.reload();
  await expect(title(page)).toHaveText("Meet Microsoft GraphRAG");
  await button(page, "Back").click();
  await expect(button(page, "Start exploring")).toBeVisible();
});

test("a fresh timeline visitor can carry a question through the introduction", async ({
  page,
}) => {
  await page.goto("/#timeline");
  await page.getByLabel("Mission event", { exact: true }).press("End");
  await button(page, "Where did Apollo 13 splash down?").click();
  await expect(title(page)).toContainText("GraphRAG");
  await button(page, "Skip intro").click();
  await expect(page.locator(".answers")).toContainText("Pacific");
  await link(page, "Overview").click();
  await button(page, "Open Explorer").click();
  await expect(page.locator(".question")).toContainText("splash down");
});

test("the charts and model exercises only download when opened", async ({
  page,
}) => {
  const requested = new Set<string>();
  page.on("request", (req) => {
    const path = new URL(req.url()).pathname;
    if (path.endsWith(".json")) requested.add(path);
  });

  await page.goto("/#timeline");
  await expect(page.locator(".flight-clock")).toBeVisible();
  expect(requested.has("/telemetry.json")).toBe(false);
  await button(page, "Telemetry").click();
  await expect(page.getByLabel("Telemetry sample")).toBeVisible();
  expect(requested.has("/telemetry.json")).toBe(true);
  await page.keyboard.press("Escape");

  await link(page, "How it works").click();
  await expect(page.locator(".radio-example")).toBeVisible();
  expect(requested.has("/evaluation.json")).toBe(false);
  await button(page, "Evaluation").click();
  await expect(page.locator(".scorecard")).toBeVisible();
  expect(requested.has("/evaluation.json")).toBe(true);

  await link(page, "Index lab").click();
  await expect(page.locator(".lab-plot")).toBeVisible();
  expect(requested.has("/model-study.json")).toBe(false);
  await button(page, "Model audit").click();
  await expect(page.locator(".fact-check")).toBeVisible();
  expect(requested.has("/model-study.json")).toBe(true);
  expect(requested.has("/model-methods.json")).toBe(false);
  await button(page, "Search replay").click();
  await expect(page.locator(".recorded")).toBeVisible();
  expect(requested.has("/model-methods.json")).toBe(true);
});

test("an interrupted graph load can be retried without repeating onboarding", async ({
  page,
}) => {
  await page.route("**/graph.json", (route) => route.abort(), { times: 1 });
  await page.goto("/#intro");
  await button(page, "Skip intro").click();
  await expect(title(page)).toHaveText("Mission data unavailable");
  await button(page, "Retry").click();
  await expect(page.locator(".map-node")).toHaveCount(14);
});

test("a failed archive download can be retried inside the tour without losing the report or answer", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route(
    "**/archive.json",
    (route) => route.abort("connectionreset"),
    { times: 1 },
  );
  await page.goto("/#intro/3");
  await button(page, "Open Explorer").click();
  await button(page, "Ask the graph").click();
  await expect(page.locator(".tour-copy")).toContainText("filters");
  await button(page, "Inspect a link").click();
  await button(page, "See the report").click();
  const reader = page.getByRole("dialog", { name: "Source passage" });
  await expect(reader.getByRole("alert")).toContainText("B7367");
  await expect(
    reader.getByRole("link", { name: "View original record" }),
  ).toHaveAttribute("href", /#L7367$/);
  const retry = reader.getByRole("button", { name: "Retry archive" });
  await expect(retry).toBeInViewport();
  await retry.click();
  await expect(reader.locator("mark")).toContainText("7.5");
  await expect(page.locator(".service-error")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.locator(".tour-tip")).toContainText("4 / 5");
  await button(page, "Exit tour").click();
  await button(page, "Back to answer").click();
  await expect(page.locator(".answers")).toContainText("7.5");
});

test("an incomplete archive can be reloaded without losing a visitor's search", async ({
  page,
}) => {
  await page.route(
    "**/archive.json",
    (route) => route.fulfill({ json: archive.slice(0, 1) }),
    { times: 1 },
  );
  await page.goto("/#archive");
  await expect(page.getByRole("alert")).toContainText(
    "Source archive unavailable",
  );
  const field = page.getByLabel("Search passages");
  await field.fill("A2197");
  await button(page, "Retry archive").click();
  await expect(page.locator(".result-table")).toContainText("A2197");
  await expect(field).toHaveValue("A2197");
});

test("the guided tour keeps the graph visible and accessible through keyboard exit", async ({
  page,
}) => {
  await page.goto("/#intro/3");
  await button(page, "Open Explorer").click();
  const tip = page.getByRole("region", { name: "Guided tour" });
  await expect(title(page)).toBeFocused();
  await expect(tip).toBeInViewport({ ratio: 1 });
  const scene = page.locator(".story-diagram");
  const map = await scene.boundingBox();
  const panel = await tip.boundingBox();
  expect(panel!.x + panel!.width).toBeLessThanOrEqual(map!.x);
  await audit(page);
  await button(page, "Ask the graph").click();
  await expect(page.locator(".tour-copy")).toContainText("filters");
  await expect(title(page)).toBeFocused();
  await audit(page);
  await button(page, "Inspect a link").click();
  await audit(page);
  await button(page, "See the report").click();
  await expect(page.locator(".reader mark")).toContainText("7.5");
  await page.keyboard.press("Escape");
  await expect(title(page)).toBeFocused();
  await expect(tip).toContainText("4 / 5");
  await audit(page);
  await button(page, "View community").click();
  await expect(tip).toContainText("5 / 5");
  await audit(page);
  await button(page, "Back").click();
  await expect(tip).toContainText("4 / 5");
  await tip.getByRole("button", { name: "Back" }).click();
  await expect(tip).toContainText("3 / 5");
  await page.keyboard.press("Escape");
  await expect(tip).toHaveCount(0);
  await expect(button(page, "Guided tour")).toBeFocused();
  await expect(page.locator(".rail")).toContainText("R115");
});

test("home, the spacecraft, video and all introduction steps pass automated accessibility checks", async ({
  page,
}) => {
  test.setTimeout(120000);
  await page.goto("/");
  await audit(page);
  for (const [module, role] of [
    ["Odyssey", "Command module"],
    ["Aquarius", "Lunar module"],
  ]) {
    const target = button(page, module);
    await target.click();
    await expect(page.getByRole("dialog", { name: module })).toContainText(
      role,
    );
    await audit(page);
    await page.keyboard.press("Escape");
    await expect(target).toBeFocused();
  }
  await button(page, "Watch demo").click();
  await expect(page.getByRole("dialog")).toHaveAccessibleName(
    "Apollo 13 walkthrough",
  );
  const player = page.locator("video");
  const cues = readFileSync("docs/flightpath.vtt", "utf8")
    .trim()
    .split(/\r?\n\r?\n/)
    .slice(1);
  if (
    await page.evaluate(() =>
      document
        .createElement("video")
        .canPlayType('video/mp4; codecs="avc1.42E01E"'),
    )
  ) {
    await expect
      .poll(() => player.evaluate((v: HTMLVideoElement) => v.readyState))
      .toBeGreaterThanOrEqual(2);
    await player.evaluate((v: HTMLVideoElement) => {
      v.pause();
      v.textTracks[0].mode = "hidden";
    });
    await expect
      .poll(() =>
        player.evaluate((v: HTMLVideoElement) => v.textTracks[0].cues?.length),
      )
      .toBe(cues.length);
    await button(page, "Read the transcript").click();
    await button(page, "Jump to 00:00").click();
    await expect(player).toBeFocused();
  }
  await expect(page.locator("#transcript li")).toHaveCount(cues.length);
  await audit(page);
  await button(page, "Close dialog").click();
  await expect(player).toHaveCount(0);
  await expect(button(page, "Watch demo")).toBeFocused();
  await link(page, "Explorer").click();
  await audit(page);
  await button(page, "Next").click();
  await audit(page);
  await button(page, "Next").click();
  await button(page, "1 Open source").click();
  await audit(page);
});

test("video failure leaves a complete text walkthrough and doesn't interrupt entry", async ({
  page,
}) => {
  await page.route(/\.mp4$/, (route) => route.abort());
  await page.goto("/");
  await button(page, "Watch demo").click();
  await expect(page.getByRole("status")).toContainText("Video unavailable");
  await expect(page.locator("#transcript li").last()).toContainText(
    "crew’s own words",
  );
  await page.keyboard.press("Escape");
  await button(page, "Start exploring").click();
  await expect(button(page, "Next")).toBeVisible();
});

test("the mobile menu dismisses by outside tap, Escape or selection and returns focus", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  const menu = button(page, "Menu");
  await menu.click();
  await expect(menu).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Tab");
  await expect(link(page, "Overview")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toBeFocused();
  await expect(menu).toHaveAttribute("aria-expanded", "false");
  await menu.click();
  await page.mouse.click(10, 700);
  await expect(menu).toHaveAttribute("aria-expanded", "false");
  await menu.click();
  await link(page, "Timeline").click();
  await expect(title(page)).toBeFocused();
  await button(page, "Guided tour").click();
  await expect(title(page)).toContainText("GraphRAG");
  await button(page, "Skip intro").click();
  await expect(page.locator(".tour-actions")).toBeInViewport({ ratio: 1 });
  await button(page, "Ask the graph").click();
  await expect(page.locator(".tour-copy")).toContainText("filters");
  await expect(page.locator(".tour-actions")).toBeInViewport({ ratio: 1 });
  await button(page, "Exit tour").click();
  await expect(page.locator(".answers")).toBeVisible();
  const graphLink = button(page, "View graph");
  const answerLink = button(page, "View answer");
  await expect(answerLink).toHaveAttribute("aria-current", "location");
  await graphLink.click();
  await expect(graphLink).toHaveAttribute("aria-current", "location");
  await expect(page.locator(".graph-stage")).toBeInViewport({ ratio: 1 });
  await expect(page.locator(".source-dot[data-citation]")).toHaveCount(7);
  await expect(page.locator(".source-dot[data-source=B7367]")).toHaveAttribute(
    "data-citation",
    "6",
  );
  await answerLink.click();
  await expect(page.locator(".answers")).toBeInViewport();
  await expect(
    page.getByRole("button", { name: "Open source B7367 · citation 6" }),
  ).toBeInViewport();
  await expect(page.locator(".tour-tip")).toHaveCount(0);
  await menu.click();
  await page.setViewportSize({ width: 1080, height: 800 });
  await expect(menu).toBeHidden();
  await expect(page.locator(".menu-toggle")).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  await expect(link(page, "Overview")).toBeVisible();
});

test("the overview, introductory steps and graph controls reflow at small and intermediate widths", async ({
  page,
}) => {
  test.setTimeout(90000);
  const screens = [
    [320, 568],
    [375, 667],
    [390, 844],
    [740, 390],
    [768, 1024],
    [820, 730],
    [981, 670],
    [1181, 720],
    [1366, 768],
    [1920, 1080],
  ];
  async function check(selector: string) {
    await page.evaluate(() => document.fonts.ready);
    const problems = await page.evaluate((selector) => {
      const clipped: string[] = [];
      const width = document.documentElement.clientWidth;
      if (document.documentElement.scrollWidth > width)
        clipped.push("document overflow");
      const targets = Array.from(
        document.querySelectorAll<HTMLElement>(selector),
      ).filter((el) => el.offsetWidth > 0);
      for (const el of targets) {
        const { left, right, top, bottom } = el.getBoundingClientRect();
        if (left < -0.75 || right > width + 0.75)
          clipped.push("horizontal clipping " + el.innerText);
        if (el.scrollWidth > el.clientWidth + 1)
          clipped.push("inner overflow " + el.innerText);
        if (el.matches("button,a") && bottom - top < 24)
          clipped.push("small target " + el.innerText);
        if (
          targets.some((next) => {
            if (next === el || el.contains(next) || next.contains(el))
              return false;
            const box = next.getBoundingClientRect();
            return (
              Math.min(right, box.right) - Math.max(left, box.left) > 1 &&
              Math.min(bottom, box.bottom) - Math.max(top, box.top) > 1
            );
          })
        )
          clipped.push("overlap " + el.innerText);
      }
      return clipped;
    }, selector);
    expect(
      problems,
      JSON.stringify(page.viewportSize()) + " " + page.url(),
    ).toEqual([]);
  }
  for (const [width, height] of screens) {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await check("header button,header a,.launch button");
    if (height >= 650)
      await expect(button(page, "Start exploring")).toBeInViewport({
        ratio: 1,
      });
  }
  for (const step of ["intro", "intro/2", "intro/3"]) {
    await page.goto("/#" + step);
    await expect(title(page)).toBeVisible();
    await expect(page.locator(".intro-copy p")).toHaveCount(1);
    for (const [width, height] of screens) {
      await page.setViewportSize({ width, height });
      await check("header button,header a,.onboarding button,.onboarding a");
    }
  }
  await button(page, "Explore on my own").click();
  await expect(page.locator(".map-node")).toHaveCount(14);
  for (const [width, height] of screens) {
    await page.setViewportSize({ width, height });
    await check(
      "header button,header a,.graph-tools button,.legend button,.map-actions button",
    );
  }
});

test("Escape closes only the topmost control during a keyboard tour", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/#intro/3");
  await button(page, "Open Explorer").click();
  const tip = page.locator(".tour-stage");
  await expect(title(page)).toBeFocused();
  const menu = button(page, "Menu");
  await menu.click();
  await page.keyboard.press("Escape");
  await expect(menu).toBeFocused();
  await expect(tip).toBeVisible();
  const lovell = button(page, "About Jim Lovell");
  await lovell.click();
  const peek = page.getByRole("dialog", { name: "Jim Lovell" });
  await expect(peek).toBeVisible();
  await peek.locator(".citation").first().click();
  await expect(page.locator(".reader")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(peek).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(lovell).toBeFocused();
  await expect(tip).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(tip).toHaveCount(0);
  const expand = button(page, "Expand graph");
  await expand.click();
  const graph = page.getByRole("dialog", {
    name: "Interactive knowledge graph",
  });
  await expect(graph).toBeVisible();
  await expect(button(page, "Exit full screen")).toBeFocused();
  await expect(page.locator("header")).toHaveJSProperty("inert", true);
  await page.keyboard.press("/");
  await expect(page.getByLabel("Search the graph")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(button(page, "Search entities")).toBeFocused();
  await expect(graph).toBeVisible();
  await button(page, "Show all 65").focus();
  await page.keyboard.press("Tab");
  await expect(button(page, "Explore Apollo 13")).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(button(page, "Show all 65")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(graph).toHaveCount(0);
  await expect(expand).toBeFocused();
  await expect(page.locator("header")).toHaveJSProperty("inert", false);
  await expect(tip).toHaveCount(0);
});

test("mobile spacecraft use touch targets and landscape keeps Start visible", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({
    baseURL,
    hasTouch: true,
    isMobile: true,
    viewport: { width: 375, height: 667 },
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  try {
    await page.goto("/");
    // At 1x, the narrow screen should fetch a single compact illustration.
    // The full-size copy is still available for the widescreen overview.
    const hero = await page
      .locator(".orbit-art img")
      .evaluate(async (image: HTMLImageElement) => {
        await image.decode();
        return {
          src: image.currentSrc,
          urls: performance
            .getEntriesByType("resource")
            .filter((entry) => entry.name.includes("lunar-orbit"))
            .map((entry) => entry.name),
        };
      });
    expect(hero.urls).toEqual([hero.src]);
    const resource = await context.request.get(hero.src);
    expect(resource.headers()["cache-control"]).toContain("immutable");
    expect((await resource.body()).length).toBeLessThan(100_000);
    for (const craft of ["Odyssey", "Aquarius"]) {
      const hotspot = button(page, craft);
      const box = await hotspot.boundingBox();
      expect(box?.width).toBeGreaterThanOrEqual(44);
      expect(box?.height).toBeGreaterThanOrEqual(44);
      await hotspot.tap();
      await expect(page.getByRole("dialog", { name: craft })).toBeVisible();
      await button(page, "Close dialog").tap();
    }
    for (const [width, height] of [
      [568, 320],
      [740, 390],
      [844, 390],
    ]) {
      await page.setViewportSize({ width, height });
      await expect(button(page, "Start exploring")).toBeInViewport({
        ratio: 1,
      });
    }
    await button(page, "Start exploring").tap();
    await button(page, "Skip intro").tap();
    await expect(page.locator(".map")).toBeVisible();
  } finally {
    await context.close();
  }
});

test("when scripts are disabled there is a readable route to the walkthrough", async ({
  browser,
  baseURL,
}) => {
  const page = await browser.newPage({ baseURL, javaScriptEnabled: false });
  try {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeInViewport();
    await expect(
      page.getByRole("link", { name: /illustrated walkthrough/ }),
    ).toHaveAttribute("href", /docs\/walkthrough.md$/);
  } finally {
    await page.close();
  }
});

test("system colors keep diagrams, selections and the timeline slider legible", async ({
  page,
}) => {
  await page.emulateMedia({ forcedColors: "active", colorScheme: "light" });
  await page.goto("/#intro");
  const checkPalette = async (label: string, line: string) => {
    const [ink, canvas] = await page.evaluate(() => {
      const probe = document.createElement("span");
      probe.style.cssText = "color:CanvasText;background:Canvas";
      document.body.append(probe);
      const style = getComputedStyle(probe);
      const colors = [style.color, style.backgroundColor];
      probe.remove();
      return colors;
    });
    expect(ink).not.toBe(canvas);
    const text = page.locator(label).first();
    await expect(text).toHaveCSS("fill", ink);
    await expect(text).toHaveCSS("stroke", canvas);
    await expect(page.locator(line).first()).toHaveCSS("stroke", ink);
  };
  await checkPalette(
    ".connection-figure text",
    ".connection-figure svg > path",
  );
  await button(page, "Skip intro").click();
  await checkPalette(".map .graph-label", ".map .node-glyph svg");
  await button(page, "How did duct tape save lives?").click();
  await expect(page.locator(".answers")).toBeVisible();
  for (const colorScheme of ["dark", "light"] as const) {
    await page.emulateMedia({ forcedColors: "active", colorScheme });
    await checkPalette(".map .graph-label", '.edge-line[opacity="1"]');
    await expect(button(page, "Local")).toHaveCSS(
      "text-decoration-line",
      "underline",
    );
  }
  await link(page, "Timeline").click();
  await expect(page.getByRole("slider", { name: "Mission event" })).toHaveCSS(
    "opacity",
    "1",
  );
  await button(page, "Guided tour").click();
  await button(page, "Ask the graph").click();
  const tape = page.locator('.story-node[data-node="tape"] .story-core > svg');
  for (const colorScheme of ["dark", "light"] as const) {
    await page.emulateMedia({ forcedColors: "active", colorScheme });
    const fill = await tape
      .locator(":scope > path")
      .evaluate((el) => getComputedStyle(el).fill);
    const stroke = await tape
      .locator(":scope > g")
      .evaluate((el) => getComputedStyle(el).stroke);
    expect(stroke).not.toBe(fill);
    await expect(tape).toHaveCSS("color", stroke);
  }
});
