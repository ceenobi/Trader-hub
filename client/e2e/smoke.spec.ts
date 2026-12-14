import { expect, test, type Page } from "@playwright/test";

const CONSENT_KEY = "ownashop:consent";

const storedConsent = (page: Page) =>
  page.evaluate((key) => {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as { analytics?: boolean }) : null;
  }, CONSENT_KEY);

/** Tabs forward until the locator owns focus, like a keyboard-only user. */
const tabUntilFocused = async (
  page: Page,
  locator: ReturnType<Page["locator"]>,
  maxTabs = 15,
): Promise<boolean> => {
  for (let index = 0; index < maxTabs; index += 1) {
    await page.keyboard.press("Tab");
    const focused = await locator
      .evaluate((element) => element === document.activeElement)
      .catch(() => false);
    if (focused) return true;
  }
  return false;
};

test.describe("privacy choices", () => {
  test("the banner appears on a first visit and stores a rejection", async ({
    page,
  }) => {
    await page.goto("/cookies");
    const banner = page.getByRole("region", { name: "Cookie preferences" });
    await expect(banner).toBeVisible();

    await banner.getByRole("button", { name: "Reject non-essential" }).click();

    await expect(banner).toBeHidden();
    expect((await storedConsent(page))?.analytics).toBe(false);
  });

  test("a saved choice can be reopened and withdrawn", async ({ page }) => {
    await page.goto("/cookies");
    const banner = page.getByRole("region", { name: "Cookie preferences" });
    await banner.getByRole("button", { name: "Accept all" }).click();
    expect((await storedConsent(page))?.analytics).toBe(true);

    await page.getByRole("button", { name: "Cookie preferences" }).click();
    await expect(banner).toBeVisible();
    await expect(
      banner.getByRole("checkbox", { name: /Analytics/ }),
    ).toBeChecked();

    await banner.getByRole("button", { name: "Reject non-essential" }).click();
    expect((await storedConsent(page))?.analytics).toBe(false);
  });
});

test.describe("sign in", () => {
  const email = process.env.E2E_EMAIL;
  const password = process.env.E2E_PASSWORD;

  test("the login form is reachable by keyboard with visible focus", async ({
    page,
  }) => {
    await page.goto("/auth/login");
    const emailInput = page.getByRole("textbox", {
      name: "Email or phone number",
    });
    expect(await tabUntilFocused(page, emailInput)).toBe(true);
    const shadow = await emailInput.evaluate(
      (element) => getComputedStyle(element).boxShadow,
    );
    expect(shadow).not.toBe("none");

    await page.keyboard.type("keyboard@example.com");
    await page.keyboard.press("Tab");
    await expect(page.getByRole("textbox", { name: "Password" })).toBeFocused();
  });

  test("logs in and opens the app", async ({ page }) => {
    test.skip(
      !email || !password,
      "Set E2E_EMAIL and E2E_PASSWORD to run the signed-in check.",
    );
    await page.goto("/auth/login");
    await page
      .getByRole("textbox", { name: "Email or phone number" })
      .fill(email as string);
    await page.getByRole("textbox", { name: "Password" }).fill(password as string);
    await page.getByRole("button", { name: "Log in" }).click();

    await expect(page).toHaveURL(/\/(dashboard|onboarding)/);
  });
});
