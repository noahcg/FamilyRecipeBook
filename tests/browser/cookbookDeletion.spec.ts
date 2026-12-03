import { randomUUID } from "node:crypto";
import { expect, test, type BrowserContext, type Page, type TestInfo } from "@playwright/test";

test.use({ serviceWorkers: "block" });

const weeknightPath = "/app/books/00000000-0000-4000-8000-000000000081/recipes";
const weekendPath = "/app/books/00000000-0000-4000-8000-000000000082/recipes";
const weeknightSoupPath = `${weeknightPath}/00000000-0000-4000-8000-000000000090`;
const weekendSoupPath = `${weekendPath}/00000000-0000-4000-8000-000000000091`;

async function signIn(context: BrowserContext, scenario = "normal") {
  const session = {
    access_token: `delete-${scenario}-${randomUUID()}`,
    refresh_token: "fixture-refresh",
    expires_at: Math.floor(Date.now() / 1000) + 3600,
  };
  await context.addCookies([{
    name: "sb-127-auth-token",
    value: `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`,
    url: "http://127.0.0.1:3100",
  }]);
}

async function openDeleteDialog(page: Page) {
  await page.getByRole("button", { name: "More options" }).click();
  await page.getByRole("button", { name: "Delete recipe", exact: true }).click();
  return page.getByRole("dialog", { name: "Delete recipe?" });
}

async function capture(page: Page, testInfo: TestInfo, state: string) {
  if (process.env.CAPTURE_COOKBOOK_DELETION) {
    await page.screenshot({ path: `screenshots/HC-FB-006-${testInfo.project.name}-${state}.png`, animations: "disabled" });
  }
}

test("returns to the originating cookbook with a fresh list and count, including when the last recipe is deleted", async ({ context, page }, testInfo) => {
  await signIn(context);
  await page.goto(weeknightPath);
  await page.getByRole("button", { name: "Reject analytics" }).click();
  await expect(page.getByText(/2 of 50 recipes/)).toBeVisible();

  await page.getByRole("link", { name: /Tomato Soup/ }).click();
  await expect(page.getByRole("heading", { name: "Tomato Soup" })).toBeVisible();
  const photo = page.getByRole("img", { name: "Tomato Soup", exact: true });
  const story = page.getByRole("region", { name: "The story behind the recipe" });
  await expect(photo).toBeVisible();
  await expect(story).toBeVisible();
  const photoBox = (await photo.boundingBox())!;
  expect((await story.boundingBox())!.y).toBeGreaterThanOrEqual(photoBox.y + photoBox.height);
  const dialog = await openDeleteDialog(page);
  await dialog.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page).toHaveURL(weeknightPath);
  await expect(page.getByRole("heading", { name: "Weeknight Cookbook" })).toBeVisible();
  await expect(page.getByRole("link", { name: /Sunday Stew/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Tomato Soup/ })).toHaveCount(0);
  await expect(page.getByText(/1 of 50 recipes/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await capture(page, testInfo, "returned");

  await page.getByRole("link", { name: /Sunday Stew/ }).click();
  await (await openDeleteDialog(page)).getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page).toHaveURL(weeknightPath);
  await expect(page.getByRole("heading", { name: "Weeknight Cookbook" })).toBeVisible();
  await expect(page.getByText("Your first recipe belongs here")).toBeVisible();
  await expect(page.getByText(/0 of 50 recipes/)).toBeVisible();
  await capture(page, testInfo, "empty");

  await page.goto(weekendPath);
  await expect(page.getByRole("link", { name: /Tomato Soup/ })).toBeVisible();
});

test("retains search and filter when opened in a separate tab and reloaded", async ({ context, page }) => {
  await signIn(context);
  await page.goto(`${weeknightPath}?filter=quick`);
  await page.getByRole("button", { name: "Reject analytics" }).click();
  await page.getByRole("textbox", { name: "Search cookbook contents" }).fill("Tomato");
  const href = await page.getByRole("link", { name: /Tomato Soup/ }).getAttribute("href");
  const recipeTab = await context.newPage();
  await recipeTab.goto(href!);
  await recipeTab.reload();

  await (await openDeleteDialog(recipeTab)).getByRole("button", { name: "Delete", exact: true }).click();
  await expect(recipeTab).toHaveURL(`${weeknightPath}?filter=quick&q=Tomato`);
  await expect(recipeTab.getByRole("textbox", { name: "Search cookbook contents" })).toHaveValue("Tomato");
  await expect(recipeTab.getByText("No matching recipes", { exact: true })).toBeVisible();
  await recipeTab.getByRole("link", { name: "View all recipes" }).click();
  await recipeTab.getByRole("textbox", { name: "Search cookbook contents" }).clear();
  await expect(recipeTab.getByRole("link", { name: /Sunday Stew/ })).toBeVisible();
});

test("cancel sends no mutation, and a failed confirmation stays on the recipe with an error", async ({ context, page }) => {
  await signIn(context, "failure");
  await page.goto(weeknightSoupPath);
  await page.getByRole("button", { name: "Reject analytics" }).click();
  let mutations = 0;
  await page.route(`**${weeknightSoupPath}`, async (route) => {
    if (route.request().method() === "POST") {
      mutations++;
      await new Promise((resolve) => setTimeout(resolve, 600));
    }
    await route.continue();
  });

  let dialog = await openDeleteDialog(page);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  dialog = await openDeleteDialog(page);
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(weeknightSoupPath);
  expect(mutations).toBe(0);

  dialog = await openDeleteDialog(page);
  const confirm = dialog.getByRole("button", { name: "Delete", exact: true });
  await confirm.evaluate((button: HTMLButtonElement) => { button.click(); button.click(); });
  await expect(confirm).toBeDisabled();
  await expect(dialog.getByRole("alert")).toHaveText("Fixture could not delete this recipe.");
  await expect(confirm).toBeEnabled();
  expect(mutations).toBe(1);
  await expect(page).toHaveURL(weeknightSoupPath);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Tomato Soup" })).toBeVisible();
});

test("uses the recipe route's cookbook for a direct link even if returnTo names another book", async ({ context, page }) => {
  await signIn(context);
  await page.goto(`${weekendSoupPath}?returnTo=${encodeURIComponent(weeknightPath)}`);
  await page.getByRole("button", { name: "Reject analytics" }).click();
  await (await openDeleteDialog(page)).getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page).toHaveURL(weekendPath);
  await expect(page.getByRole("heading", { name: "Weekend Cookbook" })).toBeVisible();
  await expect(page.getByText("Your first recipe belongs here")).toBeVisible();
  await page.goto(weeknightPath);
  await expect(page.getByRole("link", { name: /Tomato Soup/ })).toBeVisible();
});

test("falls back to the bookshelf if cookbook access disappears after deletion", async ({ context, page }) => {
  await signIn(context, "revoked");
  await page.goto(weeknightSoupPath);
  await page.getByRole("button", { name: "Reject analytics" }).click();
  await (await openDeleteDialog(page)).getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page).toHaveURL("/app/bookshelf");
  await expect(page.getByText("Weekend Cookbook", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Weeknight Cookbook", { exact: true })).toHaveCount(0);
});

test("a failed return-page refresh can be retried without deleting again", async ({ context, page }) => {
  await signIn(context);
  await page.goto(weeknightSoupPath);
  await page.getByRole("button", { name: "Reject analytics" }).click();
  const listRequest = "http://127.0.0.1:3102/rest/v1/recipes?**";
  await page.route(listRequest, (route) => route.fulfill({
    status: 400,
    headers: { "Access-Control-Allow-Origin": "*" },
    json: { message: "Fixture cookbook list unavailable" },
  }));

  await (await openDeleteDialog(page)).getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page).toHaveURL(weeknightPath);
  await expect(page.getByRole("heading", { name: /couldn.t load this page/i })).toBeVisible();
  await expect(page.getByRole("dialog", { name: "Delete recipe?" })).toHaveCount(0);

  await page.unroute(listRequest);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("link", { name: /Sunday Stew/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /Tomato Soup/ })).toHaveCount(0);
  await expect(page.getByText(/1 of 50 recipes/)).toBeVisible();
});
