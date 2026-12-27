import { expect, test, type Page } from "@playwright/test";
import { tourQuestion } from "../src/questions";

function button(page: Page, name: string) {
  return page.getByRole("button", { name, exact: true });
}

async function start(page: Page, guided = false) {
  await page.clock.install();
  // The archive has its own real network transfer and deadline. Do not
  // advance its clock 23 seconds while testing an unrelated search timeout.
  const archive = page.waitForEvent(
    "requestfinished",
    (request) => new URL(request.url()).pathname === "/archive.json",
  );
  await page.goto("/#intro/3");
  await button(page, guided ? "Open Explorer" : "Skip intro").click();
  await expect(
    button(page, guided ? "Ask the graph" : tourQuestion),
  ).toBeVisible();
  await archive;
  await expect(button(page, "Retry archive")).toHaveCount(0);
}

// Simulate a connection that has accepted a request and returned headers,
// but is never going to finish delivering the response body. Use the
// browser's real abort signal, even when some complete rows have arrived.
async function interruptBody(page: Page, path: string, keep = 0) {
  await page.addInitScript(
    ({ path, keep }) => {
      const fetch = window.fetch;
      let interrupted = false;
      window.fetch = async (input, options) => {
        const response = await fetch(input, options);
        if (interrupted || input !== path || !response.ok) return response;
        interrupted = true;
        const signal = options!.signal!;
        const body = await response.text();
        return new Response(
          new ReadableStream({
            start(controller) {
              if (keep) {
                const lines = body.trim().split("\n\n").slice(0, keep);
                const bytes = new TextEncoder().encode(
                  lines.join("\n\n") + "\n\n",
                );
                // Split a multibyte character, if present, between network reads.
                const split = bytes.findIndex((v) => v > 127) + 1 || 30;
                controller.enqueue(bytes.slice(0, split));
                controller.enqueue(bytes.slice(split));
              }
              document.documentElement.dataset.interrupted = "true";
              signal.addEventListener(
                "abort",
                () => {
                  document.documentElement.dataset.aborted = "true";
                  controller.error(signal.reason);
                },
                { once: true },
              );
            },
          }),
          { headers: response.headers },
        );
      };
    },
    { path, keep },
  );
}
async function stalled(page: Page) {
  await expect(page.locator("html")).toHaveAttribute(
    "data-interrupted",
    "true",
  );
  await page.clock.fastForward(3100);
}
async function aborted(page: Page) {
  await expect(page.locator("html")).toHaveAttribute("data-aborted", "true");
}

test("a slow guided search can go directly to the evidence", async ({
  page,
}) => {
  await interruptBody(page, "/api/ask");
  await page.setViewportSize({ width: 375, height: 667 });
  await start(page, true);
  await button(page, "Ask the graph").click();
  await stalled(page);
  await expect(page.getByRole("status")).toContainText("Still searching");
  await expect(button(page, "Continue")).toBeInViewport({ ratio: 1 });
  await button(page, "Continue").click();
  await aborted(page);
  await button(page, "See the report").click();
  await expect(page.locator(".reader")).toContainText("7.5mm");
  await page.keyboard.press("Escape");
  await button(page, "Exit tour").click();
  await expect(page.locator(".pending")).toHaveCount(0);
});

test("a stuck tour request times out, retries and keeps its answer in Explorer", async ({
  page,
}) => {
  await interruptBody(page, "/api/ask");
  await start(page, true);
  await button(page, "Ask the graph").click();
  await stalled(page);
  await page.clock.fastForward(20000);
  await aborted(page);
  await expect(page.getByRole("alert")).toContainText(
    "original mission records",
  );
  await button(page, "Retry").click();
  await expect(button(page, "Inspect a link")).toBeVisible();
  await button(page, "Exit tour").click();
  await expect(page.locator(".answers")).toContainText("7.5");
});

test("a search timeout and a missing archive can be retried independently", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await interruptBody(page, "/api/ask");
  await page.route(
    "**/archive.json",
    (route) => route.abort("connectionreset"),
    { times: 1 },
  );
  await page.clock.install();
  await page.goto("/#intro/3");
  await button(page, "Open Explorer").click();
  await expect(button(page, "Retry archive")).toBeVisible();
  await button(page, "Ask the graph").click();
  await stalled(page);
  await page.clock.fastForward(20000);
  await aborted(page);
  await expect(page.getByRole("alert")).toHaveCount(2);
  await button(page, "Retry").click();
  await expect(button(page, "Inspect a link")).toBeVisible();
  await expect(page.getByRole("alert")).toContainText(
    "Source archive unavailable",
  );
  await button(page, "Retry archive").click();
  await button(page, "Inspect a link").click();
  await button(page, "See the report").click();
  await expect(page.locator(".reader mark")).toContainText("7.5");
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("a slow mode can be replaced without corrupting the visible result", async ({
  page,
}) => {
  await interruptBody(page, "/api/ask");
  await start(page);
  await button(page, tourQuestion).click();
  await stalled(page);
  await expect(page.getByRole("status")).toContainText("switch methods");
  await button(page, "Basic").click();
  await aborted(page);
  await expect(page.locator(".quote-label").first()).toBeVisible();
  await page.clock.fastForward(25000);
  await expect(button(page, "Basic")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".pending,[role=alert]")).toHaveCount(0);
});

test("a partial comparison stays usable, times out and retries just the missing row", async ({
  page,
}) => {
  await interruptBody(page, "/api/compare", 2);
  const runs: string[][] = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/api/compare")) runs.push(r.postDataJSON().modes);
  });
  await start(page);
  await button(page, tourQuestion).click();
  await button(page, "Compare methods").click();
  await stalled(page);
  const dialog = page.locator("dialog.comparison");
  await expect(dialog.locator(".answers")).toHaveCount(3);
  await expect(dialog.getByRole("status")).toContainText("Still searching");
  await button(page, "Local search result").click();
  await expect(dialog.locator(".comparison-full")).toContainText("7.5");
  await page.clock.fastForward(20000);
  await aborted(page);
  const retry = dialog.getByRole("button", { name: /^Retry / });
  const failed = (await retry.getAttribute("aria-label"))!
    .split(" ")[1]
    .toLowerCase();
  await retry.click();
  await expect(
    dialog.getByRole("button", { name: /search result$/ }),
  ).toHaveCount(4);
  await expect(dialog.getByText("Compare citations")).toBeVisible();
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  expect(runs).toEqual([["global", "drift", "basic"], [failed]]);
  await page.keyboard.press("Escape");
  await button(page, "Compare methods").click();
  await expect(dialog.locator(".answers")).toHaveCount(4);
  expect(runs).toHaveLength(2);
});

test("closing a stalled comparison cancels it and reopens only missing searches", async ({
  page,
}) => {
  await interruptBody(page, "/api/compare", 1);
  const runs: string[][] = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/api/compare")) runs.push(r.postDataJSON().modes);
  });
  await start(page);
  await button(page, tourQuestion).click();
  await button(page, "Compare methods").click();
  await stalled(page);
  await expect(page.locator(".compare-grid .answers")).toHaveCount(2);
  await page.keyboard.press("Escape");
  await aborted(page);
  await button(page, "Compare methods").click();
  await expect(page.locator(".compare-grid .answers")).toHaveCount(4);
  expect(runs.map((r) => r.length)).toEqual([3, 2]);
  expect(runs.flat()).not.toContain("local");
  await page.keyboard.press("Escape");
  await button(page, "New question").click();
  await button(page, "What caused the explosion?").click();
  await button(page, "Compare methods").click();
  await expect(page.locator(".compare-grid .answers")).toHaveCount(4);
  await expect(page.locator(".compare-grid")).toContainText("insulation");
  expect(runs.map((r) => r.length)).toEqual([3, 2, 3]);
});

test("open a streamed answer in the graph while other methods are stalled", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await interruptBody(page, "/api/compare", 1);
  const asks: string[] = [];
  const batches: string[][] = [];
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (path === "/api/ask") asks.push(request.postDataJSON().mode);
    if (path === "/api/compare") batches.push(request.postDataJSON().modes);
  });
  await start(page, true);
  await button(page, "Ask the graph").click();
  await expect(button(page, "Inspect a link")).toBeVisible();
  await button(page, "Exit tour").click();
  await button(page, "Compare methods").click();
  await stalled(page);
  // The backend can finish Basic, Global or DRIFT first. Open whichever
  // streamed answer arrived, not the Local answer cached by the tour.
  const dialog = page.locator("dialog.comparison");
  await expect(dialog.locator(".answers")).toHaveCount(2);
  const ready = dialog.locator(".result-method:enabled").last();
  const method = (await ready.innerText()).trim();
  expect(["Basic", "DRIFT", "Global"]).toContain(method);
  await ready.click();
  const text = await dialog.locator(".comparison-full .answers").innerText();
  await button(page, "Open in graph").click();
  await aborted(page);
  await expect(dialog).toHaveCount(0);
  await expect(button(page, method)).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".rail .answers")).toHaveText(text, {
    useInnerText: true,
  });
  await button(page, "Compare methods").click();
  await expect(dialog.locator(".answers")).toHaveCount(4);
  await expect(dialog.getByText("Compare citations")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.clock.fastForward(25000);
  await expect(page.locator(".pending,[role=alert]")).toHaveCount(0);
  await expect(page.locator(".rail .answers")).toHaveText(text, {
    useInnerText: true,
  });
  expect(asks).toEqual(["local"]);
  const initial = ["global", "drift", "basic"];
  expect(batches).toEqual([
    initial,
    initial.filter((mode) => mode !== method.toLowerCase()),
  ]);
});

test("an early end to a comparison only marks unfinished methods unavailable", async ({
  page,
}) => {
  await page.route(
    "**/api/compare",
    async (route) => {
      const response = await route.fetch();
      const [first] = (await response.text()).split("\n\n");
      await route.fulfill({ response, body: first + "\n\n" });
    },
    { times: 1 },
  );
  await start(page);
  await button(page, tourQuestion).click();
  await button(page, "Compare methods").click();
  await expect(page.locator(".compare-grid [role=alert]")).toHaveCount(2);
  await expect(page.locator(".compare-grid .answers")).toHaveCount(2);
  await expect(page.locator(".comparison .mission-loader")).toHaveCount(0);
  await button(page, "Local search result").click();
  await button(page, "Open in graph").click();
  await expect(page.locator(".rail .answers")).toContainText("7.5");
});

test("comparison progress keeps the method controls in place on phones", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  let release!: () => void;
  const waiting = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/compare", async (route) => {
    await waiting;
    await route.continue();
  });
  await start(page);
  await button(page, tourQuestion).click();
  await button(page, "Compare methods").click();
  const dialog = page.locator("dialog.comparison");
  const positions = () =>
    dialog
      .locator(".result-method")
      .evaluateAll((buttons) =>
        buttons.map((el) => Math.round(el.getBoundingClientRect().top)),
      );
  try {
    await expect(dialog.getByRole("status")).toHaveText("1 of 4 methods ready");
    await expect(dialog.locator(".result-method:disabled")).toHaveCount(3);
    const before = await positions();
    release();
    await expect(dialog.locator("details.overlap")).toBeVisible();
    await expect(dialog.locator(".result-method:enabled")).toHaveCount(4);
    expect(await positions()).toEqual(before);
  } finally {
    release();
  }
});
