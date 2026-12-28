import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { tourQuestion } from "../src/questions";

const summary = "The crew used tape to fit spare filters in the lunar module.";
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

// Run the actual local GraphRAG searches. Wrap their real evidence in a
// controllable stream to exercise the optional client without any remote calls.
async function setUp(page: Page, guided = false) {
  await page.clock.install();
  await page.route("**/graph.json", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      headers: { ...response.headers(), "X-Flightpath-Search": "foundry" },
    });
  });
  await page.addInitScript(
    ({ summary, guided }) => {
      if (!guided) localStorage.setItem("flightpath-introduction-v1", "seen");
      const original = window.fetch;
      window.fetch = async (input, config) => {
        const response = await original(input, config);
        if (input !== "/api/ask" && input !== "/api/compare") return response;
        if (
          !new Headers(config?.headers)
            .get("accept")
            ?.includes("text/event-stream")
        ) {
          throw new Error("Missing stream request");
        }
        const rows =
          input === "/api/ask"
            ? [await response.json()]
            : (await response.text())
                .trim()
                .split("\n\n")
                .map((line) => JSON.parse(line.slice(5)).answer);
        const destination = input === "/api/ask" ? "single" : "comparison";
        return new Response(
          new ReadableStream({
            start(controller) {
              const push = (
                answer: {
                  mode: string;
                  blocks: { text: string; refs: string[] }[];
                },
                done: boolean,
              ) => {
                const item = answer.blocks[0];
                const event = {
                  mode: answer.mode,
                  stage: done ? undefined : "evidence",
                  answer: {
                    ...answer,
                    embedding: "text-embedding-3-large",
                    synthesis: {
                      model: "gpt-6.1-luna",
                      status: done ? "ready" : "pending",
                      claims: done
                        ? [
                            {
                              text: summary,
                              refs: item.refs,
                              supports: [
                                { item: 1, fragment: item.text.slice(0, 20) },
                              ],
                            },
                          ]
                        : [],
                      elapsed: done ? 457 : undefined,
                    },
                  },
                };
                const bytes = new TextEncoder().encode(
                  "data: " + JSON.stringify(event) + "\r\n\r\n",
                );
                const split = bytes.findIndex((v) => v > 127) + 1 || 19;
                controller.enqueue(bytes.slice(0, split));
                controller.enqueue(bytes.slice(split));
              };
              const finish = () => {
                for (const row of rows) push(row, true);
                controller.close();
              };
              window.addEventListener(destination, finish, { once: true });
              config!.signal!.addEventListener(
                "abort",
                () => {
                  window.removeEventListener(destination, finish);
                  controller.error(config!.signal!.reason);
                },
                { once: true },
              );
              for (const row of rows) push(row, false);
            },
          }),
          { headers: { "content-type": "text/event-stream" } },
        );
      };
    },
    { summary, guided },
  );
  const archive = page.waitForEvent("requestfinished", (r) =>
    r.url().endsWith("/archive.json"),
  );
  await page.goto(guided ? "/#intro/3" : "/#explorer");
  if (guided) {
    await button(page, "Open Explorer").click();
    await archive;
    await button(page, "Ask the graph").click();
    await expect(button(page, "Inspect a link")).toBeVisible();
    return;
  }
  await expect(
    page.getByText("Questions are sent to Microsoft Foundry."),
  ).toBeVisible();
  await archive;
  await button(page, tourQuestion).click();
  await expect(page.locator(".answers")).toContainText("7.5");
  await expect(page.getByText("Luna is reading the evidence…")).toBeVisible();
}

function finish(page: Page, event = "single") {
  return page.evaluate((name) => window.dispatchEvent(new Event(name)), event);
}

test("the guided repair stays usable while the summary arrives", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await setUp(page, true);
  await button(page, "Inspect a link").click();
  await button(page, "See the report").click();
  await expect(page.locator(".reader mark")).toContainText("7.5");
  await finish(page);
  await expect(page.locator(".reader mark")).toContainText("7.5");
  await page.keyboard.press("Escape");
  await expect(page.locator(".tour-tip")).toContainText("4 / 5");
  await button(page, "Exit tour").click();
  await button(page, "Back to answer").click();
  await expect(page.locator(".rail .answers")).toContainText(summary);
  await button(page, "View evidence").click();
  await expect(page.locator(".rail .answers")).toContainText("7.5");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
});

for (const stayInDialog of [true, false]) {
  test(
    "keep the pending single search in " +
      (stayInDialog ? "Compare" : "the reopened graph"),
    async ({ page }) => {
      let queries = 0;
      page.on("request", (r) => {
        if (r.url().endsWith("/api/ask")) queries++;
      });
      await setUp(page);
      await button(page, "Compare methods").click();
      await expect(page.locator(".compare-grid .answers")).toHaveCount(4);
      await button(page, "Local search result").click();
      const row = page.locator(".comparison-full");
      await expect(row.locator(".synthesis")).toContainText("Luna is reading");
      if (!stayInDialog) await button(page, "Open in graph").click();
      await finish(page);
      if (stayInDialog) {
        await expect(row.locator(".answers")).toContainText(summary);
        await finish(page, "comparison");
        await button(page, "Open in graph").click();
      }
      await expect(page.locator(".rail .answers")).toContainText(summary);
      expect(queries).toBe(1);
    },
  );
}

test("open an unfinished DRIFT comparison without losing or repeating its summary", async ({
  page,
}) => {
  const calls: string[] = [];
  page.on("request", (r) => {
    const path = new URL(r.url()).pathname;
    if (path === "/api/ask" || path === "/api/compare") calls.push(path);
  });
  await setUp(page);
  await finish(page);
  await button(page, "Compare methods").click();
  await expect(page.locator(".compare-grid .answers")).toHaveCount(4);
  await button(page, "DRIFT search result").click();
  await button(page, "Open in graph").click();
  await expect(page.locator(".rail .synthesis")).toContainText(
    "Luna is reading",
  );
  await finish(page, "comparison");
  await expect(page.locator(".rail .answers")).toContainText(summary);
  await button(page, "Global").click();
  await expect(page.locator(".rail .answers")).toContainText(summary);
  expect(calls).toEqual(["/api/ask", "/api/compare"]);
});

test("view Luna's citation, inspect the evidence, copy both and compare", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await setUp(page);
  await finish(page);
  await expect(page.locator(".answers")).toContainText(summary);
  await expect(page.locator(".synthesis")).toContainText("GPT-6.1 Luna");
  await page.locator(".answers .citation").first().click();
  await expect(page.locator("dialog.reader")).toBeVisible();
  await page.keyboard.press("Escape");
  await button(page, "View evidence").click();
  await expect(page.locator(".answers")).toContainText("7.5");
  await button(page, "View AI summary").click();
  await button(page, "Copy").click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain(summary);
  expect(copied).toContain("B7367");
  await button(page, "How this answer was found").click();
  await expect(page.locator(".trace-content")).toContainText(
    "text-embedding-3-large",
  );
  await expect(page.locator(".trace-content")).toContainText(
    "457 ms synthesis",
  );
  await button(page, "Compare methods").click();
  await expect(page.locator(".compare-grid .answers")).toHaveCount(4);
  await button(page, "DRIFT search result").click();
  await expect(page.locator(".comparison-full .answers")).toContainText("7.5");
  await finish(page, "comparison");
  await expect(page.locator(".comparison-full .answers")).toContainText(
    summary,
  );
  await button(page, "Open in graph").click();
  await expect(page.locator(".rail .answers")).toContainText(summary);
  await expect(button(page, "DRIFT")).toHaveAttribute("aria-pressed", "true");
  const violations = (
    await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
      .analyze()
  ).violations;
  expect(violations.map((v) => v.id)).toEqual([]);
});

test("evidence survives a lost summary and the comparison can be reopened on mobile", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await setUp(page);
  await page.clock.fastForward(23000);
  await expect(page.locator(".synthesis")).toContainText("summary unavailable");
  await expect(page.locator(".answers")).toContainText("7.5");
  await button(page, "Compare methods").click();
  await expect(page.locator(".compare-grid .answers")).toHaveCount(4);
  await page.clock.fastForward(23000);
  await button(page, "DRIFT search result").click();
  await expect(page.locator(".comparison-full .synthesis")).toContainText(
    "summary unavailable",
  );
  await button(page, "Close dialog").click();
  await button(page, "Compare methods").click();
  await expect(page.locator(".compare-grid .answers")).toHaveCount(4);
  await button(page, "Global search result").click();
  await button(page, "Open in graph").click();
  await expect(page.locator(".rail .answers")).toContainText("7.5");
  await expect(page.locator(".synthesis")).toContainText("summary unavailable");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
});

test("a late summary cannot remove a keyboard-focused source", async ({
  page,
}) => {
  await setUp(page);
  const evidence = page.locator(".answers .citation").first();
  await evidence.focus();
  await finish(page);
  await expect(button(page, "View AI summary")).toBeVisible();
  await expect(evidence).toBeFocused();
  await expect(page.locator(".answers")).toContainText("7.5");
  await button(page, "View AI summary").click();
  await expect(page.locator(".answers")).toContainText(summary);
});
