import { button } from "./helpers";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { modeKeys, modes } from "../../src/model";
import { methodQuestions, tourQuestion } from "../../src/explorer/questions";

const click = (page: Page, name: string) => button(page, name).click();
const escape = (page: Page) => page.keyboard.press("Escape");

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("flightpath-introduction-v1", "seen");
    // Check destinations at the browser's navigation boundary without depending
    // on a third party's uptime or making requests to GitHub.
    document.addEventListener("click", (event) => {
      const a = (event.target as Element).closest("a");
      if (a && a.origin !== location.origin) {
        event.preventDefault();
        document.documentElement.dataset.outbound = a.href;
      }
    });
  });
});

async function links(page: Page, scope: Locator) {
  const anchors = scope.locator("a[href]:visible");
  await expect(anchors.first()).toBeVisible();
  for (const link of await anchors.all()) {
    const href = (await link.getAttribute("href"))!;
    if ((await link.getAttribute("download")) !== null) {
      expect(href).toMatch(/^\/[a-z-]+\.(json|zip)$/);
      const event = page.waitForEvent("download");
      await link.click();
      const download = await event;
      expect(download.suggestedFilename()).toBe(href.slice(1));
      expect(
        readFileSync(await download.path()).equals(
          readFileSync("public" + href),
        ),
      ).toBe(true);
    } else {
      const url = new URL(href);
      expect(url.protocol).toBe("https:");
      expect([
        "github.com",
        "ntrs.nasa.gov",
        "arxiv.org",
        "www.nasa.gov",
        "apollo13realtime.org",
      ]).toContain(url.hostname);
      await expect(link).toHaveAttribute("target", "_blank");
      await expect(link).toHaveAttribute("rel", /noreferrer/);
      await link.click();
      await expect(page.locator("html")).toHaveAttribute(
        "data-outbound",
        url.href,
      );
    }
  }
}

test("overview and intro references work and a failed graph can return to the overview", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("link", { name: "Flightpath on GitHub" }),
  ).toHaveAttribute(
    "href",
    "https://github.com/yzyydev/flightpath-apollo-13-ms-graph-rag",
  );
  await links(page, page.locator(".header-end"));
  await click(page, "Aquarius");
  await links(page, page.getByRole("dialog"));
  await escape(page);
  await page.goto("/#intro");
  await links(page, page.locator("main"));
  await page.route("**/graph.json", (r) => r.abort(), { times: 1 });
  await click(page, "Skip intro");
  await click(page, "Back to overview");
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator(".launch-copy")).toBeVisible();
});

test("previewing search methods keeps the draft and only runs a search on request", async ({
  page,
}) => {
  const requests: string[] = [];
  page.on("request", (request) => {
    if (request.url().endsWith("/api/ask"))
      requests.push(request.postDataJSON().mode);
  });
  await page.goto("/#explorer");
  const field = page.getByLabel("Ask about Apollo 13");
  await field.fill(methodQuestions.local);
  const picker = button(page, "Local search, choose search method");
  await picker.press("Enter");
  await page.keyboard.press("Tab");
  await expect(button(page, "Search guide")).toBeFocused();
  await page.keyboard.press("Enter");
  const guide = page.getByRole("dialog", { name: "Search guide" });
  const preview = (name: string) =>
    guide.getByRole("button", { name, exact: true });
  await expect(preview("Local")).toHaveAttribute("aria-pressed", "true");
  for (const mode of modeKeys) {
    const option = preview(modes[mode].title);
    await option.click();
    await expect(option).toHaveAttribute("aria-pressed", "true");
    await expect(guide).toContainText(methodQuestions[mode]);
  }
  await escape(page);
  await expect(picker).toBeFocused();
  await expect(field).toHaveValue(methodQuestions.local);
  expect(requests).toEqual([]);

  await field.press("Enter");
  await expect(page.locator(".answers")).toBeVisible();
  await click(page, "Search guide");
  await preview("Global").click();
  await expect(preview("Run Global search")).toBeVisible();
  await escape(page);
  await expect(button(page, "Local")).toHaveAttribute("aria-pressed", "true");
  await expect(button(page, "Search guide")).toBeFocused();
  expect(requests).toEqual(["local"]);

  await click(page, "Search guide");
  await preview("Basic").click();
  await preview("Run Basic search").click();
  await expect(page.locator(".answers")).toBeVisible();
  await expect(button(page, "Basic")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".question")).toHaveText(methodQuestions.local);
  expect(requests).toEqual(["local", "basic"]);
});

test.describe("mobile search guide", () => {
  test.use({
    viewport: { width: 320, height: 568 },
    isMobile: true,
    hasTouch: true,
  });

  test("opens directly from both screens and previews all four methods", async ({
    page,
  }) => {
    await page.goto("/#explorer");
    const open = button(page, "Search guide");
    const guide = page.getByRole("dialog", { name: "Search guide" });
    const preview = (name: string) =>
      guide.getByRole("button", { name, exact: true });
    await expect(open).toBeInViewport({ ratio: 1 });
    const field = page.getByLabel("Ask about Apollo 13");
    await field.fill(tourQuestion);
    await open.tap();
    for (const mode of modeKeys) {
      const option = preview(modes[mode].title);
      await expect(option).toBeInViewport({ ratio: 1 });
      await option.tap();
      await expect(guide).toContainText(methodQuestions[mode]);
    }
    await preview("Use Basic search").tap();
    await expect(field).toHaveValue(tourQuestion);
    await expect(
      button(page, "Basic search, choose search method"),
    ).toBeVisible();
    await button(page, "Ask the graph").tap();
    await expect(page.locator(".answers")).toBeVisible();
    await expect(open).toBeInViewport({ ratio: 1 });
    await open.tap();
    await expect(preview("Basic")).toHaveAttribute("aria-pressed", "true");
    await preview("Local").tap();
    await preview("Run Local search").tap();
    await expect(page.locator(".question")).toHaveText(tourQuestion);
    await expect(button(page, "Local")).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator(".answers")).toContainText("7.5");
  });
});

test("on a narrow screen the guide sets the next method independently", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/#explorer");
  await click(page, methodQuestions.local);
  await expect(page.locator(".answers")).toBeVisible();
  const field = page.getByLabel("Ask about Apollo 13");
  await field.fill(tourQuestion);
  await click(page, "Local search, choose search method");
  await page.locator(".mode-list .guide-trigger").click();
  const guide = page.getByRole("dialog", { name: "Search guide" });
  await guide.getByRole("button", { name: "DRIFT", exact: true }).click();
  await expect(guide).toContainText(methodQuestions.drift);
  const useMethod = button(page, "Use DRIFT search");
  await expect(useMethod).toBeInViewport({ ratio: 1 });
  const content = guide.locator(".scroll-dialog");
  expect(await content.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await useMethod.click();
  await expect(field).toHaveValue(tourQuestion);
  await expect(
    button(page, "DRIFT search, choose search method"),
  ).toBeFocused();
  await expect(button(page, "Local")).toHaveAttribute("aria-pressed", "true");
});

test("submit, switch methods, copy answers and sources, restore history and open help", async ({
  page,
  context,
  browserName,
}) => {
  if (browserName === "chromium")
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/#explorer");
  await links(page, page.locator(".powered"));
  await click(page, "Question history");
  await expect(page.locator("dialog.history")).toContainText("History stays");
  await click(page, "Close dialog");
  await click(page, "Local search, choose search method");
  await page
    .locator(".mode-list button")
    .filter({ hasText: "DRIFT search" })
    .click();
  await click(page, "Ask the graph");
  const field = page.getByLabel("Ask about Apollo 13");
  await expect(field).toBeFocused();
  await field.fill(tourQuestion);
  await click(page, "Ask the graph");
  await expect(button(page, "DRIFT")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".answers")).toContainText("7.5");
  if (browserName === "chromium") {
    await click(page, "Compare methods");
    await expect(page.locator(".overlap summary")).toBeVisible();
    await escape(page);
    await click(page, "Copy");
    await expect(button(page, "Copied")).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(
      "B7367",
    );
    // Switching to a result already in memory must clear the confirmation
    // about the previous answer. The clipboard itself must not change.
    await click(page, "Basic");
    expect(await button(page, "Copy").isVisible()).toBe(true);
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(
      "DRIFT search",
    );
    await click(page, "DRIFT");
    await page
      .locator(".answers")
      .getByRole("button", { name: /^Open source B7367/ })
      .first()
      .click();
    await click(page, "Copy source");
    await expect(page.locator(".reader")).toContainText("Copied");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(
      "7.5mm",
    );
    await escape(page);
  }
  await click(page, "New question");
  await click(page, "Question history");
  await page.locator(".history-list button").first().click();
  await expect(page.locator(".question")).toHaveText(tourQuestion);
  await expect(button(page, "DRIFT")).toHaveAttribute("aria-pressed", "true");
  await click(page, "New question");
  await click(page, "About this demo");
  await expect(page).toHaveURL(/#guide$/);
});

test("archive pagination, empty states, downloads and links back from a report", async ({
  page,
}) => {
  await page.goto("/#archive");
  await click(page, "About the records");
  await expect(page.locator(".archive-notes h4")).toHaveCount(3);
  await links(page, page.locator(".archive-notes"));
  await escape(page);
  const field = page.getByLabel("Search passages");
  await field.press("Enter");
  await button(page, "Next results").first().click();
  await expect(page.locator(".pagination span").first()).toHaveText(/^2 \//);
  await button(page, "Previous results").last().click();
  await expect(button(page, "Previous results").first()).toBeDisabled();
  await field.fill("this phrase is absent from the flight record");
  await expect(page.getByText("No matching passages")).toBeVisible();
  await click(page, "Show all passages");
  await expect(field).toHaveValue("");
  await field.fill("Houston");
  await click(page, "Clear search");
  await expect(field).toHaveValue("");
  await field.fill("B7367");
  await page.locator("button").filter({ hasText: "B7367" }).first().click();
  const dialog = page.locator(".reader");
  await expect(dialog).toContainText("7.5mm");
  await links(page, dialog);
  await dialog.locator(".used-by button").first().click();
  await expect(page.locator(".link-description")).toBeVisible();
  await expect(page.locator(".reader")).toHaveCount(0);
  await expect(page).toHaveURL(/#explorer$/);
});

test("a missing archive still links to the original record", async ({
  page,
}) => {
  await page.route("**/archive.json", (r) => r.abort());
  await page.goto("/#explorer");
  await click(page, tourQuestion);
  await page
    .locator(".answers")
    .getByRole("button", { name: /^Open source B7367/ })
    .first()
    .click();
  await expect(page.locator("dialog.reader")).toContainText(
    "Couldn’t load passage B7367",
  );
  await links(page, page.locator("dialog.reader"));
});

test("every evidence inspector can take the reader back to a graph or citation", async ({
  page,
}) => {
  await page.goto("/#explorer");
  await click(page, tourQuestion);
  await click(page, "Compare methods");
  await expect(page.locator(".compare-grid .answers")).toHaveCount(4);
  await page.locator(".overlap summary").click();
  await page.locator(".overlap button").filter({ hasText: "B7367" }).click();
  await expect(page.locator("dialog.reader .ref-code")).toHaveText("B7367");
  await escape(page);
  await escape(page);
  for (const [type, expected] of [
    ["Links", "Supporting evidence"],
    ["Reports", "Report findings"],
  ]) {
    const trace = page.getByText("How this answer was found", { exact: true });
    if (!(await button(page, "Inspect search records").isVisible()))
      await trace.click();
    await click(page, "Inspect search records");
    await page
      .locator(".inspect-retrieval .tab-buttons button")
      .filter({ hasText: type })
      .click();
    await page.locator(".inspected-items button").first().click();
    await expect(page.locator(".rail")).toContainText(expected);
    await page.locator(".rail .back-button").first().click();
  }
  await page.getByText("How this answer was found", { exact: true }).click();
  await page.locator(".trace-groups button").first().click();
  await expect(page.locator(".rail")).toContainText("Report findings");
  await page.locator(".rail .back-button").first().click();
  await page.getByText("How this answer was found", { exact: true }).click();
  await page.locator(".rail .chips button").first().click();
  await expect(page.locator(".node-info")).toBeVisible();
});

test("map search, category filters, wheel zoom, pointer cancellation and keyboard community navigation", async ({
  page,
}) => {
  await page.goto("/#explorer");
  const map = page.locator("svg.map");
  await expect(map.locator(".map-node")).toHaveCount(14);
  const marker = map.locator(".map-node").first();
  const start = await marker.boundingBox();
  await map.hover();
  await page.mouse.wheel(0, -118);
  await expect
    .poll(async () => (await marker.boundingBox())!.width)
    .toBeGreaterThan(start!.width);
  await click(page, "Fit graph");
  const rect = (await map.boundingBox())!;
  await page.mouse.move(rect.x + 82, rect.y + 150);
  await page.mouse.down();
  await page.mouse.move(rect.x + 135, rect.y + 162, { steps: 4 });
  await map.dispatchEvent("pointercancel", {
    pointerId: 1,
    pointerType: "mouse",
  });
  const stopped = await marker.boundingBox();
  await page.mouse.move(rect.x + 200, rect.y + 185);
  await page.mouse.up();
  expect(await marker.boundingBox()).toEqual(stopped);
  await click(page, "Fit graph");
  await click(page, "Graph filters");
  const labels = map.locator(".map-node .graph-label:visible");
  await expect(labels.first()).toBeVisible();
  await page.getByLabel("Entity labels", { exact: true }).uncheck();
  await expect(labels).toHaveCount(0);
  await page.getByLabel("Entity labels", { exact: true }).check();
  for (const kind of ["People", "Spacecraft", "Systems", "Events", "Places"])
    await page
      .locator(".filters")
      .getByRole("checkbox", { name: kind })
      .uncheck();
  await expect(map.locator(".map-node")).toHaveCount(0);
  await escape(page);
  await click(page, "Show all entities");
  await expect(map.locator(".map-node")).toHaveCount(14);
  await click(page, "Communities");
  await page.locator(".cluster").nth(1).press("Enter");
  await expect(page.locator(".rail")).toContainText("Report findings");
});

test("node actions, full neighbor and citation lists, paths, and graph hit areas", async ({
  page,
}) => {
  await page.goto("/#explorer");
  const search = async () => {
    await click(page, "Search entities");
    await page.getByLabel("Search the graph").fill("Aquarius");
    await page.locator(".match-list button").first().click();
    await expect(page.locator(".node-info h2")).toHaveText("Aquarius");
  };
  await click(page, "Search entities");
  await page.getByLabel("Search the graph").fill("Odyssey");
  await click(page, "Close search");
  await expect(button(page, "Search entities")).toBeFocused();
  await search();
  await click(page, "Show all 16 connections");
  await expect(page.locator(".neighbors .icon")).toHaveCount(16);
  await page.locator(".source-list .text-button").click();
  await expect(page.locator(".source-list .ref-code")).toHaveCount(23);
  await page.locator(".neighbors .icon").first().click();
  await expect(page.locator(".node-info h2")).not.toHaveText("Aquarius");
  await page.locator(".rail .back-button").click();
  await page.locator(".node-info .child-group").click();
  await expect(page.locator(".rail")).toContainText("Report findings");
  await page.locator(".rail .back-button").click();
  await page.locator(".neighbors button").first().click();
  await click(page, "Trace another connection");
  for (const label of await page.locator(".path-selectors label").all()) {
    await label.click({ position: { x: 6, y: 6 } });
    await expect(label).toHaveClass(/waiting/);
  }
  await page.locator(".graph-tools .path-switch").click();
  await expect(page.locator(".path-selectors")).toHaveCount(0);
  await page.locator(".graph-tools .path-switch").click();
  await expect(page.locator(".path-selectors")).toBeVisible();
  await page.locator(".graph-tools .path-switch").click();
  await search();
  await click(page, "Ask about this");
  await expect(page.locator(".question")).toHaveText("Tell me about Aquarius");
  await expect(page.locator(".answers")).toBeVisible();
  const point = await page.locator("path.edge-line").evaluateAll((paths) => {
    for (const path of paths as SVGPathElement[]) {
      const p = path
        .getPointAtLength(path.getTotalLength() * 0.5)
        .matrixTransform(path.getScreenCTM()!);
      const edge = path.closest(".edge");
      if (document.elementFromPoint(p.x, p.y)?.closest(".edge") === edge)
        return { x: p.x, y: p.y, id: edge!.getAttribute("data-edge")! };
    }
    throw Error("No visible relationship");
  });
  await page.mouse.click(point.x, point.y);
  await expect(page.locator(".edge-title")).toContainText(point.id);
});

test("guide examples open the actual entity, report, comparison and answer", async ({
  page,
}) => {
  async function community() {
    await page.goto("/#guide");
    await click(page, "Connections");
    await click(page, "Communities");
  }
  await community();
  const name = await page
    .locator(".group-example .chips button")
    .first()
    .innerText();
  await page.locator(".group-example .chips button").first().click();
  await expect(page.locator(".node-info h2")).toHaveText(name);
  await community();
  await click(page, "Read the community report");
  await expect(page.locator(".rail")).toContainText("Report findings");
  await community();
  await click(page, "Retrieval");
  await click(page, "Compare methods");
  await expect(page.locator(".compare-grid .answers")).toHaveCount(4);
  await click(page, "Close dialog");
  await click(page, "Open in explorer");
  await expect(page.locator(".answers")).toContainText("7.5");
});

test("guide method cards, scored examples, documentation and export files", async ({
  page,
}) => {
  await page.goto("/#guide");
  await click(page, "Methods");
  for (const card of await page.locator(".method-cards article").all()) {
    await card.locator("button").last().click();
    await expect(page.locator(".compare-grid .answers")).toHaveCount(4);
    await escape(page);
  }
  await page.locator(".method-cards button").first().click();
  await expect(page.locator(".rail .answers")).toBeVisible();
  await page.goto("/#guide");
  await click(page, "Evaluation");
  await page
    .getByLabel("Reference questions")
    .selectOption({ label: tourQuestion });
  await links(page, page.locator(".scorecard"));
  await page.locator(".metric button.text-button").first().click();
  await expect(page.locator(".question")).toHaveText(tourQuestion);
  await page.goto("/#guide");
  await click(page, "About");
  const faq = page.locator(".guide-faq");
  await expect(faq.locator("details")).toHaveCount(6);
  for (const detail of await faq.locator("details").all()) {
    await detail.locator("summary").click();
    await expect(detail.locator("p").first()).toBeVisible();
  }
  await links(page, faq);
  await click(page, "Explore both indexes");
  await expect(page).toHaveURL(/#lab$/);
});

test("timeline navigation, chart pointer and touch target, samples and selected entity", async ({
  page,
}) => {
  await page.goto("/#timeline");
  await click(page, "All events");
  await expect(
    page.getByRole("dialog", { name: "Mission events" }),
  ).toBeVisible();
  await click(page, "Close dialog");
  await click(page, "Previous event");
  await expect(page.locator(".flight-clock")).not.toContainText("055:54:54");
  await click(page, "Telemetry");
  const chart = page.locator(".telemetry-dialog .chart");
  const slider = page.locator(".telemetry-dialog input[type=range]");
  await expect(chart).toBeVisible();
  const bounds = (await chart.boundingBox())!;
  await chart.hover({ position: { x: 12, y: 39 } });
  const time = await slider.inputValue();
  await chart.click({ position: { x: bounds.width - 22, y: 39 } });
  await expect.poll(() => slider.inputValue()).not.toBe(time);
  await links(page, page.locator(".chart-note"));
  await escape(page);
  const target = page
    .locator(".event-actions")
    .getByRole("button", { name: /^Explore / });
  const name = (await target.innerText()).replace(/^Explore /, "").trim();
  await target.click();
  await expect(page.locator(".node-info h2")).toHaveText(name);
});

test("radio search can restore an interrupted archive download and accept a typed term", async ({
  page,
}) => {
  await page.route("**/archive.json", (r) => r.abort(), { times: 1 });
  await page.goto("/#timeline");
  await click(page, "Radio search");
  const radio = page.getByRole("dialog");
  await radio.getByRole("button", { name: "Retry archive" }).click();
  const field = radio.getByLabel("Search spoken words");
  await field.fill("Houston");
  await expect(field).toHaveValue("Houston");
  await expect(radio.locator("mark").first()).toHaveText(/Houston/i);
  await expect(page.locator(".service-error")).toHaveCount(0);
});

test("phrase pair pages, occurrence navigation, both scopes, the picker and index exports", async ({
  page,
}) => {
  await page.goto("/#lab");
  await click(page, "More phrases");
  await expect(page.locator(".plot-footer")).toContainText("2 /");
  await click(page, "Previous phrases");
  await expect(button(page, "Previous phrases")).toBeDisabled();
  await page.locator(".pair-plot button").filter({ hasText: "Roger" }).click();
  for (const scope of ["Passages", "Transmissions"]) {
    const tab = page
      .locator(".pair-detail .tab-buttons button")
      .filter({ hasText: scope });
    await tab.click();
    await expect(tab).toHaveAttribute("aria-pressed", "true");
    const nav = page.locator(".sample-nav");
    const first = await nav.innerText();
    await click(page, "Next occurrence");
    await expect(nav).not.toHaveText(first);
    await click(page, "Previous occurrence");
    await expect(button(page, "Previous occurrence")).toBeDisabled();
  }
  const field = page.getByLabel("Find an extracted phrase");
  await field.click();
  await field.fill("Apollo");
  await click(page, "Clear phrase search");
  await expect(field).toHaveValue("");
  await field.click();
  await field.fill("Aquarius");
  await page.locator(".phrase-list button").first().click();
  await expect(page.locator(".lab-plot h2")).toHaveText("Aquarius");
  await page.getByText("How FastGraphRAG built these indexes").click();
  await links(page, page.locator(".lab-notes"));
});

test("lab audit and replay artifacts match the published bytes and link to local generation", async ({
  page,
}) => {
  await page.goto("/#lab");
  await click(page, "Model audit");
  await expect(page.locator(".model-audit")).toBeVisible();
  await click(page, "Compare two runs");
  await links(page, page.locator(".audit-recipe"));
  await click(page, "Ask your own");
  await click(page, "Search both");
  await links(page, page.locator(".audit-insight"));
  await click(page, "Search replay");
  const docs = page
    .locator("details")
    .filter({ hasText: "Model details and downloads" });
  await docs.locator("summary").click();
  await links(page, docs);
  await click(page, "Phrase pairs");
  await expect(page.locator(".lab-plot h2")).toHaveText("Houston");
});
