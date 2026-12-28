import { defineConfig } from "@playwright/test";
import { existsSync } from "node:fs";

const baseURL = "http://127.0.0.1:4173";
const executablePath =
  process.env.CHROMIUM_PATH ??
  (existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined);

export default defineConfig({
  testDir: "./tests/browser",
  testMatch: "**/*.spec.ts",
  timeout: 45000,
  expect: { timeout: 7500 },
  workers: 2,
  reporter: "list",
  forbidOnly: !!process.env.CI,
  use: {
    baseURL,
    browserName: "chromium",
    viewport: { width: 1440, height: 900 },
    launchOptions: { executablePath },
    reducedMotion: "reduce",
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  webServer: {
    command: "uv run --locked python -m atlas.server --port 4173",
    url: baseURL + "/api/health",
    timeout: 180000,
    reuseExistingServer: false,
  },
});
