import { defineConfig, devices } from "@playwright/test";
import { appPort, appUrl, mockBackendPort, mockBackendUrl } from "./e2e/ports";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: process.env.CI ? "github" : "list",
  outputDir: "test-results",
  use: {
    baseURL: appUrl,
    screenshot: "only-on-failure",
    trace: "on-first-retry",
  },
  webServer: [
    {
      command: "node e2e/mock-backend.mjs",
      url: `${mockBackendUrl}/__test__/health`,
      reuseExistingServer: false,
      timeout: 30_000,
      env: {
        MOCK_BACKEND_PORT: String(mockBackendPort),
      },
    },
    {
      command: `pnpm dev --host 127.0.0.1 --port ${appPort} --strictPort`,
      url: appUrl,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        PACKIT_BACKEND_URL: mockBackendUrl,
        VITE_CONNECTION_TIMEOUT_MS: "1000",
        VITE_MAX_RECONNECT_ATTEMPTS: "3",
        VITE_RECONNECT_BASE_DELAY_MS: "100",
        VITE_RECONNECT_MAX_DELAY_MS: "300",
      },
    },
  ],
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
