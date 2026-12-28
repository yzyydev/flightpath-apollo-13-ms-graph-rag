import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { tourQuestion as tape } from "../../src/explorer/questions";
import { sourcePoints } from "../../src/graph/layout";
import type { Answer } from "../../src/model";
import { ask, audit, button, returningVisitor } from "./helpers";
import { byId, graph } from "./records";

// These tests exercise the workspace from a returning visitor's perspective.
// Cold visits, including arrivals via deep links, are covered in onboarding.spec.ts.
test.beforeEach(returningVisitor);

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
