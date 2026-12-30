import { defineConfig, devices } from "@playwright/test";

// Browser tests use a local Supabase fixture and never touch real accounts.
export default defineConfig({
  testDir: "./tests/browser",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: [["list"], ["html", { open: "never" }]],
  use: { baseURL: "http://127.0.0.1:3100", trace: "retain-on-failure" },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile-webkit", use: { ...devices["iPhone 13"] } },
  ],
  webServer: [{
    command: "node tests/browser/fixtures/cookbook-supabase.mjs",
    url: "http://127.0.0.1:3102/health",
    reuseExistingServer: false,
  }, {
    command: "npm run start -- --hostname 127.0.0.1 --port 3100",
    url: "http://127.0.0.1:3100/sign-in",
    reuseExistingServer: false,
    timeout: 60_000,
    env: {
      NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:3102",
      NEXT_PUBLIC_SUPABASE_ANON_KEY: "smoke-anon-key",
      SUPABASE_SERVICE_ROLE_KEY: "smoke-server-key",
      STRIPE_SECRET_KEY: "",
      STRIPE_PLUS_ANNUAL_PRICE_ID: "",
      RESEND_API_KEY: "",
      ADMIN_EMAILS: "admin@example.invalid",
      VAPID_PUBLIC_KEY: "",
      VAPID_PRIVATE_KEY: "",
      ONBOARDING_PUSH_ENABLED: "false",
      ONBOARDING_WORKER_SECRET: "",
    },
  }],
});
