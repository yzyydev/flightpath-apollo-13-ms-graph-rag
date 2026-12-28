import { expect, test } from "@playwright/test";
import { returningVisitor } from "./helpers";

test.beforeEach(returningVisitor);

test("the header shows stars only above 50 and keeps the link on failure", async ({
  page,
}) => {
  const link = page.getByRole("link", { name: "Flightpath on GitHub" });
  for (const stars of [51, 50, 0, null, "error"]) {
    await page.route(
      "**/api/stars",
      (route) =>
        route.fulfill(
          stars === "error" ? { status: 503 } : { json: { stars } },
        ),
      { times: 1 },
    );
    const response = page.waitForResponse("**/api/stars");
    await page.goto("/");
    const reply = await response;
    if (reply.ok()) await reply.finished();
    else expect(reply.status()).toBe(503);
    await expect(link).toBeVisible();
    if (stars === 51) {
      await expect(link.locator(".repo-stars")).toHaveText("51");
      await expect(link).toHaveAccessibleDescription("51 stars");
    } else {
      await expect(link).toHaveAccessibleDescription("");
      await expect(link.locator(".repo-stars")).toHaveCount(0);
    }
  }
});

test("large counts fit beside the menu and Explorer navigation", async ({
  page,
}) => {
  let requests = 0;
  await page.route("**/api/stars", (route) => {
    requests++;
    return route.fulfill({ json: { stars: 123456 } });
  });
  await page.goto("/");
  const link = page.locator(".repo-link");
  await expect(link).toHaveAccessibleDescription("123,456 stars");
  await page.evaluate(() => document.fonts.ready);
  for (const width of [320, 375, 1440, 981, 1181, 1281]) {
    await page.setViewportSize({ width, height: 850 });
    if (width === 1440) {
      await page.getByRole("navigation").getByText("Explorer").click();
      await expect(page.locator(".tour-button")).toBeVisible();
    }
    await expect(link.locator(".repo-stars")).toHaveText("123.5K");
    const left = page.locator(width < 981 ? ".brand" : ".topbar nav");
    const right = page.locator(width < 981 ? ".menu-toggle" : ".tour-button");
    const box = (await link.boundingBox())!;
    const before = (await left.boundingBox())!;
    const after = (await right.boundingBox())!;
    expect(before.x + before.width).toBeLessThan(box.x);
    expect(box.x + box.width).toBeLessThan(after.x);
    expect(after.x + after.width).toBeLessThanOrEqual(width);
  }
  expect(requests).toBe(1);
});
