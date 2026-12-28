import { defineConfig, devices } from "@playwright/test";

const port = 8798;
// Set CHROMIUM_PATH to use an installed Chromium and not the one of Playwright.
const executablePath = process.env["CHROMIUM_PATH"];

export default defineConfig({
  testDir: "test/browser",
  // All tests use one server and one sample job.
  workers: 1,
  forbidOnly: true,
  reporter: "list",
  use: {
    ...devices["Pixel 7"],
    baseURL: `http://localhost:${port.toString()}`,
    launchOptions: executablePath === undefined ? {} : { executablePath },
  },
  webServer: {
    command: `rm -rf .wrangler/browser-test && scripts/serve.sh ${port.toString()} .wrangler/browser-test`,
    port,
    timeout: 60_000,
  },
});
