import { test, expect } from "@playwright/test";

test("Admin separates setup from billing, membership and first sign-in", async ({ page, context }) => {
  await context.addCookies([{
    name: "sb-127-auth-token", url: "http://127.0.0.1:3100",
    value: "base64-" + Buffer.from(JSON.stringify({
      access_token: "fixture-admin", refresh_token: "fixture-refresh", expires_at: Math.floor(Date.now() / 1000) + 3600,
    })).toString("base64url"),
  }]);
  await page.goto("/app/admin");
  await page.getByRole("button", { name: "Reject analytics" }).click();
  const accounts = page.getByRole("region", { name: "Account tiers" });
  const profiles = page.getByRole("region", { name: "Profiles", exact: true });
  await expect(accounts.getByText("Sam Cook", { exact: true })).toBeVisible();
  for (const region of [accounts, profiles]) {
    await expect(region.getByText("returning@example.invalid")).toHaveCount(0);
  }
  await page.getByLabel("Account setup").selectOption("pending");
  await page.getByLabel("Profile setup").selectOption("pending");
  for (const region of [accounts, profiles]) {
    await expect(region.getByText("Sam Cook")).toHaveCount(0);
    await expect(region.getByText("returning@example.invalid")).toBeVisible();
    await expect(region.getByText("Awaiting verification").first()).toBeVisible();
    await expect(region.getByText("Setup in progress").first()).toBeVisible();
    await expect(region.getByText("Unnamed profile")).toHaveCount(0);
  }
  await expect(accounts.getByText("Lifetime Plus", { exact: true })).toBeVisible();
  await profiles.getByText("returning@example.invalid").click();
  await expect(page.getByRole("heading", { name: "Needs a name" })).toBeVisible();
});

test("a simulated email code opens a fresh setup without requiring a real address", async ({ page }) => {
  await page.goto(`/sign-in?email=cook-${crypto.randomUUID()}@example.invalid`);
  await page.getByRole("button", { name: "Reject analytics" }).click();
  await page.getByRole("button", { name: "Email me a code" }).click();
  await page.getByLabel("Sign-in code").fill("123456");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/onboarding$/);
  await expect(page.getByRole("textbox", { name: "Your name" })).toHaveValue("");
});
