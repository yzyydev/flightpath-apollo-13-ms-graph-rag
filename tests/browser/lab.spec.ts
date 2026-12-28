import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import type { ModelTrace } from "../../src/lab/ModelReplay";
import { tourQuestion as tape } from "../../src/explorer/questions";
import { audit, button, returningVisitor } from "./helpers";
import { byId } from "./records";

test.beforeEach(returningVisitor);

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
