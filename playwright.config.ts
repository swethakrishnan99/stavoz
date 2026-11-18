// Browser tests: the real built app (with its service worker) in Chromium, against pretend
// Supabase and Stavoz servers (e2e/fakeCloud.ts). Run with: npm run e2e
import { defineConfig } from "@playwright/test";

const PORT = 4174;

export default defineConfig({
  testDir: "e2e",
  testMatch: "**/*.e2e.ts",
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    // Locally, an installed Chrome can be used instead of downloading one: PW_CHROME=/usr/bin/google-chrome
    launchOptions: process.env.PW_CHROME ? { executablePath: process.env.PW_CHROME } : {},
  },
  webServer: {
    // Built to talk to the pretend Supabase, never the real one
    command: `npx vite build && npx vite preview --port ${PORT} --strictPort`,
    env: { VITE_SUPABASE_URL: "https://fake-project.supabase.test", VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test" },
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
