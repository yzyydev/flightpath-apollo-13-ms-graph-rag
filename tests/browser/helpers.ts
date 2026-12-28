import { expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

export async function returningVisitor({ page }: { page: Page }) {
  await page.addInitScript(() =>
    localStorage.setItem("flightpath-introduction-v1", "seen"),
  );
}

export const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

export const ask = async (page: Page, question: string) => {
  const field = page.getByRole("textbox", { name: "Ask about Apollo 13" });
  await field.fill(question);
  await field.press("Enter");
  await expect(page.locator(".answers")).toBeVisible();
};

export const audit = async (page: Page) => {
  const result = await new AxeBuilder({ page })
    .withTags([
      "wcag2a",
      "wcag2aa",
      "wcag21a",
      "wcag21aa",
      "wcag22aa",
      "best-practice",
    ])
    .analyze();
  expect(
    result.violations.map((v) => [
      v.id,
      v.nodes.map((n) => [n.target, n.failureSummary]),
    ]),
  ).toEqual([]);
};
