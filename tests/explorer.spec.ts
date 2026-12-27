import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { events } from "../src/events";
import { methodQuestions, suggestions } from "../src/questions";
import {
  framePoints,
  home,
  pathBetween,
  through,
  positions,
  sourcePoints,
  positionCitations,
} from "../src/layout";
import { seconds, type Answer, type Graph, type Passage } from "../src/model";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import type { ModelTrace } from "../src/ModelReplay";

// These tests exercise the workspace from a returning visitor's perspective.
// Cold visits, including arrivals via deep links, are covered in onboarding.spec.ts.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() =>
    localStorage.setItem("flightpath-introduction-v1", "seen"),
  );
});

const graph: Graph = JSON.parse(readFileSync("public/graph.json", "utf8"));
const archive: Passage[] = JSON.parse(
  readFileSync("public/archive.json", "utf8"),
);
const byId = new Map(archive.map((p) => [p.id, p]));
const tape = "How did duct tape save lives?";
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const ask = async (page: Page, question: string) => {
  const field = page.getByRole("textbox", { name: "Ask about Apollo 13" });
  await field.fill(question);
  await field.press("Enter");
  await expect(page.locator(".answers")).toBeVisible();
};
const audit = async (page: Page) => {
  const a = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
    .analyze();
  expect(
    a.violations.map((v) => [
      v.id,
      v.nodes.map((n) => [n.target, n.failureSummary]),
    ]),
  ).toEqual([]);
};

test("all dates, timeline quotations and plotted records resolve", () => {
  expect(events).toHaveLength(22);
  let prior = -1;
  for (const e of events) {
    expect(seconds(e.time)).toBeGreaterThan(prior);
    prior = seconds(e.time);
    expect(graph.nodes.some((n) => n.id === e.node)).toBe(true);
    for (const uid of e.refs) expect(byId.has(uid)).toBe(true);
    if (e.quote) {
      const [id, t] = e.quote;
      expect(e.refs).toContain(id);
      expect(byId.get(id)?.rows?.find(([clock]) => t === clock)).toBeDefined();
    }
  }
  expect(Object.keys(positions).sort()).toEqual(
    graph.nodes.map((n) => n.id).sort(),
  );
  const dots = sourcePoints(graph);
  expect(new Set(dots.map((d) => d.id))).toEqual(
    new Set(graph.edges.flatMap((e) => e.refs)),
  );
  for (const dot of dots)
    expect(graph.nodes.find((n) => n.id === dot.parent)?.refs).toContain(
      dot.id,
    );
});

test("selection framing and source anchors are valid for every graph edge", () => {
  expect(framePoints([], 390, 400)).toEqual(home);
  expect(framePoints([{ x: 0, y: 0 }], 0, 0)).toEqual(home);
  const nodes = graph.nodes.map(({ id }) => {
    const [x, y, r] = positions[id];
    return { id, x, y: y + 72, r };
  });
  for (const edge of graph.edges) {
    const endpoints = nodes.filter((n) =>
      [edge.source, edge.target].includes(n.id),
    );
    const cam = framePoints(endpoints, 1000, 840);
    const markers = positionCitations(edge.refs, [edge], nodes, cam, 1000, 840);
    expect([...markers.keys()]).toEqual(edge.refs);
    for (const point of [...endpoints, ...markers.values()]) {
      const x = cam.x + point.x * cam.k,
        y = cam.y + point.y * cam.k;
      if (x < 0 || x > 1000 || y < 0 || y > 840 || !Number.isFinite(x + y))
        throw new Error("Unreachable selection " + edge.id);
    }
    for (const { parent } of markers.values())
      expect([edge.source, edge.target]).toContain(parent);
  }
});

test("all 4,225 path selections form valid shortest undirected paths", () => {
  const keys = graph.nodes.map((n) => n.id);
  const distances = keys.map((a) =>
    keys.map((b) =>
      a === b
        ? 0
        : graph.edges.some(
              (e) =>
                [e.source, e.target].includes(a) &&
                [e.source, e.target].includes(b),
            )
          ? 1
          : Infinity,
    ),
  );
  for (let k = 0; k < keys.length; k++)
    for (let i = 0; i < keys.length; i++)
      for (let j = 0; j < keys.length; j++)
        distances[i][j] = Math.min(
          distances[i][j],
          distances[i][k] + distances[k][j],
        );
  for (const [i, a] of keys.entries())
    for (const [j, b] of keys.entries()) {
      const path = pathBetween(graph.edges, a, b);
      const steps = through(a, path);
      if (
        path.length !== distances[i][j] ||
        steps.at(-1) !== b ||
        path.some((e, k) => ![e.source, e.target].includes(steps[k]))
      )
        throw new Error("Broken route from " + a + " to " + b);
    }
});

test.describe("interactive explorer", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/#explorer");
    await expect(page.locator(".map-node")).toHaveCount(14);
  });
  test("Explorer, keyboard traversal, legend, zoom, fit and search", async ({
    page,
  }) => {
    await expect(page.locator(".edge")).toHaveCount(13);
    await expect(page.locator(".source-dot")).toHaveCount(0);
    await button(page, "Show all 65").click();
    await expect(page.locator(".map-node")).toHaveCount(graph.nodes.length);
    await expect(page.locator(".edge")).toHaveCount(graph.edges.length);
    const records = page.locator(".source-dot");
    const layout = sourcePoints(graph);
    await expect(records).toHaveCount(layout.length);
    expect(
      await records.evaluateAll((dots) =>
        dots.map((dot) => dot.getAttribute("data-source")),
      ),
    ).toEqual(layout.map((dot) => dot.id));
    // Click through the rendered map, including the passage's SVG hit area.
    const record = await records.evaluateAll((dots) => {
      for (const dot of dots) {
        const box = dot.getBoundingClientRect();
        const x = box.left + box.width / 2,
          y = box.top + box.height / 2;
        if (document.elementFromPoint(x, y)?.closest(".source-dot") === dot)
          return { x, y, id: dot.getAttribute("data-source")! };
      }
      throw new Error("No passage can be opened from the full map");
    });
    await page.mouse.click(record.x, record.y);
    await expect(page.locator(".reader .ref-code")).toHaveText(record.id);
    await page.keyboard.press("Escape");
    await expect(page.locator(".powered")).toBeInViewport();
    await expect(page.locator(".suggestions button")).toHaveCount(4);
    await button(page, "Shuffle suggested questions").click();
    await expect(button(page, "Who replaced Ken Mattingly?")).toBeVisible();
    const root = button(page, "Explore Apollo 13");
    await root.focus();
    await page.keyboard.press("ArrowRight");
    await expect(root).not.toBeFocused();
    await page.keyboard.press("Home");
    await expect(root).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.locator(".node-info h2")).toHaveText("Apollo 13");
    await page.keyboard.press("Escape");
    await button(page, "People").click();
    await expect(button(page, "Explore Jim Lovell")).toHaveCount(0);
    await button(page, "Graph filters").click();
    await page.getByLabel("Source passages", { exact: true }).uncheck();
    await expect(page.locator(".source-dot")).toHaveCount(0);
    await button(page, "Reset").click();
    await page.keyboard.press("Escape");
    await button(page, "Zoom in").click();
    const scene = page.locator(".map > g").first();
    await expect(scene).toHaveAttribute("transform", /scale\(1\.25\)/);
    await button(page, "Fit graph").click();
    await expect(scene).toHaveAttribute("transform", "translate(0 0) scale(1)");
    await button(page, "Expand graph").click();
    await page.keyboard.press("/");
    await page.getByLabel("Search the graph").fill("duct tape");
    await page.keyboard.press("Enter");
    await expect(page.locator(".node-info h2")).toHaveText("Gray tape");
    await expect(page.locator(".wide-map")).toHaveCount(0);
  });

  test("focus, fit and numbered evidence connect a graph answer to the same sources on narrow screens", async ({
    page,
  }) => {
    const scene = page.locator(".map > g").first();
    await ask(page, tape);
    const markers = page.locator(".source-dot[data-citation]");
    await expect(markers).toHaveCount(7);
    const initial = "translate(0 0) scale(1)";
    await expect(scene).not.toHaveAttribute("transform", initial);
    const selection = await scene.getAttribute("transform");
    await button(page, "Fit graph").click();
    await expect(scene).toHaveAttribute("transform", initial);
    await button(page, "Focus selection").click();
    await expect(scene).toHaveAttribute("transform", selection!);
    const source = page.locator('.source-dot[data-source="B7367"]');
    const citation = page.getByRole("button", { name: /Open source B7367/ });
    await expect(source.locator("text")).toHaveText(
      (await citation.innerText()).trim(),
    );
    await citation.focus();
    await expect(source).toHaveClass(/matched/);
    await source.locator("circle:last-of-type").hover();
    await expect(citation).toHaveClass(/matched/);
    await source.locator("circle:last-of-type").click();
    await expect(page.locator(".reader .ref-code")).toHaveText("B7367");
    await page.keyboard.press("Escape");
    // The full index also contains the unrelated PC+2 burn.
    await button(page, "Show all 65").click();
    await ask(page, "How did the crew get home?");
    await expect(markers).toHaveCount(10);
    // The pointer can land on an unrelated entity as the new answer is
    // framed. Keep the route home highlighted even when exploring elsewhere.
    const selected = page.locator('.map-node[opacity="1"] text');
    const burn = page.locator('[data-node="burn"]');
    await burn.locator(":scope > circle").hover();
    await expect(burn.locator("text")).toHaveText("PC+2 burn");
    await expect(selected).toHaveCount(7);
    await expect(page.locator('[data-node="landing"]')).toHaveAttribute(
      "opacity",
      "1",
    );
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 820 });
      await page.mouse.move(1, 1);
      await page.evaluate(() => window.scrollTo(0, 0));
      await expect
        .poll(() =>
          markers.evaluateAll((groups) =>
            groups
              .filter((g) => {
                const c = g
                  .querySelector("circle:last-of-type")!
                  .getBoundingClientRect();
                return (
                  document
                    .elementFromPoint(c.x + c.width / 2, c.y + c.height / 2)
                    ?.closest("[data-citation]") !== g
                );
              })
              .map((g) => g.getAttribute("data-source")),
          ),
        )
        .toEqual([]);
      await expect(selected).toHaveCount(7);
    }
    await button(page, "New question").click();
    await expect(markers).toHaveCount(0);
    await expect(scene).toHaveAttribute("transform", initial);
  });

  test("question, cited report, neighboring records and local history", async ({
    page,
  }) => {
    await button(page, tape).click();
    await expect(page.locator(".answers")).toContainText("7.5");
    await page.getByRole("button", { name: /Open source B7367/ }).click();
    const source = page.getByRole("dialog", { name: "Source passage" });
    await expect(source).toContainText("carbon dioxide partial pressure");
    await button(page, "Previous").click();
    await expect(source.locator(".ref-code")).not.toHaveText("B7367");
    await button(page, "Next").click();
    await expect(source.locator(".ref-code")).toHaveText("B7367");
    await page.keyboard.press("Escape");
    const sourceList = page.locator(".answer-sources");
    await expect(sourceList.locator(".source-list")).toBeHidden();
    await sourceList.locator("summary").click();
    await expect(sourceList.locator(".source-list button")).toHaveCount(7);
    await sourceList.locator("summary").click();
    await button(page, "How this answer was found").click();
    await expect(page.locator(".trace-content")).toContainText("Neighborhood");
    await button(page, "New question").click();
    await page.reload();
    await button(page, "Question history").click();
    await expect(page.getByRole("dialog")).toContainText(tape);
    await button(page, "Clear history").click();
    await expect(page.getByRole("dialog")).not.toContainText(tape);
  });

  test("compare native methods, inspect DRIFT and switch to Basic", async ({
    page,
  }) => {
    const requests: string[][] = [];
    page.on("request", (r) => {
      if (r.url().endsWith("/api/ask")) requests.push([r.postDataJSON().mode]);
      if (r.url().endsWith("/api/compare"))
        requests.push(r.postDataJSON().modes);
    });
    const first = page.waitForResponse("**/api/ask");
    const comparison = page.waitForResponse("**/api/compare");
    await ask(page, "How did the astronauts get home?");
    await button(page, "Compare methods").click();
    await expect(page.locator(".compare-grid .answers")).toHaveCount(4);
    const rows = (await (await comparison).text())
      .trim()
      .split("\n\n")
      .map((line) => JSON.parse(line.slice(6)));
    const seen = [
      (await (await first).json()).engine,
      ...rows.map((row) => row.answer.engine),
    ];
    expect(seen.sort()).toEqual(["basic", "drift", "global", "local"]);
    expect(requests).toEqual([["local"], ["global", "drift", "basic"]]);
    const article = page.getByRole("article", { name: "DRIFT" });
    await button(page, "DRIFT search result").click();
    await article.getByText("How this answer was found").click();
    await expect(article).toContainText("DRIFT follow-ups");
    await expect(article).toContainText("Primer");
    await article.getByText("Open in graph").click();
    await expect(page.locator(".answers")).toBeVisible();
    await expect(button(page, "DRIFT")).toHaveAttribute("aria-pressed", "true");
    await button(page, "Basic").click();
    await expect(page.locator(".quote-label").first()).toBeVisible();
    await button(page, "Compare methods").click();
    await expect(page.locator(".compare-grid .answers")).toHaveCount(4);
    expect(requests).toEqual([["local"], ["global", "drift", "basic"]]);
  });

  test("unsupported questions, recovery from a failed request and retry", async ({
    page,
  }) => {
    await ask(page, "Who won the World Cup?");
    await expect(page.locator(".answers")).toContainText(
      "No supporting evidence",
    );
    await button(page, "New question").click();
    await page.route("**/api/ask", (r) => r.fulfill({ status: 503 }), {
      times: 1,
    });
    await button(page, "What caused the explosion?").click();
    await expect(page.getByRole("alert")).toBeVisible();
    await button(page, "Try again").click();
    await expect(page.locator(".answers")).toContainText("insulation");
  });

  test("community navigation and bidirectional path inspection", async ({
    page,
  }) => {
    await button(page, "Communities").click();
    await expect(page.locator(".cluster")).toHaveCount(7);
    await page.locator(".cluster").first().click();
    await expect(page.locator(".rail")).toContainText("Subcommunities");
    await page.locator(".child-group").first().click();
    await expect(page.locator(".rail")).toContainText("Level 1");
    await page.locator(".rail .chips button").first().click();
    await expect(page.locator(".node-info")).toBeVisible();
    await page.locator(".node-info").getByText("Find path").click();
    const from = page.locator(".path-selectors select").first();
    const to = page.locator(".path-selectors select").last();
    await from.selectOption("tape");
    await to.selectOption("co2");
    await expect(page.locator(".path-steps strong").first()).toContainText(
      "Gray tape",
    );
    await expect(page.locator(".path-steps strong").last()).toContainText(
      "Carbon dioxide",
    );
    await button(page, "Swap endpoints").click();
    await expect(page.locator(".path-steps strong").first()).toContainText(
      "Carbon dioxide",
    );
    await to.selectOption("co2");
    await expect(page.locator(".notice")).toContainText("different entities");
  });

  test("five tour steps link an answer to a report and a real community", async ({
    page,
  }) => {
    await button(page, "Guided tour").click();
    const scene = page.locator(".story-diagram");
    const keys = (attr: "node" | "link") =>
      scene
        .locator("[data-" + attr + "]")
        .evaluateAll(
          (els, attr) =>
            els.map((el) => el.getAttribute("data-" + attr)).sort(),
          attr,
        );
    await expect(scene).toBeVisible();
    expect(await keys("node")).toEqual([
      "apollo",
      "haise",
      "lovell",
      "swigert",
    ]);
    expect(await keys("link")).toEqual(["R1", "R2", "R3"]);
    const response = page.waitForResponse((r) => r.url().endsWith("/api/ask"));
    await button(page, "Ask the graph").click();
    const answer: Answer = await (await response).json();
    expect(answer.question).toBe(tape);
    expect(answer.engine).toBe("local");
    await expect(page.locator(".tour-copy p")).toHaveText(
      answer.blocks.find((block) => block.edge === "R112")!.text,
    );
    expect(await keys("link")).toEqual(
      answer.blocks.map((block) => block.edge).sort(),
    );
    await button(page, "Inspect the reduced link").click();
    await expect(page.locator(".tour-copy")).toContainText("7.5");
    expect(await keys("link")).toEqual(["B7367", "R115"]);
    await button(page, "See the report").click();
    await expect(page.locator(".reader mark")).toContainText("7.5");
    await button(page, "Close dialog").click();
    await expect(scene.locator('[data-node="B7367"]')).toHaveAttribute(
      "data-citation",
      "6",
    );
    await button(page, "4 Crew radio · Open source A5995").click();
    await expect(page.locator(".reader mark")).toContainText("form an arch");
    await page.keyboard.press("Escape");
    await button(page, "View community").click();
    const group = graph.groups.find((g) => g.highlights.includes("R115"))!;
    await expect(scene).toHaveAccessibleName(group.title);
    expect(await keys("node")).toEqual([...group.nodes].sort());
    expect(await keys("link")).toEqual([...group.edges].sort());
    await button(page, "Back").click();
    await expect(page.locator(".reader")).toHaveCount(0);
    await button(page, "View community").click();
    await button(page, "Explore on my own").click();
    await expect(page.locator(".tour-tip")).toHaveCount(0);
    await expect(page.locator(".map-node")).toHaveCount(14);
    await button(page, "Show all 65").click();
    await expect(page.locator(".map-node")).toHaveCount(65);
  });
});

test("timeline navigation, playback, telemetry and question handoff", async ({
  page,
}) => {
  await page.goto("/#timeline");
  await expect(page.locator(".flight-clock")).toContainText("055:54:54");
  await expect(page.locator(".event-list, .telemetry")).toHaveCount(0);
  const allEvents = button(page, "All events");
  await allEvents.click();
  await expect(page.locator(".event-list button")).toHaveCount(events.length);
  await expect(page.locator(".event-list [aria-current]")).toBeInViewport();
  await page.locator(".event-list button").first().click();
  await expect(page.locator(".flight-clock")).toContainText("000:00:00");
  await expect(allEvents).toBeFocused();
  await allEvents.click();
  await button(page, "Jump to accident").click();
  await button(page, "Next event").click();
  await expect(page.locator(".event-detail blockquote")).toContainText(
    "MAIN B BUS UNDERVOLT",
  );
  await button(page, "Play timeline").click();
  await button(page, "Pause").click();
  await page.getByLabel("Mission event", { exact: true }).press("End");
  await expect(page.locator(".flight-clock")).toContainText("142:54:41");
  await button(page, "Telemetry").click();
  await button(page, "Main buses").click();
  await expect(page.locator(".sample-row")).toContainText("Bus B");
  await button(page, "Fuel cells").click();
  await page.getByLabel("Telemetry sample").press("Home");
  await expect(page.locator(".sample-row")).toContainText("Cell 3");
  await audit(page);
  await page.locator(".telemetry .citation").click();
  await expect(page.locator(".reader .ref-code")).toHaveText("A2197");
  await page.keyboard.press("Escape");
  await expect(page.locator(".telemetry .citation")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(button(page, "Telemetry")).toBeFocused();
  await button(page, "Where did Apollo 13 splash down?").click();
  await expect(page.locator(".answers")).toContainText("Pacific");
});

test("archive supports exact time, phrase, link, speaker and section filters", async ({
  page,
}) => {
  await page.goto("/#archive");
  await expect(page.getByRole("status")).toContainText("2,545");
  await expect(page.locator(".quick-links button")).toHaveCount(4);
  await expect(page.locator(".result-table")).toHaveCount(0);
  await page.locator(".quick-links button").first().click();
  await expect(page.locator(".reader .ref-code")).toHaveText("A2197");
  await page.keyboard.press("Escape");
  await button(page, "Browse all 2,545 passages").click();
  await expect(page.locator(".result-table>button")).toHaveCount(8);
  await button(page, "Selected moments").click();
  await expect(page.locator(".quick-links")).toBeVisible();
  const search = page.getByLabel("Search passages");
  await search.fill("055:55:35");
  await expect(page.locator(".result-table>button")).toHaveCount(1);
  await page.locator(".result-table>button").click();
  await expect(page.locator(".reader mark")).toHaveText("055:55:35");
  await page.keyboard.press("Escape");
  await search.fill("we’ve had a problem");
  await expect(page.getByLabel("Speaker", { exact: true })).toBeHidden();
  await button(page, "Filters").click();
  await page.getByLabel("Speaker", { exact: true }).selectOption("CDR");
  await button(page, "Cited in graph").click();
  await expect(page.locator(".result-table")).toContainText("Jim Lovell");
  await button(page, "Clear filters").click();
  await page.locator(".collection.B").click();
  await page
    .getByLabel("Report section")
    .selectOption({ label: "5.4 · Recommendations" });
  await expect(page.getByRole("status")).toContainText("9 passages");
  await button(page, "Clear filters").click();
  await button(page, "Next results").first().click();
  await expect(page.locator(".pagination").first()).toContainText("2 /");
});

test("walkthrough connects a real graph edge to a passage", async ({
  page,
}) => {
  await page.goto("/#guide");
  await expect(page.locator(".radio-example mark")).toHaveText("gray tape");
  await expect(
    page.locator(".method-guide, .guide-faq, .scorecard"),
  ).toHaveCount(0);
  const passage = page.locator(".radio-example p");
  expect(byId.get("A5934")!.rows![0][2]).toContain(
    (await passage.innerText()).replace(/…$/, ""),
  );
  await button(page, "Connections").click();
  await page.locator(".link-example button").first().click();
  await expect(page.locator(".rail")).toContainText("R113");
  await page.locator(".source-list button").first().click();
  await expect(page.locator(".reader")).toContainText("gray tape");
});

test("core views pass automated accessibility checks", async ({ page }) => {
  test.setTimeout(120000);
  await page.goto("/#explorer");
  await expect(page.locator(".map-node")).toHaveCount(14);
  await audit(page);
  await button(page, "Show all 65").click();
  await expect(page.locator(".map-node")).toHaveCount(65);
  await audit(page);
  await button(page, "Show highlights").click();
  await button(page, tape).click();
  await expect(page.locator(".answers")).toBeVisible();
  await audit(page);
  await page.locator(".answers .citation").first().click();
  await expect(page.locator(".reader")).toBeVisible();
  await audit(page);
  await page.keyboard.press("Escape");
  for (const key of ["timeline", "archive", "lab", "guide"]) {
    await page.goto("/#" + key);
    await expect(page.locator(".page-content")).toBeVisible();
    await audit(page);
  }
});

test.describe("touchscreen", () => {
  test.use({
    viewport: { width: 375, height: 812 },
    isMobile: true,
    hasTouch: true,
  });
  test("a phone can read a phrase pair and return to it", async ({ page }) => {
    await page.goto("/#lab");
    const chosen = page.locator(".pair-plot button").filter({ hasText: "Jim" });
    await chosen.tap();
    const back = button(page, "Back to phrases");
    await expect(back).toBeFocused();
    await expect(page.locator(".pair-name h2")).toContainText("Houston + Jim");
    await expect(page.locator(".call-sample")).toBeInViewport({ ratio: 1 });
    await button(page, "Read the full passage").tap();
    await expect(page.locator(".reader .ref-code")).toHaveText("A49");
    await button(page, "Close dialog").tap();
    await back.tap();
    await expect(chosen).toBeFocused();
    await expect(chosen).toBeInViewport({ ratio: 1 });
    await expect(chosen).toHaveAttribute("aria-pressed", "true");
  });
  test("a narrow phone keeps the guide's active step clear of the header", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto("/#guide");
    const label = page.locator(".lesson-info .micro");
    const header = page.locator(".topbar");
    for (const [action, step] of [
      ["Connections", "2"],
      ["Communities", "3"],
      ["Retrieval", "4"],
      ["Previous step", "3"],
    ]) {
      await page
        .locator(".lesson-stage > .event-actions")
        .getByRole("button", { name: action, exact: true })
        .tap();
      await expect(label).toContainText("Step " + step);
      const bottom = await header.evaluate(
        (el) => el.getBoundingClientRect().bottom,
      );
      await expect
        .poll(() => label.evaluate((el) => el.getBoundingClientRect().top))
        .toBeGreaterThanOrEqual(bottom);
      await expect(page.locator(".lesson-info h2")).toBeInViewport({
        ratio: 1,
      });
    }
  });
  test("reverse tabbing on a short screen keeps controls above the fold and below navigation", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    async function tabBack() {
      await page.keyboard.press("Shift+Tab");
      await expect
        .poll(() =>
          page.evaluate(() => {
            const target = document.activeElement;
            if (!target?.closest("main")) return false;
            const box = target.getBoundingClientRect();
            const center = document.elementFromPoint(
              box.x + box.width / 2,
              box.y + box.height / 2,
            );
            return target.contains(center);
          }),
        )
        .toBe(true);
    }

    await page.goto("/#guide");
    for (const step of ["Connections", "Communities", "Retrieval"])
      await button(page, step).tap();
    await button(page, "Compare methods").focus();
    await tabBack();
    await expect(button(page, "About")).toBeFocused();

    await page.goto("/#explorer");
    await button(page, tape).tap();
    await expect(page.locator(".answers")).toBeVisible();
    await page.getByLabel("Ask about Apollo 13").focus();
    const start = button(page, "New question");
    for (
      let i = 0;
      i < 30 && !(await start.evaluate((el) => el === document.activeElement));
      i++
    )
      await tabBack();
    await expect(start).toBeFocused();
    await start.tap();
    await expect(page.locator(".graph-stage")).toBeInViewport({ ratio: 1 });
  });
  test("phone layout exposes controls, communities, answers and sources", async ({
    page,
  }) => {
    await page.goto("/#explorer");
    await button(page, "Communities").tap();
    await expect(page.locator(".cluster")).toHaveCount(7);
    const overflow = async () =>
      page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth,
      );
    expect(await overflow()).toBe(false);
    for (const label of await page.locator(".cluster text").all())
      await expect(label).toBeInViewport({ ratio: 1 });
    await button(page, "Graph").tap();
    await button(page, "Explore Jim Lovell").tap();
    await expect(page.locator(".node-info h2")).toBeInViewport();
    await page.locator(".back-button").tap();
    await button(page, tape).tap();
    await expect(page.locator(".question")).toBeInViewport();
    await page.locator(".answers .citation").first().tap();
    await expect(page.locator(".reader")).toBeInViewport();
    await button(page, "Close dialog").tap();
    for (const route of ["Sources", "Timeline", "Index lab", "How it works"]) {
      await button(page, "Menu").tap();
      await page.locator("nav").getByText(route).tap();
      await expect(page.locator(".page-content h1")).toBeInViewport();
      expect(await overflow()).toBe(false);
    }
  });
});

test("the inspector exports real retrieved IDs and navigates to their evidence", async ({
  page,
}) => {
  await page.goto("/#explorer");
  await ask(page, tape);
  await button(page, "How this answer was found").click();
  await button(page, "Inspect search records").click();
  const records = page.getByRole("dialog", { name: "Search records" });
  await expect(records.locator(".inspected-items .included")).toHaveCount(3);
  await records.getByRole("combobox").selectOption("0");
  await records.getByRole("button", { name: /Passages \(/ }).click();
  const download = page.waitForEvent("download");
  await button(page, "Export JSON").click();
  const path = await (await download).path();
  const trace = JSON.parse(readFileSync(path, "utf8")) as Answer;
  expect(trace.question).toBe(tape);
  expect(trace.trace.steps[0].phase).toBe("Neighborhood");
  expect(trace.trace.steps[0].edgeIds).toContain("R115");
  const entry = records.locator(".inspected-items button").first();
  const id = await entry.locator(".ref-code").innerText();
  await entry.click();
  await expect(page.locator(".reader .ref-code")).toHaveText(id);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await button(page, "Inspect relationship R115").click();
  await expect(page.locator(".link-description")).toContainText("7.5");
  await button(page, "Back to answer").click();
  await button(page, "Compare methods").click();
  await expect(page.locator(".compare-grid .answers")).toHaveCount(4);
  await expect(page.locator(".comparison-full")).toHaveCount(0);
  const global = button(page, "Global search result");
  await expect(global).toHaveAccessibleDescription(
    "Same answer and sources as Local.",
  );
  await expect(
    button(page, "Basic search result"),
  ).not.toHaveAccessibleDescription(/Same answer/);
  await global.click();
  const expanded = page.locator(".comparison-full");
  await expect(expanded).toContainText("7.5");
  await audit(page);
  await expanded.getByRole("button", { name: /^Open source B7367/ }).click();
  await expect(page.locator(".reader .ref-code")).toHaveText("B7367");
  await page.keyboard.press("Escape");
  await expect(
    expanded.getByRole("button", { name: /^Open source B7367/ }),
  ).toBeFocused();
  await global.click();
  await page.getByText("Compare citations").click();
  await expect(
    page.locator(".overlap tr").filter({ hasText: "B7367" }).getByText("Cited"),
  ).toHaveCount(3);
});

test("comparison keeps answers separate if only a citation changes", async ({
  page,
}) => {
  await page.goto("/#explorer");
  await ask(page, tape);
  await page.route("**/api/compare", async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace(
      /^data: (.+)$/gm,
      (line, json) => {
        const row = JSON.parse(json);
        if (row.mode !== "global") return line;
        row.answer.blocks.at(-1).refs.push("B4490");
        return "data: " + JSON.stringify(row);
      },
    );
    await route.fulfill({ response, body });
  });
  await button(page, "Compare methods").click();
  await expect(page.locator(".compare-grid .answers")).toHaveCount(4);
  await expect(
    button(page, "Global search result"),
  ).toHaveAccessibleDescription(/mailbox/);
  await button(page, "Global search result").click();
  await expect(
    page
      .locator(".comparison-full")
      .getByRole("button", { name: /^Open source B4490/ }),
  ).toBeVisible();
});

test("Index lab compares FastGraphRAG units and opens matching radio turns", async ({
  page,
}) => {
  await page.goto("/#lab");
  await expect(page.locator(".lab-plot h2")).toHaveText("Houston");
  await expect(page.locator(".pair-plot button")).toHaveCount(5);
  const notes = page.getByText("How FastGraphRAG built these indexes");
  await expect(page.locator(".lab-notes")).toBeHidden();
  await notes.click();
  await expect(page.locator(".lab-notes")).toContainText("82,358");
  await notes.click();
  await page.locator(".pair-plot button").filter({ hasText: "Roger" }).click();
  await expect(page.locator(".pair-takeaway")).toContainText("acknowledges");
  await expect(page.locator(".pair-detail .tab-buttons button")).toHaveText([
    "Transmissions (28)",
    "Passages (321)",
  ]);
  await expect(page.locator(".call-sample mark")).toHaveText([
    "Houston",
    "Roger",
  ]);
  await expect(page.locator(".plot-footer")).toContainText(
    "3,409 linked phrases",
  );
  const links = page.getByLabel("Filter linked phrases");
  await expect(links).toBeHidden();
  await button(page, "Find a linked phrase").click();
  await expect(links).toBeFocused();
  await links.fill("zero-match-zzzz");
  await expect(page.locator(".pair-detail")).toHaveCount(0);
  await links.fill("aquarius");
  await expect(page.locator(".pair-name h2")).toContainText("Aquarius");
  await button(page, "Clear phrase filter").click();
  await expect(links).toBeFocused();
  await links.press("Escape");
  await expect(button(page, "Find a linked phrase")).toBeFocused();
  await page.locator(".lab-plot .control").click();
  await expect(page.locator(".pair-takeaway strong")).toHaveText(
    "Only in grouped passages",
  );
  await button(page, "Gray Tape").click();
  await expect(page.locator(".lab-plot h2")).toHaveText("Gray Tape");
  const field = page.getByLabel("Find an extracted phrase");
  await field.fill("Aquarius");
  await field.press("Enter");
  await expect(page.locator(".lab-plot h2")).toHaveText("Aquarius");
  const code = await page.locator(".sample-nav .ref-code").innerText();
  await button(page, "Read the full passage").click();
  await expect(page.locator(".reader .ref-code")).toHaveText(code);
  await page.keyboard.press("Escape");
  await page.locator(".pair-name button").click();
  await expect(page.locator(".lab-plot h2")).not.toHaveText("Aquarius");
});

test("coverage chart exposes reference targets and reruns the chosen example", async ({
  page,
}) => {
  await page.goto("/#guide");
  await button(page, "Evaluation").click();
  const panel = page.locator(".scorecard");
  await expect(panel.locator(".metric")).toHaveCount(4);
  const field = panel.getByLabel("Reference questions");
  await field.selectOption({ label: tape });
  await expect(panel.locator(".target-row")).toHaveCount(2);
  await expect(panel.locator(".metric").first()).toContainText("2/2 cited");
  await expect(panel.locator(".metric").last()).toContainText("0/2 cited");
  await panel
    .locator(".target-row")
    .last()
    .getByRole("button", { name: "Open source B7367" })
    .click();
  await expect(page.locator(".reader .ref-code")).toHaveText("B7367");
  await page.keyboard.press("Escape");
  await field.selectOption({ label: "Who won the football match in London?" });
  await expect(panel.locator(".metric").first()).toContainText(
    "No answer · Basic fallback",
  );
  await field.selectOption({ label: "Who took Ken Mattingly's place?" });
  await button(page, "Run this comparison").click();
  await expect(page.locator(".compare-grid .answers")).toHaveCount(4);
  await expect(page.locator(".compare-grid")).toContainText("Swigert");
});

test("Model audit checks a report against its source and follows evidence into live Local search", async ({
  page,
}) => {
  await page.goto("/#lab");
  await button(page, "Model audit").click();
  const quiz = page.locator(".fact-check");
  await expect(quiz.locator(".record-quote p")).toContainText(
    "additional cartridges",
  );
  expect(byId.get("B7367")!.text).toContain(
    (await quiz.locator(".record-quote p").innerText()).replaceAll("…", ""),
  );
  const check = button(page, "Check answer");
  await expect(check).toBeDisabled();
  await button(page, "below").click();
  await button(page, "2 mm Hg").click();
  await check.click();
  await expect(quiz.getByRole("status")).toContainText("Check the gas");
  await button(page, "Try again").click();
  await button(page, "oxygen").click();
  await button(page, "carriages").click();
  await check.click();
  await expect(quiz.getByRole("status")).toContainText(
    "You caught both changes",
  );
  await quiz.getByRole("button", { name: "Open source B7367" }).click();
  await expect(page.locator(".reader")).toContainText(
    "carbon dioxide partial pressure",
  );
  await page.keyboard.press("Escape");
  const cards = page.locator(".run-cards");
  await expect(cards).toHaveCount(0);
  await button(page, "Compare two runs").click();
  await expect(quiz).toBeHidden();
  await expect(cards.locator("mark")).toHaveText([
    "carriages",
    "communication tool",
  ]);
  const diff = page.locator(".source-diff");
  await expect(diff).toBeHidden();
  await page.getByText("Trace a passage into the graph").click();
  await expect(diff.locator(".proposal")).toHaveCount(3);
  await expect(diff.locator(".diff-grid")).toContainText("Passage retrieved");
  await button(page, "A6017").click();
  await expect(diff.locator(".proposal")).toHaveCount(0);
  await button(page, "Proposed").click();
  await expect(diff.locator(".proposal")).toHaveCount(3);
  await button(page, "A5995").click();
  await button(page, "Kept").click();
  await button(page, "Look up a time").click();
  await expect(cards.locator("mark")).toHaveText(["93 hours", "93 hours"]);
  await expect(diff.locator(".context-status.included")).toHaveCount(0);
  await button(page, "Inspect the record").click();
  await expect(page.locator(".reader")).toContainText("93 hours");
  await page.keyboard.press("Escape");
  await button(page, "Explain the fix").click();
  await page.getByText("See all 11 generated community summaries").click();
  await expect(page.locator(".audit-recipe article")).toHaveCount(11);
  await page.getByText("How to reproduce these runs").click();
  await expect(page.locator(".audit-recipe ol li")).toHaveCount(10);
  const zip = page.waitForEvent("download");
  await page.getByRole("link", { name: "Tables and vectors (ZIP)" }).click();
  const download = await zip;
  expect(download.suggestedFilename()).toBe("standard-indexes.zip");
  expect(
    readFileSync(await download.path()).equals(
      readFileSync("public/standard-indexes.zip"),
    ),
  ).toBe(true);
  await audit(page);
  await button(page, "Back to source check").click();
  await expect(button(page, "Compare two runs")).toBeFocused();
  await expect(quiz.getByRole("status")).toContainText(
    "You caught both changes",
  );
  await button(page, "Compare two runs").click();
  await button(page, "See reviewed answer").click();
  await expect(page.locator(".answers")).toContainText("arch");
  await expect(page.locator(".answers")).not.toContainText(
    "communication tool",
  );
});

test("a missing radio quote can be checked in the complete transcript", async ({
  page,
}) => {
  await page.goto("/#explorer");
  await ask(page, "Who said “let’s everybody keep cool”?");
  await page.locator(".answers .citation").click();
  await expect(page.locator(".reader mark")).toContainText(
    "let's everybody keep cool",
  );
  await page.keyboard.press("Escape");
  await button(page, "Global").click();
  await expect(page.locator(".answers")).toContainText("speaker’s exact words");
  await button(page, "Search the source material").click();
  await expect(page.getByLabel("Search passages")).toHaveValue(
    "let’s everybody keep cool",
  );
  await expect(page.locator(".result-table")).toContainText("F850");
  await expect(page.locator(".result-table mark").first()).toHaveText(
    "let's everybody keep cool",
  );
});

test("live Standard retrieval responds to questions, starting entities and difference filters", async ({
  page,
}) => {
  await page.goto("/#lab");
  await button(page, "Model audit").click();
  await button(page, "Ask your own").click();
  const submit = button(page, "Search both");
  const input = page.getByRole("textbox", {
    name: "Question about the seven filter passages",
  });
  await submit.click();
  const cards = page.locator(".live-results article");
  await expect(cards).toHaveCount(2);
  await expect(page.locator(".study-caption")).toContainText(
    "5 starting entities",
  );
  await expect(
    page.getByRole("button", { name: /Generate with Qwen3/ }),
  ).toHaveCount(0);
  await expect(cards.first().locator(".run-metrics b")).toHaveText([
    "9",
    "5",
    "4",
    "2",
  ]);
  await expect(cards.last().locator(".run-refs .citation")).toHaveText([
    "B7354",
    "B7367",
    "B5328",
  ]);
  const differences = page.getByLabel("Hide shared names and passages");
  await differences.check();
  await expect(cards.first()).toContainText(
    "All passages appear in both results.",
  );
  await expect(cards.last().locator(".run-refs .citation")).toHaveText([
    "B5328",
  ]);
  await expect(cards.last().locator(".retrieved-entities span")).toHaveText([
    "LIOH CANNISTERS",
    "WATER",
  ]);
  await button(page, "Inspect context for run 2").click();
  const dialog = page.locator(".study-context");
  await expect(dialog.locator("pre")).toContainText("-----Sources-----");
  await expect(dialog.getByRole("button", { name: /Open source/ })).toHaveCount(
    3,
  );
  await audit(page);
  const download = page.waitForEvent("download");
  await button(page, "Export JSON").click();
  const result = JSON.parse(
    readFileSync(await (await download).path(), "utf8"),
  );
  expect(result.answer).toBeNull();
  expect(result.seeds).toBe(5);
  expect(result.context).toEqual(await dialog.locator("pre").textContent());
  await dialog.getByRole("button", { name: "Open source B7354" }).click();
  await expect(page.locator(".reader")).toContainText("7.5");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await differences.uncheck();
  const seeds = page.getByRole("combobox", { name: "Starting entities" });
  await seeds.selectOption("1");
  await expect(page.locator(".new-settings")).toBeVisible();
  await submit.click();
  await expect(page.locator(".study-caption")).toContainText(
    "1 starting entity",
  );
  await expect(cards.last().locator(".run-metrics b")).toHaveText([
    "2",
    "2",
    "2",
    "2",
  ]);
  await seeds.selectOption("5");
  await input.fill(
    "How did the crew use tape and a cue card to adapt the carbon dioxide filters?",
  );
  await input.press("Enter");
  await expect(page.locator(".study-caption")).toContainText(
    "5 starting entities",
  );
  await expect(page.locator(".diff-grid .included").first()).toContainText(
    "Passage retrieved",
  );
  await expect(cards.last()).toContainText("A5995");
  await expect(cards.first()).not.toContainText("A5995");
  await audit(page);
  await button(page, "Look up a time").click();
  await expect(page.locator(".live-results")).toHaveCount(0);
  await button(page, "Ask your own").click();
  await expect(cards.last()).toContainText("A5995");
  await page.setViewportSize({ width: 320, height: 760 });
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBe(320);
  await button(page, "Ask the Explorer").click();
  await expect(page.locator(".answers")).toContainText("arch");
  await expect(button(page, "Draft with Qwen3")).toHaveCount(0);
});

test("live index errors preserve saved examples and allow a fresh search", async ({
  page,
}) => {
  await page.goto("/#lab");
  await button(page, "Model audit").click();
  await button(page, "Ask your own").click();
  await page.route("**/api/study", (r) => r.fulfill({ status: 500 }), {
    times: 1,
  });
  await button(page, "Search both").click();
  await expect(page.getByRole("alert")).toBeVisible();
  await button(page, "Explain the fix").click();
  await expect(page.locator(".run-cards")).toContainText("communication tool");
  await button(page, "Ask your own").click();
  await button(page, "Search both").click();
  await expect(page.locator(".live-results article")).toHaveCount(2);
});

test("radio search changes the native context at the exact second of Lovell’s call", async ({
  page,
}) => {
  await page.goto("/#timeline");
  await button(page, "Play timeline").click();
  await button(page, "Radio search").click();
  const dialog = page.getByRole("dialog", { name: "Radio search" });
  const clock = dialog.getByLabel("Elapsed time");
  const calls = dialog.locator(".radio-call");
  const results = dialog.locator(".radio-hit");
  await expect(clock).toHaveValue("055:54:54");
  await expect(dialog.locator(".radio-nav")).toContainText("2,274 calls");
  await expect(calls).toHaveCount(0);
  await expect(results).toHaveCount(3);
  await expect(dialog.locator(".radio-comparison")).not.toContainText("A2197");
  await button(page, "Next mention").click();
  await expect(clock).toHaveValue("055:55:35");
  await expect(calls).toContainText("Jim Lovell");
  await expect(results.first().locator("summary")).toContainText("A2197");
  await expect(dialog.locator(".radio-method")).toContainText(
    "8 later lines from 2 passages",
  );
  const method = dialog.locator(".radio-method details");
  await expect(method.locator("p").first()).toBeHidden();
  await method.locator("summary").click();
  await expect(method.getByText(/cosine similarity/)).toBeVisible();
  await method.locator("summary").click();
  await results.first().locator("summary").click();
  await expect(results.first().locator(".turn time")).toHaveText([
    "055:55:19",
    "055:55:20",
    "055:55:28",
    "055:55:35",
  ]);
  await expect(dialog.locator(".radio-phrases button")).toHaveText([
    "HOUSTON",
    "MAIN B BUS UNDERVOLT",
  ]);
  await audit(page);
  await button(page, "One second earlier").click();
  await expect(clock).toHaveValue("055:55:34");
  await expect(calls).toHaveCount(0);
  await expect(results).toHaveCount(3);
  await expect(dialog.locator(".radio-comparison")).not.toContainText(
    "MAIN B BUS UNDERVOLT",
  );
  await button(page, "One second later").click();
  await button(page, "HOUSTON").click();
  await expect(dialog.getByLabel("Search spoken words")).toHaveValue("HOUSTON");
  await expect(calls).toHaveCount(3);
  await button(page, "Event time").click();
  await expect(clock).toHaveValue("055:54:54");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(button(page, "Play timeline")).toBeVisible();
  await expect(page.locator(".flight-clock")).toContainText("055:54:54");
});

test("radio search separates crew and controller calls before reopening the full archive", async ({
  page,
}) => {
  await page.setViewportSize({ width: 350, height: 760 });
  await page.goto("/#timeline");
  await button(page, "Radio search").click();
  const dialog = page.getByRole("dialog", { name: "Radio search" });
  const cutoff = dialog.getByLabel("Elapsed time");
  const hits = dialog.locator(".radio-call");
  for (const [clue, time, id] of [
    ["Taxes", "024:18:28", "A829"],
    ["Lifeboat", "057:23:11", "F3093"],
    ["Air filter", "090:37:32", "A5991"],
    ["Venting", "056:09:07", "A2239"],
  ]) {
    await button(page, clue).click();
    await expect(hits).toHaveCount(0);
    await button(page, "Next mention").click();
    await expect(cutoff).toHaveValue(time);
    await expect(hits.locator(".ref-code")).toHaveText([id]);
  }
  await expect(hits.locator("mark")).toHaveText([
    "venting something",
    "venting something",
  ]);
  await button(page, "Next mention").click();
  await expect(cutoff).toHaveValue("056:09:16");
  await expect(hits.locator(".ref-code")).toHaveText(["F777", "A2239"]);
  await expect(dialog.getByLabel("Exact wording")).toContainText(
    "9 seconds apart",
  );
  await expect(dialog.getByLabel("Related passages")).toContainText(
    "0 of 3 contain the exact words",
  );
  await expect(
    dialog.locator(".radio-hit").first().locator("summary"),
  ).toContainText("A439");
  await expect(
    dialog
      .locator(".scroll-dialog")
      .evaluate((el) => el.scrollWidth - el.clientWidth),
  ).resolves.toBe(0);
  await button(page, "Previous mention").click();
  await expect(cutoff).toHaveValue("056:09:07");
  await dialog.getByLabel("Radio channel").selectOption("F");
  await expect(hits).toHaveCount(0);
  await button(page, "Next mention").click();
  await expect(hits.locator(".ref-code")).toHaveText(["F777"]);
  await expect(dialog.locator(".radio-hit")).toHaveCount(3);
  for (const code of await dialog
    .locator(".radio-hit .ref-code")
    .allTextContents())
    expect(code).toMatch(/^F\d+$/);
  await button(page, "What was venting into space?").click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".answers")).toContainText("tank 1");
});

test("radio search handles invalid times, a failed search and a late response", async ({
  page,
}) => {
  await page.goto("/#timeline");
  await page.route("**/api/radio", (route) => route.abort(), { times: 1 });
  await button(page, "Radio search").click();
  const dialog = page.getByRole("dialog", { name: "Radio search" });
  await expect(dialog.getByRole("alert")).toContainText("unavailable");
  await button(page, "Retry").click();
  await expect(dialog.locator(".radio-hit")).toHaveCount(3);
  const cutoff = dialog.getByLabel("Elapsed time");
  await cutoff.fill("145:12:34");
  await expect(cutoff).toHaveAttribute("aria-invalid", "true");
  await expect(dialog.locator("#stamp-hint")).toContainText(
    "Showing calls through 055:54:54",
  );
  await cutoff.press("Tab");
  await expect(cutoff).toHaveValue("055:54:54");
  let release!: () => void;
  let received!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const sent = new Promise<void>((resolve) => {
    received = resolve;
  });
  await page.route(
    "**/api/radio",
    async (route) => {
      const response = await route.fetch();
      received();
      await gate;
      await route.fulfill({ response });
    },
    { times: 1 },
  );
  await cutoff.fill("055:55:35");
  await cutoff.press("Enter");
  await sent;
  await expect(dialog.locator(".radio-call")).toHaveCount(1);
  await dialog.getByLabel("Radio cutoff").press("Home");
  await expect(dialog.getByLabel("Related passages")).toContainText(
    "No calls on this channel yet.",
  );
  release();
  await expect(dialog.locator(".radio-call")).toHaveCount(0);
  await expect(dialog.locator(".radio-hit")).toHaveCount(0);
  await dialog.getByLabel("Radio cutoff").press("End");
  await expect(dialog.locator(".radio-nav")).toContainText("15,143 calls");
  await expect(cutoff).toHaveValue("142:55:12");
  await button(page, "Clear radio search").click();
  await expect(dialog.locator(".radio-hit")).toHaveCount(0);
  await expect(button(page, "Next mention")).toBeDisabled();
});

test("Search replay matches all 12 recorded calls and links to the readback", async ({
  page,
}) => {
  const traces: ModelTrace[] = JSON.parse(
    readFileSync("public/model-methods.json", "utf8"),
  );
  await page.goto("/#lab");
  await button(page, "Search replay").click();
  const chooser = page.locator(".method-selector button");
  await expect(chooser).toHaveCount(4);
  await expect(page.locator(".live-method")).toHaveCount(0);
  await audit(page);
  await button(page, "All four answers").click();
  const compare = page.locator("dialog.recorded-grid");
  await expect(compare.locator(".method-answer")).toHaveCount(4);
  await audit(page);
  for (const [i, t] of traces.entries()) {
    await expect(compare.locator(".method-answer > p").nth(i)).toHaveText(
      t.answer,
    );
  }
  const original = compare
    .getByRole("button", { name: "Open source A5995" })
    .first();
  await original.click();
  await expect(page.locator(".reader")).toContainText("form an arch");
  await page.keyboard.press("Escape");
  await expect(compare).toBeVisible();
  await expect(original).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(button(page, "All four answers")).toBeFocused();
  await expect(page.locator(".recorded .call-viewer")).toBeHidden();
  await page.getByText("Inspect model calls", { exact: true }).click();
  let calls = 0;
  for (const [i, t] of traces.entries()) {
    const item = chooser.nth(i);
    await item.click();
    await expect(item).toHaveAttribute("aria-pressed", "true");
    const total = t.calls.reduce((sum, c) => sum + c.prompt + c.output, 0);
    await expect(item).toHaveAccessibleName(
      new RegExp(total.toLocaleString("en-US") + " tokens"),
    );
    await expect(page.locator(".recorded .method-answer > p")).toHaveText(
      t.answer,
    );
    for (const [j, c] of t.calls.entries()) {
      if (t.calls.length > 1)
        await page.locator(".call-path button").nth(j).click();
      const links = page.locator(".call-viewer .replay-sources button");
      await expect(links).toHaveCount(c.sources.length);
      for (const [k, id] of c.sources.entries())
        await expect(links.nth(k)).toHaveAccessibleName("Open source " + id);
      await button(page, "Inspect call").click();
      await expect(page.locator(".replay-messages")).toBeVisible();
      expect(
        await page.locator(".replay-messages pre").allTextContents(),
      ).toEqual([...c.messages.map((m) => m.content), c.reply]);
      if (calls === 0) await audit(page);
      await page.keyboard.press("Escape");
      calls++;
    }
  }
  expect(calls).toBe(12);
  await button(page, "Previous model call").click();
  await expect(button(page, "Local 3")).toHaveAttribute("aria-pressed", "true");
  await button(page, "Next model call").click();
  await expect(button(page, "Next model call")).toBeDisabled();
});

test("Search replay reconstructs all four Local prompts byte for byte on a phone", async ({
  page,
}) => {
  const { variants } = JSON.parse(
    readFileSync("public/prompt-variants.json", "utf8"),
  );
  const traces: ModelTrace[] = JSON.parse(
    readFileSync("public/model-methods.json", "utf8"),
  );
  const local = traces.find((t) => t.mode === "local")!;
  await page.setViewportSize({ width: 350, height: 780 });
  await page.route("**/model-methods.json", (r) => r.fulfill({ status: 503 }), {
    times: 1,
  });
  await page.goto("/#lab");
  await button(page, "Search replay").click();
  await expect(page.getByRole("alert")).toContainText(
    "Couldn’t load the saved calls",
  );
  await button(page, "Retry").click();
  await expect(page.locator(".variants")).toBeHidden();
  await page.getByText("Compare prompts", { exact: true }).click();
  await expect(page.locator(".variants")).toBeVisible();
  await expect(page.locator(".readback")).toContainText("form an arch");
  expect(variants).toHaveLength(4);
  for (const v of variants) {
    await page
      .getByLabel("Community reports", { exact: true })
      .setChecked(v.reports);
    await page
      .getByLabel("Entities and relationships", { exact: true })
      .setChecked(v.graph);
    await expect(page.locator(".variant-answer p")).toHaveText(v.answer);
    await button(page, "Inspect prompt").click();
    await expect(page.locator(".replay-messages")).toBeVisible();
    const [system, question, reply] = await page
      .locator(".replay-messages pre")
      .allTextContents();
    expect(createHash("sha256").update(system).digest("hex")).toBe(v.sha256);
    expect(question).toBe(local.question);
    expect(reply).toBe(v.answer);
    expect(system.includes("-----Reports-----")).toBe(v.reports);
    expect(system.includes("-----Entities-----")).toBe(v.graph);
    await page.keyboard.press("Escape");
  }
  await audit(page);
  expect(
    await page
      .locator("main")
      .evaluate((el) => el.scrollWidth - el.clientWidth),
  ).toBe(0);
});

test("a scope limit explains a misleading match and opens the full archive on that term", async ({
  page,
}) => {
  await page.goto("/#explorer");
  await ask(page, "How much did the mission cost?");
  const answer = page.locator(".answers");
  await expect(answer).toContainText("No supporting evidence");
  await expect(answer).toContainText("financial budget");
  await expect(answer.locator(".citation")).toHaveCount(0);
  await expect(page.getByText("Draft with Qwen3")).toHaveCount(0);
  await button(page, "Search Sources for “cost”").click();
  await expect(page.getByLabel("Search passages")).toHaveValue("cost");
  await expect(page.locator(".result-table mark").first()).toHaveText(/cost/i);
  await page.getByRole("link", { name: "Explorer", exact: true }).click();
  await ask(page, "Tell me about the crew");
  for (const name of ["Jim Lovell", "Jack Swigert", "Fred Haise"])
    await expect(answer).toContainText(name);
  await answer
    .getByRole("button", { name: "Open source B4490" })
    .first()
    .click();
  await expect(page.locator(".reader")).toContainText("Lovell");
});

// The reviewed links stay anchored when labels have to move. These questions
// leave very little room between selected entities, passage numbers and tools.
const full = process.env.FLIGHTPATH_LAYOUT_AUDIT === "1";
for (const mode of full ? ["local", "global", "drift"] : ["local"]) {
  test(
    mode +
      " answer labels stay clear of links, passages, selected entities and map controls",
    async ({ page }) => {
      test.setTimeout(full ? 360000 : 100000);
      await page.goto("/#explorer");
      await page.mouse.move(1, 1);
      await page.evaluate(() => document.fonts.ready);
      if (mode !== "local") {
        await page.locator(".mode-trigger").click();
        await page
          .locator(".mode-list button")
          .filter({ hasText: new RegExp(mode + " search", "i") })
          .click();
      }
      const prompts = full
        ? new Set([
            ...suggestions.map(({ q }) => q),
            ...Object.values(methodQuestions),
            ...events.map(({ question }) => question),
          ])
        : [
            tape,
            "What was venting into space?",
            "How did the crew get home?",
            "How did oxygen loss affect power?",
            "What happened during launch?",
          ];
      for (const q of prompts) {
        const [response] = await Promise.all([
          page.waitForResponse((r) => r.url().endsWith("/api/ask")),
          ask(page, q),
        ]);
        const result: Answer = await response.json();
        expect(result.question).toBe(q);
        expect(result.mode).toBe(mode);
        const edgeIds = result.blocks.map((b) => b.edge).filter(Boolean);
        const curves = page.locator('.edge-line[stroke="#fff"][opacity="1"]');
        await expect(curves).toHaveCount(new Set(edgeIds).size);
        // Some searches return only a quotation or explicitly abstain.
        if (!edgeIds.length && mode !== "local") continue;
        if (edgeIds.length)
          await expect(
            page.locator(".source-dot[data-citation]").first(),
          ).toBeVisible();
        for (const [width, height] of [
          [320, 568],
          [360, 720],
          [375, 667],
          [390, 844],
          [414, 896],
          [844, 390],
          ...(full
            ? [
                [610, 960],
                [1180, 720],
                [1440, 900],
              ]
            : []),
          [1344, 1100],
          [1920, 1080],
        ]) {
          await page.setViewportSize({ width, height });
          // ResizeObserver measures the map and its controls before reframing.
          await page.evaluate(async () => {
            for (let i = 0; i < 4; i++)
              await new Promise(requestAnimationFrame);
          });
          const overlaps = await page.locator(".graph-stage").evaluate(
            (stage, endpoints) => {
              const targets = Array.from(
                stage.querySelectorAll('.map-node[opacity="1"]'),
              );
              const boxes = Array.from(
                stage.querySelectorAll(
                  ".map-actions,.legend,.graph-tools,.source-dot[data-citation] circle:last-of-type",
                ),
              );
              const area = stage.getBoundingClientRect();
              const errors: string[] = [];
              for (const node of targets) {
                const label = node.querySelector("text")!;
                const a = label.getBoundingClientRect();
                if (
                  a.left < area.left - 1 ||
                  a.right > area.right + 1 ||
                  a.top < area.top ||
                  a.bottom > area.bottom
                )
                  errors.push(label.textContent + " clipped");
                for (const el of [
                  ...boxes,
                  ...targets
                    .filter((other) => other !== node)
                    .map((n) => n.querySelector(".node-glyph >:first-child")!),
                ]) {
                  const b = el.getBoundingClientRect();
                  if (
                    Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
                    Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1
                  )
                    errors.push(
                      label.textContent +
                        " overlaps " +
                        (el.closest("[data-node]")?.getAttribute("data-node") ??
                          el.tagName),
                    );
                }
                boxes.push(label);
              }
              // Use the browser's SVG geometry, independently of the layout code.
              // The labels of unrelated nodes can sit across a long bent link.
              const curves = Array.from(
                stage.querySelectorAll<SVGPathElement>(
                  '.edge-line[stroke="#fff"][opacity="1"]',
                ),
              );
              for (const curve of curves) {
                const id = curve
                  .closest("[data-edge]")!
                  .getAttribute("data-edge")!;
                const length = curve.getTotalLength(),
                  matrix = curve.getScreenCTM()!;
                const samples = Math.ceil((length * matrix.a) / 2);
                const points = Array.from({ length: samples + 1 }, (_, i) =>
                  curve
                    .getPointAtLength((length * i) / samples)
                    .matrixTransform(matrix),
                );
                for (const node of targets) {
                  const key = node.getAttribute("data-node")!;
                  const label = node
                    .querySelector("text")!
                    .getBoundingClientRect();
                  if (
                    points.some(
                      (p) =>
                        p.x > label.left &&
                        p.x < label.right &&
                        p.y > label.top &&
                        p.y < label.bottom,
                    )
                  )
                    errors.push(id + " crosses label " + key);
                  if (endpoints[id].includes(key)) continue;
                  const glyph = node
                    .querySelector(".node-glyph >:first-child")!
                    .getBoundingClientRect();
                  if (
                    points.some(
                      (p) =>
                        Math.hypot(
                          p.x - glyph.x - glyph.width / 2,
                          p.y - glyph.y - glyph.height / 2,
                        ) <
                        Math.min(glyph.width, glyph.height) * 0.46,
                    )
                  )
                    errors.push(id + " crosses node " + key);
                }
              }
              return errors;
            },
            Object.fromEntries(
              graph.edges.map((e) => [e.id, [e.source, e.target]]),
            ),
          );
          expect(overlaps, q + " at " + width + " × " + height).toEqual([]);
        }
      }
    },
  );
}
