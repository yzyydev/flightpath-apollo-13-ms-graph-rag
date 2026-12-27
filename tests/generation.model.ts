// Real llama.cpp integration. Only npm run test:model starts this server.
import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import type { StudyResult } from "../src/Study";
import type { ModelTrace } from "../src/ModelReplay";
import { readFileSync } from "node:fs";

test("the opt-in CPU model rewrites retrieved evidence and answers from both Standard indexes", async ({
  page,
  request,
}, info) => {
  const health = await (await request.get("/api/health")).json();
  expect(health.languageModel).toContain("Qwen3");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const audit = async () => {
    const result = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
      .analyze();
    expect(
      result.violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
    ).toEqual([]);
  };
  await page.goto("/#intro");
  await button("Skip intro").click();
  await button("How did duct tape save lives?").click();
  const original = await page.locator(".answers").innerText();
  await page.route("**/api/draft", (route) => route.fulfill({ status: 429 }), {
    times: 1,
  });
  await button("Draft with Qwen3").click();
  await expect(page.getByRole("alert")).toContainText("still working");
  const response = page.waitForResponse((r) => r.url().endsWith("/api/draft"), {
    timeout: 210_000,
  });
  await button("Try again").click();
  await expect(page.locator(".model-progress")).toBeVisible();
  await expect(page.locator(".model-progress .spin")).toHaveCSS(
    "animation-iteration-count",
    "1",
  );
  const reply = await response;
  expect(reply.ok()).toBe(true);
  const data = await reply.json();
  expect(data.draft.trim()).not.toBe("");
  expect(data.tokens.output).toBeGreaterThan(0);
  await expect(page.locator(".draft-result")).toContainText(data.draft);
  await expect(page.locator(".draft-inputs li")).toHaveCount(
    data.blocks.length,
  );
  await expect(page.locator(".draft-result .citation")).toHaveCount(0);
  await audit();
  await page
    .locator(".draft-inputs")
    .getByRole("button", { name: "Open source B7367" })
    .click();
  await expect(page.locator(".reader")).toContainText("7.5mm");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(page.locator(".answers")).toHaveText(original, {
    useInnerText: true,
  });
  await page.getByRole("link", { name: "Index lab", exact: true }).click();
  await button("Model audit").click();
  await button("Ask your own").click();
  await button("Search both").click();
  await expect(page.locator(".study-caption")).toContainText("Qwen3 tokenizer");
  for (const run of [1, 2]) {
    const response = page.waitForResponse(
      (r) =>
        r.url().endsWith("/api/study") && r.request().postDataJSON().generate,
      { timeout: 210_000 },
    );
    await button("Generate with Qwen3 for run " + run).click();
    const reply = await response;
    expect(reply.ok()).toBe(true);
    const result = (await reply.json()) as StudyResult;
    expect(result.run).toBe(run);
    expect(result.sources).toContain("B7354");
    expect(result.answer?.trim()).toBeTruthy();
    expect(result.tokens?.output).toBeGreaterThan(0);
    await expect(page.locator(".live-answer").nth(run - 1)).toContainText(
      result.answer!,
    );
  }
  await page.getByLabel("Hide shared names and passages").check();
  await page.setViewportSize({ width: 1440, height: 1010 });
  await page.locator(".query-choice").evaluate((el) => {
    el.scrollIntoView({ block: "start" });
    el.closest("main")!.scrollBy(0, -20);
  });
  await page.mouse.move(2, 2);
  await page.screenshot({
    path: info.outputPath("live-answers.jpg"),
    type: "jpeg",
    quality: 94,
    animations: "disabled",
    caret: "hide",
  });
  await audit();
  await button("Inspect context for run 2").click();
  await expect(page.locator(".study-context pre")).toContainText(
    "-----Sources-----",
  );
  await expect(page.locator(".study-context")).toContainText("Qwen3 tokenizer");
  await audit();
});

test("Search replay runs all four native methods on the CPU and exports the new calls", async ({
  page,
}) => {
  await page.goto("/#lab");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Search replay").click();
  await page.getByText("Run a live search", { exact: true }).click();
  const field = page.getByLabel("Question for the model");
  const initial = await field.inputValue();
  const fresh = page.locator(".fresh-method");
  const submit = button("Run with Qwen3");
  await field.fill("   ");
  await expect(submit).toBeDisabled();
  for (const mode of ["basic", "local", "global", "drift"]) {
    const run = mode === "basic" ? 1 : 2;
    const question =
      mode === "basic" ? "What did the crew do at 93 hours?" : initial;
    await field.fill(question);
    await page
      .getByLabel("Standard index", { exact: true })
      .selectOption(String(run));
    await page.getByLabel("Method for this run").selectOption(mode);
    const pending = page.waitForResponse(
      (r) => r.url().endsWith("/api/model-method"),
      { timeout: 365_000 },
    );
    await submit.click();
    await expect(submit).toBeDisabled();
    await expect(page.locator(".model-progress")).toBeVisible();
    await expect(fresh).toHaveCount(0);
    const response = await pending;
    expect(response.ok(), await response.text()).toBe(true);
    const result = (await response.json()) as ModelTrace;
    expect(result.run).toBe(run);
    expect(result.question).toBe(question);
    expect(result.mode).toBe(mode);
    expect(result.answer.trim()).toBeTruthy();
    expect(result.calls.length).toBeGreaterThan(0);
    expect(result.calls.every((c) => c.prompt > 0 && c.output > 0)).toBe(true);
    await expect(fresh.locator(".method-answer > p")).toHaveText(result.answer);
    await expect(fresh.locator("h3").first()).toContainText(question);
    const steps = fresh.locator(".call-path button");
    if (result.calls.length > 1) {
      await expect(steps).toHaveCount(result.calls.length);
      await steps.last().click();
    }
    const selected = result.calls.at(-1)!;
    await fresh.getByRole("button", { name: "Inspect call" }).click();
    await expect(page.locator(".replay-messages")).toBeVisible();
    expect(
      await page.locator(".replay-messages pre").allTextContents(),
    ).toEqual([...selected.messages.map((m) => m.content), selected.reply]);
    await page.keyboard.press("Escape");
    const dd = page.waitForEvent("download");
    await button("Export calls").click();
    const download = await dd;
    expect(download.suggestedFilename()).toBe(
      "apollo13-" + mode + "-calls.json",
    );
    expect(JSON.parse(readFileSync(await download.path(), "utf8"))).toEqual(
      result,
    );
  }
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await fresh.scrollIntoViewIfNeeded();
    const scan = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"])
      .analyze();
    expect(
      scan.violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
    ).toEqual([]);
    expect(
      await page
        .locator("main")
        .evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBe(0);
  }
});
