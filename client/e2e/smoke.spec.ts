import { expect, test, type Page } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";

const CONSENT_KEY = "ownashop:consent";

type Seed = {
  email: string;
  password: string;
  tenantId: string;
  invoiceId: string;
  invoiceNumber: string;
  customerName: string;
  productName: string;
  storeLocation: string;
  apiOrigin: string;
  payPath: string;
};

/** Written by `server/src/scripts/seed-e2e.ts`; absent on a bare checkout. */
const seed: Seed | null = (() => {
  const file = new URL("../.e2e-seed.json", import.meta.url);
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(readFileSync(file, "utf8")) as Seed;
  } catch {
    return null;
  }
})();

/** Signs in through the real form and lands on the dashboard. */
const signIn = async (page: Page, email: string, password: string) => {
  await page.goto("/auth/login");
  await page
    .getByRole("textbox", { name: "Email or phone number" })
    .fill(email);
  await page.getByRole("textbox", { name: "Password" }).fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
};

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
  const email = process.env.E2E_EMAIL ?? seed?.email;
  const password = process.env.E2E_PASSWORD ?? seed?.password;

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
      "Run server/src/scripts/seed-e2e.ts or set E2E_EMAIL and E2E_PASSWORD.",
    );
    await page.goto("/auth/login");
    await page
      .getByRole("textbox", { name: "Email or phone number" })
      .fill(email as string);
    await page.getByRole("textbox", { name: "Password" }).fill(password as string);
    await page.getByRole("button", { name: "Log in" }).click();

    await expect(page).toHaveURL(/\/(dashboard|onboarding)/);
  });

  test("the seeded business renders and its invoice link is public", async ({
    page,
    browser,
  }) => {
    test.skip(!seed, "Run server/src/scripts/seed-e2e.ts first.");
    const data = seed as Seed;

    await signIn(page, data.email, data.password);

    await page.goto("/dashboard/invoices");
    await expect(page.getByText(data.invoiceNumber).first()).toBeVisible();

    await page.goto("/dashboard/customers");
    await expect(page.getByText(data.customerName).first()).toBeVisible();

    // The customer-facing invoice page must render without a session.
    const anonymous = await browser.newContext();
    const publicPage = await anonymous.newPage();
    await publicPage.goto(`${data.apiOrigin}${data.payPath}`);
    await expect(publicPage.getByText(data.invoiceNumber).first()).toBeVisible();
    await anonymous.close();
  });

  test("creates an invoice from the form", async ({ page }) => {
    test.skip(!seed, "Run server/src/scripts/seed-e2e.ts first.");
    const data = seed as Seed;

    await signIn(page, data.email, data.password);
    await page.goto("/dashboard/invoices/new");

    await page.getByRole("combobox", { name: "Customer" }).click();
    await page.getByRole("option", { name: data.customerName }).click();
    await page.getByRole("combobox", { name: "Stock leaves from" }).click();
    await page.getByRole("option", { name: data.storeLocation }).click();
    await page.getByRole("combobox", { name: "Product" }).click();
    await page.getByRole("option", { name: data.productName }).click();

    await page.getByRole("button", { name: "Create invoice" }).click();
    await expect(page).toHaveURL(/\/dashboard\/invoices\/[a-f0-9]{24}/);
    await expect(page.getByText(data.customerName).first()).toBeVisible();
  });
});
