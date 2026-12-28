import { test, expect } from "@playwright/test";
import { events } from "../../src/timeline/events";
import { ask, audit, button, returningVisitor } from "./helpers";

test.beforeEach(returningVisitor);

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
