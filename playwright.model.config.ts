import { defineConfig } from "@playwright/test";
import base from "./playwright.config";

const baseURL = "http://127.0.0.1:4174";

export default defineConfig({
  ...base,
  workers: 1,
  // The main suite clears test-results/ before starting, including nested traces.
  outputDir: "./artifacts/model-browser-tests",
  timeout: 600_000,
  testMatch: "**/*.model.ts",
  use: { ...base.use, baseURL },
  webServer: {
    command: "uv run --locked python -m atlas.server --model --port 4174",
    url: baseURL + "/api/health",
    timeout: 720_000,
    gracefulShutdown: { signal: "SIGTERM", timeout: 20_000 },
    reuseExistingServer: false,
  },
});
