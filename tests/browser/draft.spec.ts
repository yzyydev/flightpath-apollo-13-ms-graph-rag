import { expect, test } from "@playwright/test";
import { audit } from "./helpers";

test("the optional Liquid draft leaves Explorer and the Qwen lab independent", async ({
  page,
  request,
}) => {
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const question = "How did duct tape save lives?";
  const model = "LFM2.5-230M-Q4_K_M";
  const answer = await (
    await request.post("/api/ask", { data: { question, mode: "local" } })
  ).json();
  const draft = answer.blocks[0].text;
  let calls = 0;
  await page.route("**/api/health", (route) =>
    route.fulfill({ json: { languageModel: null, draftModel: model } }),
  );
  await page.route("**/api/draft", async (route) => {
    calls++;
    expect(route.request().postDataJSON()).toEqual({ question, mode: "local" });
    if (calls === 1) return route.fulfill({ status: 503 });
    return route.fulfill({
      json: {
        ...answer,
        model,
        draft,
        tokens: { prompt: 170, output: 2 },
        newNumbers: [],
      },
    });
  });
  await page.goto("/#intro");
  await button("Skip intro").click();
  await button(question).click();
  await expect(button("Draft with LFM2.5-230M")).toBeVisible();
  expect(calls).toBe(0);
  const original = await page.locator(".answers").innerText();
  await button("Draft with LFM2.5-230M").click();
  await expect(page.getByRole("alert")).toBeVisible();
  await button("Try again").click();
  await expect(page.locator(".draft-result")).toContainText(draft);
  await expect(page.locator(".draft-inputs li")).toHaveCount(
    answer.blocks.length,
  );
  await expect(page.locator(".draft-result")).toContainText(model);
  await expect(page.locator(".draft-result")).toContainText("Unverified");
  await expect(page.locator(".model-draft")).toContainText("selects evidence");
  await audit(page);
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 390, height: 844 });
  await button("Read LFM2.5-230M draft").click();
  await expect(page.locator(".draft-result")).toContainText(draft);
  expect(calls).toBe(2);
  const panel = page.locator(".model-draft .scroll-dialog");
  expect(await panel.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(page.locator(".answers")).toHaveText(original, {
    useInnerText: true,
  });
  await page.getByRole("link", { name: "Index lab", exact: true }).click();
  await button("Search replay").click();
  await expect(
    page.getByText("Run a live search", { exact: true }),
  ).toHaveCount(0);
});
