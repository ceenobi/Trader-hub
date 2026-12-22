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

/** Dismisses the cookie banner so its fixed overlay cannot intercept clicks. */
const dismissConsent = async (page: Page) => {
  const banner = page.getByRole("region", { name: "Cookie preferences" });
  if (await banner.isVisible().catch(() => false)) {
    await banner.getByRole("button", { name: "Reject non-essential" }).click();
  }
};

const storedConsent = (page: Page) =>
  page.evaluate((key) => {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as { analytics?: boolean }) : null;
  }, CONSENT_KEY);

/** Waits until the customer, location and product options are loaded. */
const waitForInvoiceOptions = async (page: Page, data: Seed) => {
  const fields: Array<[string, string]> = [
    ["Customer", data.customerName],
    ["Stock leaves from", data.storeLocation],
    ["Product", data.productName],
  ];
  for (const [label, option] of fields) {
    await page.getByRole("combobox", { name: label }).click();
    await expect(
      page.getByRole("option", { name: option }).first(),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(
      page.getByRole("option", { name: option }).first(),
    ).toBeHidden();
  }
};

const fillInvoiceForm = async (page: Page, data: Seed, quantity = "1") => {
  await page.getByRole("combobox", { name: "Customer" }).click();
  await page.getByRole("option", { name: data.customerName }).click();
  await page
    .getByRole("combobox", { name: "Stock leaves from" })
    .click();
  await page.getByRole("option", { name: data.storeLocation }).click();
  await page.getByRole("combobox", { name: "Product" }).click();
  await page.getByRole("option", { name: data.productName }).click();
  if (quantity !== "1") {
    await page.getByLabel("Quantity").fill(quantity);
  }
};

/**
 * Opens the invoice form from the invoices page, like a trader would. This
 * keeps the lazy invoices-list route loaded in the SPA before a spec goes
 * offline, so saving a captured invoice can navigate back offline.
 */
const openNewInvoiceFromList = async (page: Page) => {
  await page.goto("/dashboard/invoices");
  await dismissConsent(page);
  await page.getByRole("link", { name: "New invoice" }).first().click();
  await expect(page).toHaveURL(/\/dashboard\/invoices\/new$/);
};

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
    await dismissConsent(page);
    await fillInvoiceForm(page, data);

    await page.getByRole("button", { name: "Create invoice" }).click();
    await expect(page).toHaveURL(/\/dashboard\/invoices\/[a-f0-9]{24}/);
    await expect(page.getByText(data.customerName).first()).toBeVisible();
  });

  test("an offline invoice is saved on the phone and sent when back online", async ({
    page,
    context,
  }) => {
    test.skip(!seed, "Run server/src/scripts/seed-e2e.ts first.");
    const data = seed as Seed;

    await signIn(page, data.email, data.password);
    await openNewInvoiceFromList(page);
    await waitForInvoiceOptions(page, data);

    await context.setOffline(true);
    await expect(page.getByText("You're offline")).toBeVisible();
    await fillInvoiceForm(page, data);
    await page
      .getByRole("button", { name: "Save invoice on this phone" })
      .click();

    await expect(page).toHaveURL(/\/dashboard\/invoices$/);
    await expect(
      page.getByRole("heading", { name: /Saved on this phone/ }),
    ).toBeVisible();

    const sent = page.waitForResponse(
      (response) =>
        response.url().endsWith("/v1/invoices") &&
        response.request().method() === "POST" &&
        response.ok(),
    );
    await context.setOffline(false);
    await sent;
    await expect(
      page.getByRole("heading", { name: /Saved on this phone/ }),
    ).toBeHidden();
  });

  test("a stock-conflicted offline invoice is resolved and retried", async ({
    page,
    context,
  }) => {
    test.skip(!seed, "Run server/src/scripts/seed-e2e.ts first.");
    const data = seed as Seed;

    await signIn(page, data.email, data.password);
    await openNewInvoiceFromList(page);
    await waitForInvoiceOptions(page, data);

    await context.setOffline(true);
    await expect(page.getByText("You're offline")).toBeVisible();
    await fillInvoiceForm(page, data, "500");
    await expect(
      page.getByText("Stock may be short at this location"),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Save invoice on this phone" })
      .click();

    await expect(page).toHaveURL(/\/dashboard\/invoices$/);
    await expect(
      page.getByRole("heading", { name: /Saved on this phone/ }),
    ).toBeVisible();

    const rejected = page.waitForResponse(
      (response) =>
        response.url().endsWith("/v1/invoices") &&
        response.request().method() === "POST" &&
        response.status() === 400,
    );
    await context.setOffline(false);
    await rejected;

    await expect(page.getByText("Needs attention")).toBeVisible();
    await expect(
      page
        .getByText(/Only \d+ unit\(s\) of .* are available at this location\./)
        .first(),
    ).toBeVisible();

    await page.getByRole("button", { name: "Resolve" }).click();
    await expect(
      page.getByText("Saved invoice needs attention", { exact: true }),
    ).toBeVisible();
    await page.getByLabel(`Quantity for ${data.productName}`).fill("1");

    const retried = page.waitForResponse(
      (response) =>
        response.url().endsWith("/v1/invoices") &&
        response.request().method() === "POST" &&
        response.ok(),
    );
    await page.getByRole("button", { name: "Save & retry" }).click();
    await retried;
    await expect(
      page.getByRole("heading", { name: /Saved on this phone/ }),
    ).toBeHidden();
  });

  test("discarding a saved offline invoice asks first", async ({
    page,
    context,
  }) => {
    test.skip(!seed, "Run server/src/scripts/seed-e2e.ts first.");
    const data = seed as Seed;

    await signIn(page, data.email, data.password);
    await openNewInvoiceFromList(page);
    await waitForInvoiceOptions(page, data);

    await context.setOffline(true);
    await fillInvoiceForm(page, data);
    await page
      .getByRole("button", { name: "Save invoice on this phone" })
      .click();

    await expect(page).toHaveURL(/\/dashboard\/invoices$/);
    await expect(
      page.getByRole("heading", { name: /Saved on this phone/ }),
    ).toBeVisible();

    await page.getByRole("button", { name: "Edit" }).click();
    await expect(page.getByText("Saved invoice", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Discard invoice" }).click();
    await expect(
      page.getByText("Discard saved invoice?", { exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Keep invoice" }).click();
    await expect(page.getByText("Saved invoice", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "Discard invoice" }).click();
    await expect(
      page.getByText("Discard saved invoice?", { exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Discard invoice" }).click();
    await expect(
      page.getByRole("heading", { name: /Saved on this phone/ }),
    ).toBeHidden();
  });

  test("an offline payment is saved on the phone and replayed once", async ({
    page,
    context,
  }) => {
    test.skip(!seed, "Run server/src/scripts/seed-e2e.ts first.");
    const data = seed as Seed;

    await signIn(page, data.email, data.password);
    await page.goto(`/dashboard/invoices/${data.invoiceId}`);
    await expect(
      page.getByRole("heading", { name: "Record a payment" }),
    ).toBeVisible();
    await dismissConsent(page);

    await context.setOffline(true);
    await expect(page.getByText("You're offline")).toBeVisible();

    await page.getByLabel(/Amount/).fill("5000");
    await page.getByRole("button", { name: "Record payment" }).click();
    await expect(page.getByText("Waiting to sync")).toBeVisible();

    const queued = await page.evaluate(
      () =>
        JSON.parse(
          localStorage.getItem("ownashop.pending-payments.v1") ?? "[]",
        ) as Array<{ key: string }>,
    );
    expect(queued).toHaveLength(1);

    await context.setOffline(false);
    await expect
      .poll(
        () =>
          page.evaluate(
            () =>
              (
                JSON.parse(
                  localStorage.getItem("ownashop.pending-payments.v1") ?? "[]",
                ) as unknown[]
              ).length,
          ),
        { timeout: 20_000 },
      )
      .toBe(0);

    // Replayed exactly once: one payment row carries the amount.
    await page.reload();
    const payments = page
      .locator("section")
      .filter({ has: page.getByRole("heading", { name: "Payments" }) });
    await expect(payments.getByText("₦5,000")).toHaveCount(1);
  });
});
