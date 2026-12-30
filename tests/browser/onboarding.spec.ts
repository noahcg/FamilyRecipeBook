import { randomUUID } from "node:crypto";
import { expect, test, type BrowserContext, type Page } from "@playwright/test";

test.use({ serviceWorkers: "block" });

test.beforeEach(async ({ page }) => {
  const reject = page.getByRole("button", { name: "Reject analytics" });
  await page.addLocatorHandler(reject, () => reject.click());
});

async function setup(context: BrowserContext, scenario: string) {
  const id = randomUUID();
  const session = {
    access_token: `setup-${scenario}-${id}`,
    refresh_token: "fixture-refresh",
    expires_at: Math.floor(Date.now() / 1000) + 3600,
  };
  await context.addCookies([{
    name: "sb-127-auth-token",
    value: `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`,
    url: "http://127.0.0.1:3100",
  }]);
  return { id, token: id.replaceAll("-", "").repeat(2) };
}

const nameField = (page: Page) => page.getByRole("textbox", { name: "Your name" });
const join = (page: Page) => page.getByRole("button", { name: "Join cookbook" });

async function capture(page: Page, name: string) {
  if (process.env.CAPTURE_ONBOARDING && test.info().project.name === "mobile-webkit") {
    await page.screenshot({ path: `${process.env.CAPTURE_ONBOARDING}/${name}.png`, fullPage: true, animations: "disabled", scale: "css" });
  }
}

test("the first cookbook needs a usable name, defaults to private and opens immediately", async ({ context, page }) => {
  const { id } = await setup(context, "fresh");
  await page.goto("/app");
  await expect(page).toHaveURL(/\/onboarding$/);
  await expect(page.getByRole("textbox", { name: "Book title" })).toHaveValue("My cookbook");
  await expect(page.getByText("Private. Only you can see this cookbook.")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Description" })).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await capture(page, "fresh");
  const create = page.getByRole("button", { name: "Create my cookbook" });
  for (const invalid of ["", "  ", "\u200b", "Unnamed profile"]) {
    await nameField(page).fill(invalid);
    await create.click();
    await expect(page.getByText("Enter a name or nickname", { exact: false })).toBeVisible();
  }
  await nameField(page).fill("美");
  await create.click();
  await expect(page).toHaveURL(`/app/books/${id}/recipes`);
});

test("provider name is editable and previewing setup leaves it unfinished", async ({ context, page }) => {
  await setup(context, "google");
  await page.goto("/app");
  await expect(nameField(page)).toHaveValue("Alex Rivera");
  await nameField(page).fill("Alex");
  await page.goto("/app");
  await expect(page).toHaveURL(/\/onboarding$/);
  await expect(nameField(page)).toHaveValue("Alex Rivera");
});

for (const scenario of ["invited", "link"]) {
  test(`${scenario} requires explicit acceptance and opens the intended book`, async ({ context, page }) => {
    const { id, token } = await setup(context, scenario);
    const path = scenario === "link" ? `/invite/link/${token}` : `/invite/${token}`;
    await page.goto(path);
    await expect(join(page)).toBeVisible();
    await page.reload();
    await expect(join(page)).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Book title" })).toHaveCount(0);
    await nameField(page).fill("Éloïse");
    await join(page).click();
    await expect(page).toHaveURL(`/app/books/${id}`);
  });
}

test("failed pending invitation can resume with its saved name", async ({ context, page }) => {
  const { id } = await setup(context, "failure");
  await page.goto("/app");
  await expect(join(page)).toBeVisible();
  await capture(page, "invited");
  await nameField(page).fill("Alex");
  await join(page).click();
  await expect(page.getByRole("alert").filter({ hasText: "Please try again" })).toBeVisible();
  await page.reload();
  await expect(nameField(page)).toHaveValue("Alex");
  await join(page).click();
  await expect(page).toHaveURL(`/app/books/${id}`);
});

test("the collection path requires no personal book and removing it cannot restart onboarding", async ({ context, page }) => {
  await setup(context, "collection");
  await page.goto("/collections/weeknight-suppers");
  await expect(nameField(page)).toBeVisible();
  await capture(page, "collection");
  await nameField(page).fill("Amina");
  await page.getByRole("button", { name: "Add to my bookshelf" }).click();
  await expect(page).toHaveURL(/\/app\/collections\/[^?]+\?added=1$/);
  await page.getByRole("button", { name: "Remove from bookshelf" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove", exact: true }).click();
  await expect(page).toHaveURL(/\/onboarding\?collectionRemoved=1$/);
  await expect(page.getByText(/Collection removed from your bookshelf/)).toBeVisible();
  await expect(nameField(page)).toHaveCount(0);
});

test("a legacy blank requires repair once, preserves query parameters and allows editing on Free", async ({ context, page }) => {
  await setup(context, "legacy");
  await page.goto("/app/settings?from=fixture");
  await expect(page).toHaveURL(/\/complete-profile\?next=/);
  await nameField(page).fill("Alex");
  await page.getByRole("button", { name: "Save and continue" }).click();
  await expect(page).toHaveURL("/app/settings?from=fixture");
  await page.getByText("Edit name", { exact: true }).click();
  await expect(nameField(page)).toHaveValue("Alex");
  await nameField(page).fill("  ");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByText(/Enter a name or nickname/)).toBeVisible();
  await nameField(page).fill("Alexandra");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByText("Name saved.")).toBeVisible();
  await page.reload();
  await expect(page.getByText("Alexandra", { exact: true }).first()).toBeVisible();
});

test("an expired session returns to sign-in with the original invitation", async ({ context, page }) => {
  const { token } = await setup(context, "invited");
  const path = `/invite/${token}`;
  await page.goto(path);
  await nameField(page).fill("Robin");
  await context.clearCookies();
  await join(page).click();
  await expect(page).toHaveURL(`/sign-in?next=${encodeURIComponent(path)}`);
});

test("switching accounts keeps the collection destination", async ({ context, page }) => {
  await setup(context, "collection");
  await page.goto("/collections/weeknight-suppers");
  await page.getByRole("button", { name: "Use a different account" }).click();
  await expect(page).toHaveURL("/sign-in?next=%2Fcollections%2Fweeknight-suppers");
});


test("a stale form cannot overwrite another account after a tab switches users", async ({ context, page }) => {
  await setup(context, "fresh");
  await page.goto("/onboarding");
  await nameField(page).fill("First person");
  await setup(context, "google");
  await page.getByRole("button", { name: "Create my cookbook" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "account changed" })).toBeVisible();
  await page.reload();
  await expect(nameField(page)).toHaveValue("Alex Rivera");
});
