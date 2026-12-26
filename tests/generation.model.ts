// Real llama.cpp integration. Only npm run test:model starts this server.
import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import type { StudyResult } from "../src/Study";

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
  await page.goto("/");
  await button("How did duct tape save lives?").click();
  const original = await page.locator(".answers").innerText();
  const response = page.waitForResponse((r) => r.url().endsWith("/api/draft"), {
    timeout: 210_000,
  });
  await button("Draft with Qwen3").click();
  await expect(page.locator(".model-progress")).toBeVisible();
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
  await button("Index lab").click();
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
