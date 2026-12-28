// Real browser timings from a user action to its visible result. Keep the
// password off the command line and never save cookies, traces or screenshots.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { chromium } from "@playwright/test";

const paced = process.argv.includes("--paced");
// Use fixed dwell times for a second, repeatable visit pattern. These pauses
// and keystrokes are outside each action's measured interval.
async function measure(browser, origin, password) {
  let entered;
  const page = await browser.newPage({
    baseURL: origin,
    viewport: { width: 1440, height: 900 },
  });
  page.setDefaultTimeout(32000);
  const errors = [];
  const calls = [];
  const button = (name) => page.getByRole("button", { name, exact: true });
  const click = (name) => button(name).click();
  const wait = (name) => button(name).waitFor();
  page.on("pageerror", (error) => errors.push(error.name));
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith("/api/")) calls.push({ request, path: pathname });
  });
  page.on("response", (response) => {
    const { pathname } = new URL(response.url());
    if (response.status() >= 400) errors.push([pathname, response.status()]);
    const call = calls.find((entry) => entry.request === response.request());
    if (call) call.server = response.headers()["server-timing"];
  });
  page.on("requestfinished", (request) => {
    const call = calls.find((entry) => entry.request === request);
    const elapsed = request.timing().responseEnd;
    if (call && elapsed >= 0) call.networkMs = Math.round(elapsed);
  });
  async function timed(step, expected, action) {
    const offset = calls.length;
    const start = performance.now();
    await action();
    const elapsed = Math.round(performance.now() - start);
    // Measure both stages of the same interaction. The guided scene always
    // shows the reviewed fact. Its summary is available on exit to Explorer.
    let synthesis;
    if (expected.length) {
      const selector =
        expected[0] === "/api/compare"
          ? ".compare-grid article[data-synthesis]"
          : ".tour-stage[data-synthesis], .rail .synthesis[data-synthesis]";
      const count = await page.locator(selector).count();
      if (count) {
        await page
          .locator(`:is(${selector})[data-synthesis="pending"]`)
          .first()
          .waitFor({ state: "detached" });
        const finalMs = Math.round(performance.now() - start);
        const statuses = await page
          .locator(selector)
          .evaluateAll((elements) =>
            elements.map((el) => el.getAttribute("data-synthesis")),
          );
        assert.equal(statuses.length, expected[0] === "/api/compare" ? 4 : 1);
        assert(
          statuses.every((status) =>
            ["ready", "abstained", "no-evidence"].includes(status),
          ),
          "Failed synthesis",
        );
        synthesis = { finalMs, statuses };
      }
    }
    const trace = calls.slice(offset);
    console.log(
      JSON.stringify({
        step,
        ...(paced ? { visitMs: Math.round(performance.now() - entered) } : {}),
        ms: elapsed,
        ...synthesis,
        requests: trace.length,
        ...(trace.length === 1
          ? { networkMs: trace[0].networkMs, server: trace[0].server }
          : {}),
      }),
    );
    assert.deepEqual(
      trace.map((t) => t.path),
      expected,
    );
  }
  const loaded = () =>
    page.waitForFunction(
      () => document.querySelectorAll(".compare-grid .answers").length === 4,
    );
  async function compare(name) {
    await timed(name + " · compare", ["/api/compare"], async () => {
      await click("Compare methods");
      await loaded();
    });
    await click("DRIFT search result");
    await timed(name + " · open DRIFT", [], async () => {
      await click("Open in graph");
      await page.locator("dialog.comparison").waitFor({ state: "detached" });
      await wait("Compare methods");
    });
    await timed(name + " · reopen", [], async () => {
      await click("Compare methods");
      await loaded();
    });
    await page.keyboard.press("Escape");
  }
  await page.goto("/");
  entered = performance.now();
  assert.equal(new URL(page.url()).origin, origin);
  if (password) {
    await page.getByLabel("Password").fill(password);
    await click("Enter demo");
  }
  await wait("Start exploring");
  for (const name of ["Start exploring", "Next", "Next", "Open Explorer"]) {
    if (paced)
      await page.waitForTimeout(name === "Start exploring" ? 3400 : 3900);
    await click(name);
  }
  await wait("Ask the graph");
  if (paced) await page.waitForTimeout(3100);
  await timed("guided · Local", ["/api/ask"], async () => {
    await click("Ask the graph");
    await wait("Inspect the reduced link");
  });
  if (paced) await page.waitForTimeout(2100);
  await click("Exit tour");
  await wait("Compare methods");
  await compare("guided");
  for (const [name, q] of [
    ["built-in", "What caused the explosion?"],
    ["custom", "How did the astronauts deal with broken oxygen equipment?"],
  ]) {
    await click("New question");
    const field = page.getByRole("textbox", { name: "Ask about Apollo 13" });
    if (paced) await field.pressSequentially(q, { delay: 89 });
    else await field.fill(q);
    await timed(name + " · DRIFT", ["/api/ask"], async () => {
      await field.press("Enter");
      await wait("Compare methods");
    });
    await compare(name);
  }
  if (password) {
    await click("Sign out");
    await wait("Enter demo");
    assert(
      !(await page.context().cookies()).some(
        (c) => c.name === "__Host-flightpath",
      ),
    );
  }
  assert.deepEqual(errors, []);
}

const origin =
  process.argv.slice(2).find((arg) => arg !== "--paced") ||
  "http://127.0.0.1:3000";
const site = new URL(origin);
const local =
  site.protocol === "http:" &&
  ["127.0.0.1", "localhost", "[::1]"].includes(site.hostname);
if (
  site.origin !== origin ||
  (!local && (site.protocol !== "https:" || process.stdin.isTTY))
) {
  throw Error(
    "Use a local origin or an HTTPS origin with the password on stdin.",
  );
}
const password = local ? "" : readFileSync(0, "utf8").trim();
assert(local || password.length >= 20, "Missing demo password");
const browser = await chromium.launch({
  executablePath:
    process.env.CHROMIUM_PATH ??
    (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined),
});
try {
  await measure(browser, origin, password);
} catch (error) {
  console.error(
    error.name,
    String(error.message)
      .replaceAll(password || "__NO_PASSWORD__", "[hidden]")
      .slice(0, 350),
  );
  process.exitCode = 1;
} finally {
  await browser.close();
}
