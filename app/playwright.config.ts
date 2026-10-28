import { defineConfig, devices } from "@playwright/test";
export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.e2e.ts",
  fullyParallel: false,
  use: {
    ...devices["Desktop Chrome"],
    viewport: { width: 1440, height: 1100 },
    baseURL: "http://127.0.0.1:5190",
    launchOptions: process.env.CHROME_PATH
      ? { executablePath: process.env.CHROME_PATH }
      : {},
  },
  webServer: [
    {
      command: "npm run dev -- --host 127.0.0.1 --port 5190 --strictPort",
      url: "http://127.0.0.1:5190",
      reuseExistingServer: !process.env.CI,
    },
    {
      command:
        "npm run dev --prefix ../backoffice -- --host 127.0.0.1 --port 5191 --strictPort",
      url: "http://127.0.0.1:5191",
      reuseExistingServer: !process.env.CI,
    },
  ],
});
