import { expect, test, type BrowserContext } from "@playwright/test";

test.use({ serviceWorkers: "block" });

async function signIn(context: BrowserContext, fixture: number) {
  const session = {
    access_token: `fixture-${fixture}`,
    refresh_token: "fixture-refresh",
    expires_at: Math.floor(Date.now() / 1000) + 3600,
  };
  await context.addCookies([{
    name: "sb-127-auth-token",
    value: `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`,
    url: "http://127.0.0.1:3100",
  }]);
}

test("the limit dialog preserves the shelf and restores focus, with a retryable checkout", async ({ context, page }, testInfo) => {
  await signIn(context, 2);
  await page.goto("/app/bookshelf");
  await page.getByRole("button", { name: "Reject analytics" }).click();
  const search = page.getByRole("textbox", { name: "Search cookbooks" });
  const trigger = page.getByRole("button", { name: "New Cookbook" });
  const dialog = page.getByRole("dialog", { name: "Create another family cookbook" });
  const upgrade = dialog.getByRole("button", { name: "Upgrade to Plus" });
  let checkoutRequests = 0;
  await page.route("**/api/billing/checkout?source=cookbook-limit", async route => {
    expect(route.request().method()).toBe("POST");
    checkoutRequests++;
    await route.fulfill(checkoutRequests === 1
      ? { status: 503, json: { error: "Provider unavailable" } }
      : { json: { url: "/app/bookshelf?billing=canceled" } });
  });
  await search.fill("The Family");
  await trigger.click();
  await expect(dialog).toHaveAccessibleDescription(/Free plan includes one cookbook/);
  await expect(page).toHaveURL(/\/app\/bookshelf$/);
  await expect(dialog.getByRole("button", { name: "Close", exact: true })).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(upgrade).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (process.env.CAPTURE_COOKBOOK_DIALOG) {
    await page.screenshot({ path: `screenshots/HC-FB-005-${testInfo.project.name}-dialog.png`, animations: "disabled" });
  }
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(search).toHaveValue("The Family");

  await trigger.click();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(search).toHaveValue("The Family");
  expect(checkoutRequests).toBe(0);
  if (process.env.CAPTURE_COOKBOOK_DIALOG) {
    await page.screenshot({ path: `screenshots/HC-FB-005-${testInfo.project.name}-cancel.png`, animations: "disabled" });
  }

  await trigger.click();
  await expect(dialog).toBeVisible();
  await page.mouse.click(4, 4);
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();

  await trigger.click();
  await upgrade.click();
  await expect(dialog.getByRole("alert")).toContainText("Please try again");
  await upgrade.click();
  await expect(page.getByRole("status").filter({ hasText: "Checkout was canceled." })).toBeVisible();
  expect(checkoutRequests).toBe(2);
});

for (const [fixture, label] of [[1, "Free with only a shared book"], [3, "Plus with an owned book"]] as const) {
  test(`${label} can create a cookbook`, async ({ context, page }) => {
    await signIn(context, fixture);
    await page.goto("/app/bookshelf");
    await page.getByRole("button", { name: "New Cookbook" }).click();
    await expect(page).toHaveURL(/\/onboarding\/create-book$/);
    await page.getByRole("textbox", { name: "Book title" }).fill("Sunday dinners");
    await page.getByRole("button", { name: "Create book" }).click();
    await expect(page).toHaveURL(/\/app\/books\/00000000-0000-4000-8000-000000000012\/recipes$/);
  });
}

test("a limit returned by the insert keeps the entered draft through dismissal and checkout return", async ({ context, page }) => {
  await signIn(context, 4);
  await page.goto("/app/bookshelf");
  await page.getByRole("button", { name: "New Cookbook" }).click();
  const title = page.getByRole("textbox", { name: "Book title" });
  const submit = page.getByRole("button", { name: "Create book" });
  const dialog = page.getByRole("dialog", { name: "Create another family cookbook" });
  await title.fill("Recipe keepsakes");
  await submit.click();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(submit).toBeFocused();
  await expect(title).toHaveValue("Recipe keepsakes");
  await expect(page).toHaveURL(/\/onboarding\/create-book$/);

  await page.route("**/api/billing/checkout?source=cookbook-draft", route =>
    route.fulfill({ json: { url: "/app/bookshelf?billing=canceled&draft=1" } })
  );
  await submit.click();
  await dialog.getByRole("button", { name: "Upgrade to Plus" }).click();
  await page.getByRole("link", { name: "Return to the cookbook form" }).click();
  await expect(title).toHaveValue("Recipe keepsakes");
});

test("an unavailable count shows a retryable error with no upgrade dialog", async ({ context, page }) => {
  await signIn(context, 5);
  await page.goto("/app/bookshelf");
  await page.getByRole("button", { name: "New Cookbook" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Please try again" })).toBeVisible();
  await expect(page.getByRole("dialog")).toBeHidden();
  await expect(page).toHaveURL(/\/app\/bookshelf$/);
});

test("validation and a rejected insert use the form error flow", async ({ context, page }) => {
  await signIn(context, 7);
  await page.goto("/onboarding/create-book");
  const submit = page.getByRole("button", { name: "Create book" });
  await submit.click();
  await expect(page.getByText("Please fix the highlighted fields")).toBeVisible();
  await page.getByRole("textbox", { name: "Book title" }).fill("Sunday dinners");
  await submit.click();
  await expect(page.getByText("Cookbook creation was denied.")).toBeVisible();
  await expect(page.getByRole("dialog")).toBeHidden();
});

test("the checkout return waits for authoritative Plus confirmation", async ({ context, page }) => {
  await signIn(context, 2);
  await page.goto("/app/bookshelf?billing=processing");
  const trigger = page.getByRole("button", { name: "New Cookbook" });
  const dialog = page.getByRole("dialog", { name: "Create another family cookbook" });
  await trigger.click();
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();

  // The same fixture account now has a confirmed Plus billing record.
  await signIn(context, 6);
  await trigger.click();
  await expect(page).toHaveURL(/\/onboarding\/create-book$/);
  await expect(page.getByRole("textbox", { name: "Book title" })).toHaveValue("");
  await expect(dialog).toBeHidden();
});
