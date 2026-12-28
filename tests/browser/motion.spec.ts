import { expect, test } from "@playwright/test";
import { tourQuestion as tape } from "../../src/explorer/questions";
import { overviewLinks, overviewPositions } from "../../src/graph/layout";
import { button } from "./helpers";
import { graph } from "./records";

const crew = ".story-node[data-node=apollo]";

for (const viewport of [
  { width: 1440, height: 900, reducedMotion: "no-preference" },
  { width: 390, height: 844, reducedMotion: "reduce" },
] as const) {
  test(`Apollo 13 stays in place when fonts arrive late at ${viewport.width}px`, async ({
    page,
  }) => {
    const { width, height, reducedMotion } = viewport;
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ reducedMotion });
    let release!: () => void;
    const delayed = new Promise<void>((done) => {
      release = done;
    });
    const fonts: string[] = [];
    await page.route("**/*.woff2", async (route) => {
      fonts.push(route.request().url());
      await delayed;
      await route.continue();
    });
    const title = page.getByRole("heading", { name: "Apollo 13", exact: true });
    // The full-width h1 box stays fixed even when the visible glyphs jump.
    const measure = () =>
      title.evaluate((heading) => {
        const range = document.createRange();
        range.selectNodeContents(heading);
        const { x, y, width, height } = range.getBoundingClientRect();
        const family = getComputedStyle(heading).fontFamily;
        return { x, y, width, height, family };
      });
    try {
      await page.goto("/", { waitUntil: "domcontentloaded" });
      await expect(title).toBeVisible();
      await expect.poll(() => fonts.length).toBe(2);
      const first = await measure();
      // The title should already use its final fallback, even mid-fade.
      expect(first.family).not.toContain("Inter");
      await title.evaluate(async (heading) => {
        await Promise.all([
          ...heading.getAnimations().map((animation) => animation.finished),
          new Promise(requestAnimationFrame),
        ]);
      });
      await expect(title).toHaveCSS("opacity", "1");
      await expect(button(page, "Start exploring")).toBeEnabled();
      expect(await measure()).toEqual(first);
      release();
      await page.waitForLoadState("load");
      await page.evaluate(async () => {
        await document.fonts.ready;
        await new Promise(requestAnimationFrame);
      });
      expect(await measure()).toEqual(first);
      expect(new Set(fonts).size).toBe(2);
    } finally {
      release();
    }
  });
}

test("the first graph is one connected tree in the reviewed index", () => {
  const seen = new Set(["apollo"]);
  for (const id of overviewLinks) {
    const edge = graph.edges.find((e) => e.id === id)!;
    expect(
      [edge.source, edge.target].filter((key) => seen.has(key)),
    ).toHaveLength(1);
    seen.add(edge.source);
    seen.add(edge.target);
  }
  expect([...seen].sort()).toEqual(Object.keys(overviewPositions).sort());
});

test.describe("cinematic navigation", () => {
  test.use({ reducedMotion: "no-preference" });
  test("the opening reveals the crew in order and never flashes the full workspace", async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("/");
    await expect(page.locator(".orbit-photo")).toHaveCSS(
      "animation-name",
      "orbit-light",
    );
    await button(page, "Start exploring").click();
    await expect(page.locator(".intro-route")).toHaveCSS(
      "animation-name",
      "trace-link",
    );
    await button(page, "Next").click();
    await expect(page.locator("main h1")).toHaveText("Inside Apollo 13");
    await button(page, "Next").click();
    await page.evaluate(() => {
      new MutationObserver((records) => {
        for (const record of records)
          for (const item of record.addedNodes)
            if (
              item instanceof Element &&
              (item.matches(".workspace") || item.querySelector(".graph-stage"))
            )
              document.documentElement.dataset.flashed = "yes";
      }).observe(document.body, { childList: true, subtree: true });
    });
    // Sample the rendered keyframes without depending on CI frame timing.
    const pause = await page.addStyleTag({
      content:
        ".story-wire path,.story-core {animation-play-state:paused!important}",
    });
    await button(page, "Open Explorer").click();
    await expect(page.locator(crew)).toHaveCount(1);
    const sample = await page.evaluate(() => {
      const paths = [...document.querySelectorAll(".story-wire .link-rest")];
      function seek(el: Element, ms: number) {
        const a = el.getAnimations()[0];
        a.currentTime = ms;
        return getComputedStyle(el);
      }
      const offsets = paths.map((el) =>
        parseFloat(seek(el, 310).strokeDashoffset),
      );
      const lights = [...document.querySelectorAll(".story-wire .link-light")];
      const peak = Number(seek(lights[0], 320).opacity);
      const portraits = [
        ...document.querySelectorAll(".story-node .story-core"),
      ];
      const start = portraits.map((el) => Number(seek(el, 310).opacity));
      const end = portraits.map((el) => Number(seek(el, 1600).opacity));
      return {
        offsets,
        peak,
        start,
        end,
        flash: document.documentElement.dataset.flashed || "",
      };
    });
    expect(sample.flash).toBe("");
    expect(sample.offsets).toHaveLength(3);
    expect(sample.offsets[0]).toBeGreaterThan(0);
    expect(sample.offsets[0]).toBeLessThan(sample.offsets[1]);
    expect(sample.offsets[1]).toBeLessThan(sample.offsets[2]);
    expect(sample.peak).toBeGreaterThan(0.5);
    expect(sample.start[0]).toBeGreaterThan(0.5);
    expect(sample.start.slice(1)).toEqual([0, 0, 0]);
    expect(sample.end).toEqual([1, 1, 1, 1]);
    await pause.evaluate((el) => (el as HTMLStyleElement).remove());
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => {
      document.addEventListener("transitionrun", (event) => {
        if (
          event.propertyName === "transform" &&
          event.target instanceof Element &&
          event.target.matches(".map-node")
        )
          document.documentElement.dataset.repositioned = "yes";
      });
    });
    await button(page, "Exit tour").click();
    await expect(page.locator(".edge-line")).toHaveCount(13);
    await expect(page.locator(".map-node")).toHaveCount(14);
    await expect(page.locator('.map-node[data-node="apollo"]')).toBeInViewport({
      ratio: 1,
    });
    await expect
      .poll(() => page.evaluate(() => document.getAnimations().length))
      .toBe(0);
    await expect(page.locator("html")).not.toHaveAttribute(
      "data-repositioned",
      "yes",
    );
    const toolbar = page.locator(".legend");
    const before = await toolbar.boundingBox();
    await button(page, "Show all 65").click();
    await expect(page.locator(".map-node")).toHaveCount(65);
    await expect(button(page, "Show highlights")).toHaveAttribute(
      "aria-busy",
      "false",
    );
    await expect(page.locator(".link-layer")).toHaveCSS(
      "animation-name",
      "starlight",
    );
    expect(await toolbar.boundingBox()).toEqual(before);
    await button(page, "Show highlights").click();
    await expect(page.locator(".map-node")).toHaveCount(14);
    await expect
      .poll(() => page.evaluate(() => document.getAnimations().length))
      .toBe(0);
    expect(errors).toEqual([]);
  });

  test("a real answer eases the camera, respects interruption, and leaves each citation clickable", async ({
    page,
  }) => {
    await page.goto("/#intro");
    await button(page, "Skip intro").click();
    await expect(page.locator(".map-node")).toHaveCount(14);
    const layer = page.locator(".map > g").first();
    // Observe and pause the actual Web Animation at an intermediate transform.
    await page.evaluate(() => {
      const animate = Element.prototype.animate;
      Element.prototype.animate = function (frames, opts) {
        const flight = animate.call(this, frames, opts);
        if (this.matches(".map > g")) {
          flight.pause();
          flight.currentTime = 105;
        }
        return flight;
      };
    });
    await button(page, tape).click();
    const badges = page.locator(".source-dot[data-citation]");
    await expect(badges).toHaveCount(7);
    await expect
      .poll(() => layer.evaluate((el) => el.getAnimations().length))
      .toBe(1);
    const progress = await layer.evaluate((el) => {
      const g = el as SVGGElement;
      return [
        g.getCTM()!.a,
        Number(g.getAttribute("transform")!.split("scale(")[1].slice(0, -1)),
      ];
    });
    expect(progress[0]).toBeGreaterThan(1);
    expect(progress[0]).toBeLessThan(progress[1]);
    await button(page, "Zoom out").click();
    const scale = await layer.evaluate((el) => (el as SVGGElement).getCTM()!.a);
    expect(scale).toBeCloseTo(progress[0] * 0.8, 3);
    await button(page, "Focus selection").click();
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect
      .poll(() => layer.evaluate((el) => el.getAnimations().length))
      .toBe(0);
    await expect
      .poll(() => layer.evaluate((el) => (el as SVGGElement).getCTM()!.a))
      .toBeCloseTo(progress[1], 3);
    await page
      .locator('.source-dot[data-citation="6"]')
      .locator("circle:last-of-type")
      .click();
    await expect(page.locator(".reader .ref-code")).toHaveText("B7367");
  });

  test("scrubbing the timeline follows the route and keeps the live region mounted", async ({
    page,
  }) => {
    const time = new Date("2026-04-11T12:00:00Z");
    await page.clock.install({ time });
    await page.clock.pauseAt(new Date(time.getTime() + 1000));
    await page.goto("/#timeline");
    const slider = page.getByRole("slider", { name: "Mission event" });
    const log = await page.locator(".event-detail").elementHandle();
    const position = () =>
      page.locator(".route-trail + g").evaluate((g) => {
        const { e: x, f: y } = (g as SVGGElement).transform.baseVal.getItem(
          0,
        ).matrix;
        return { x, y };
      });
    const start = await position();
    await slider.press("End");
    await page.clock.runFor(144);
    const mid = await position();
    expect(mid.y).toBeGreaterThan(start.y);
    expect(Math.hypot((mid.x - 348) / 297, (mid.y - 106) / 71)).toBeCloseTo(
      1,
      4,
    );
    // Reverse the trip before it reaches Earth.
    await slider.press("Home");
    expect(await position()).toEqual(mid);
    await page.clock.runFor(800);
    expect((await position()).x).toBeLessThan(mid.x);
    await expect(slider).toBeFocused();
    expect(await log.evaluate((el) => el.isConnected)).toBe(true);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await slider.press("End");
    const final = await position();
    await page.clock.runFor(800);
    expect(await position()).toEqual(final);
    expect(final.y).toBeGreaterThan(106);
  });

  test("a phone keeps the answer flush with its navigation as the text arrives", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/#intro");
    await button(page, "Skip intro").click();
    await expect(page.locator(".map-node")).toHaveCount(14);
    await button(page, tape).click();
    await expect(page.locator(".answers")).toContainText("7.5");
    const gap = await page.locator(".rail").evaluate(async (panel) => {
      const nav = document.querySelector(".panel-links")!;
      const text = panel.querySelector(".detail-body")!;
      await Promise.all(
        text
          .getAnimations({ subtree: true })
          .map((animation) => animation.finished),
      );
      return (
        panel.getBoundingClientRect().top - nav.getBoundingClientRect().bottom
      );
    });
    expect(Math.abs(gap)).toBeLessThan(1);
    await expect(button(page, "New question")).toBeInViewport({ ratio: 1 });
    await button(page, "View graph").click();
    await expect(page.locator(".graph-stage")).toBeInViewport({ ratio: 1 });
    await button(page, "View answer").click();
    await button(page, "New question").click();
    await expect(button(page, tape)).toBeVisible();
  });

  test("loading feedback is tied to real requests and supports leaving while pending", async ({
    page,
  }) => {
    let release!: () => void;
    const hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(
      "**/api/ask",
      async (route) => {
        await hold;
        await route.continue();
      },
      { times: 1 },
    );
    await page.goto("/#intro/3");
    await button(page, "Open Explorer").click();
    await button(page, "Ask the graph").click();
    await expect(page.getByRole("status")).toContainText("Searching the graph");
    await expect(page.locator(".signal-sweep")).toHaveCSS(
      "animation-name",
      "signal-pass",
    );
    await button(page, "Exit tour").click();
    await expect(page.locator(".pending")).toBeVisible();
    release();
    await expect(page.locator(".answers")).toContainText("7.5");
    await expect(page.locator(".mission-loader")).toHaveCount(0);
    await expect(page.locator(".tour-stage")).toHaveCount(0);
  });
});

test("reduced motion is immediate, including the tour and camera", async ({
  page,
}) => {
  await page.goto("/#intro/3");
  await button(page, "Open Explorer").click();
  await expect(page.locator(crew)).toBeInViewport();
  await expect(page.locator(".story-wire .link-light").first()).toHaveCSS(
    "animation-name",
    "none",
  );
  await expect(page.locator(".story-core").last()).toHaveCSS("opacity", "1");
  await button(page, "Ask the graph").click();
  await button(page, "Inspect a link").click();
  await expect(page.locator(".story-node[data-node=mailbox]")).toHaveCSS(
    "transition-duration",
    "0s",
  );
  await button(page, "Exit tour").click();
  await expect(page.locator(".rail")).toContainText("R115");
  await expect(page.locator(".edge-line").first()).toHaveCSS(
    "animation-name",
    "none",
  );
  await expect
    .poll(() => page.evaluate(() => document.getAnimations().length))
    .toBe(0);
});

test("the opening stays usable if the artwork cannot load", async ({
  page,
}) => {
  await page.route(/\.webp$/, (route) => route.abort());
  await page.goto("/");
  await expect(page.locator(".orbit-photo")).toHaveCSS(
    "background-image",
    /^url\("data:image/,
  );
  await expect(page.locator(".orbit-photo img")).toHaveCSS("opacity", "0");
  // WebKit can report the rendered width of an SVG as its natural width.
  await expect
    .poll(() =>
      page
        .locator(".brand img")
        .evaluate(
          (image: HTMLImageElement) => image.complete && image.naturalWidth > 0,
        ),
    )
    .toBe(true);
  await button(page, "Start exploring").click();
  await button(page, "Next").click();
  await button(page, "Next").click();
  await button(page, "Open Explorer").click();
  await expect(page.locator(".story-core .lucide-user-round")).toHaveCount(3);
  await expect(page.locator(".story-core .lucide-rocket")).toHaveCount(1);
  await button(page, "About Jim Lovell").click();
  await expect(page.getByRole("dialog", { name: "Jim Lovell" })).toBeVisible();
  await page.keyboard.press("Escape");
  await button(page, "Ask the graph").click();
  await expect(page.locator(".story-verb")).toContainText("reduced");
});

test("a tour search failure offers both retry and the original records", async ({
  page,
}) => {
  await page.route("**/api/ask", (r) => r.abort(), { times: 2 });
  await page.goto("/#intro/3");
  await button(page, "Open Explorer").click();
  await button(page, "Ask the graph").click();
  await expect(page.getByRole("alert")).toContainText(
    "original mission records",
  );
  await button(page, "Retry").click();
  await button(page, "Continue").click();
  await button(page, "See the report").click();
  await expect(page.locator(".reader mark")).toContainText("7.5");
  await page.keyboard.press("Escape");
  await button(page, "Back").click();
  await button(page, "Back").click();
  await expect(page.locator(".tour-copy")).toContainText("filters");
});

test("hovering over a landmark lights its links without moving any label", async ({
  page,
}) => {
  await page.goto("/#intro");
  await button(page, "Skip intro").click();
  const labels = page.locator(".map-node .graph-label");
  await expect(labels).toHaveCount(14);
  await page.evaluate(() => document.fonts.ready);
  const centers = () =>
    labels.evaluateAll((items) =>
      items.map((item) => {
        const { x, y, width, height } = item.getBoundingClientRect();
        return { name: item.textContent, x: x + width / 2, y: y + height / 2 };
      }),
    );
  const initial = await centers();
  for (const { name, x, y } of initial) {
    await page.mouse.move(x, y);
    await expect(page.locator('.edge-line[opacity="1"]').first()).toBeVisible();
    expect(await centers(), name ?? "").toEqual(initial);
    expect(
      await page.evaluate(
        ([x, y]) =>
          document
            .elementFromPoint(x, y)
            ?.closest(".map-node")
            ?.querySelector("text")?.textContent,
        [x, y],
      ),
    ).toBe(name);
  }
});

test("each tour scene fits small screens and every opening landmark is reachable", async ({
  page,
}) => {
  test.setTimeout(80000);
  await page.goto("/#intro/3");
  await button(page, "Open Explorer").click();
  const dimensions = [
    [320, 568],
    [375, 667],
    [390, 844],
    [560, 320],
    [640, 560],
    [760, 650],
    [768, 1024],
    [844, 390],
    [1024, 520],
    [1366, 768],
    [1920, 1080],
  ];
  for (const [i, count] of [4, 4, 3, 3, 8, 14].entries()) {
    const stage = i < 5 ? ".story-node" : ".map-node";
    await expect(page.locator(stage)).toHaveCount(count);
    for (const [width, height] of dimensions) {
      await page.setViewportSize({ width, height });
      // Let the browser and the graph's ResizeObserver agree on the viewport.
      await expect
        .poll(
          () =>
            page.evaluate((stage) => {
              const issues: string[] = [];
              const nodes = [...document.querySelectorAll(stage)];
              for (const node of nodes) {
                const name = node.getAttribute("data-node");
                const label = node.querySelector(".graph-label,.story-name");
                if (!label) issues.push("unlabelled " + name);
                for (const part of [
                  node,
                  label,
                  node.querySelector(":scope > circle"),
                ]) {
                  if (!part) continue;
                  const box = part.getBoundingClientRect();
                  const target = document.elementFromPoint(
                    box.x + box.width / 2,
                    box.y + box.height / 2,
                  );
                  if (!node.contains(target))
                    issues.push("unreachable " + name + " " + part.tagName);
                }
              }
              const items = document.querySelectorAll(
                ".story-name,.tour-actions button,.story-verb,.map-node .graph-label",
              );
              for (const item of items) {
                const rect = item.getBoundingClientRect();
                if (
                  rect.x < 0 ||
                  rect.y < 0 ||
                  rect.bottom > innerHeight + 1 ||
                  rect.right > innerWidth + 1
                )
                  issues.push("clipped " + item.textContent);
              }
              return issues;
            }, stage),
          { message: "Step " + (i + 1) + " at " + width + " × " + height },
        )
        .toEqual([]);
    }
    if (i === 5) break;
    await page.locator(".tour-actions .launch-cta").click();
    if (i === 2) {
      await expect(page.locator(".reader mark")).toContainText("7.5");
      await page.keyboard.press("Escape");
    }
  }
});

test("a node can lead straight out of the tour with page transitions unavailable", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.addInitScript(() =>
    Object.defineProperty(document, "startViewTransition", {
      value: undefined,
    }),
  );
  await page.goto("/#intro/3");
  await button(page, "Open Explorer").click();
  await button(page, "About Jim Lovell").click();
  await button(page, "Explore this entity").click();
  await expect(page.locator(".node-info h2")).toHaveText("Jim Lovell");
  await expect(page.locator(".tour-stage,dialog[open]")).toHaveCount(0);
  await page.getByRole("link", { name: "Timeline", exact: true }).click();
  await expect(page.locator("main h1")).toHaveText("Mission timeline");
  await expect(page.locator(".flight-diagram .route-trail")).toBeVisible();
});
