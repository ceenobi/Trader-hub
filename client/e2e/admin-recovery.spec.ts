import { expect, test, type Page } from "@playwright/test";

/** A fully signed-in staff session: staff role, no business membership, 2FA on. */
const STAFF_SESSION = {
  _id: "staff-1",
  name: "Staff Tester",
  email: "staff@ownashop.example",
  phone: "08000000000",
  emailVerified: true,
  role: "super_admin",
  isOnboarded: false,
  tenantId: "",
  tenantRole: null,
  membershipStatus: "none",
  twoFactorEnabled: true,
};

type CapturedCall = { method: string; url: string; body: unknown };

/**
 * Stubs the API for the recovery screens so the tests never touch real auth
 * state or send real email. `session` mimics the signed-in staff cookie state.
 */
const mockApi = async (page: Page, session: unknown | null) => {
  const calls: CapturedCall[] = [];
  await page.route("**/v1/**", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    // Local dev calls `/api/v1/*`; deployed clients call `https://api.../v1/*`.
    const path = `${url.pathname.replace(/^\/(?:api\/)?v1/, "")}${url.search}`;
    const body = request.postData() ? request.postDataJSON() : undefined;

    if (path === "/auth/me") {
      return session
        ? route.fulfill({
            status: 200,
            json: { success: true, message: "ok", body: session },
          })
        : route.fulfill({
            status: 401,
            json: { success: false, message: "Unauthorized" },
          });
    }

    if (path === "/auth/forgot-password" && request.method() === "POST") {
      calls.push({ method: "POST", url: path, body });
      return route.fulfill({
        status: 200,
        json: {
          success: true,
          message: "If that email has an account, a reset link is on its way.",
        },
      });
    }

    if (
      path.startsWith("/auth/reset-password") &&
      request.method() === "POST"
    ) {
      calls.push({ method: "POST", url: path, body });
      return route.fulfill({
        status: 200,
        json: { success: true, message: "Password updated successfully." },
      });
    }

    calls.push({ method: request.method(), url: path, body });
    return route.fulfill({
      status: 404,
      json: { success: false, message: `Not mocked: ${path}` },
    });
  });
  return calls;
};

test.describe("admin password recovery", () => {
  test("admin login links to recovery and the form sends the admin portal marker", async ({
    page,
  }) => {
    const calls = await mockApi(page, null);

    await page.goto("/admin/login");
    await page.getByRole("link", { name: "Forgot password?" }).click();
    await expect(page).toHaveURL(/\/admin\/forgot-password$/);

    await page.getByLabel("Staff email").fill("staff@ownashop.example");
    await page.getByRole("button", { name: "Send reset link" }).click();

    await expect(
      page.getByText(/If that email belongs to an eligible staff account/),
    ).toBeVisible();
    expect(
      calls.find(
        (call) =>
          call.method === "POST" && call.url === "/auth/forgot-password",
      )?.body,
    ).toEqual({ email: "staff@ownashop.example", portal: "admin" });

    await page.getByRole("link", { name: "Back to admin sign in" }).click();
    await expect(page).toHaveURL(/\/admin\/login$/);
  });

  test("admin reset page explains a missing token", async ({ page }) => {
    await mockApi(page, null);

    await page.goto("/admin/reset-password");
    await expect(
      page.getByRole("heading", { name: "Reset link missing" }),
    ).toBeVisible();

    await page.getByRole("link", { name: "Request a new link" }).click();
    await expect(page).toHaveURL(/\/admin\/forgot-password$/);
  });

  test("admin reset updates the password, clears the cached staff session, and returns to login", async ({
    page,
  }) => {
    const calls = await mockApi(page, STAFF_SESSION);

    await page.goto("/admin/reset-password?token=reset-token-123");
    await page.getByLabel("New Password").fill("NewStrongPass123!");
    await page.getByLabel("Confirm Password").fill("NewStrongPass123!");
    await page.getByRole("button", { name: "Set new password" }).click();

    // The staff session is mocked as still valid; the login page must not
    // bounce back into `/admin` from a stale cached session after reset.
    await expect(page).toHaveURL(/\/admin\/login$/);
    await expect(
      page.getByRole("heading", { name: "Admin portal" }),
    ).toBeVisible();

    const resetCall = calls.find((call) =>
      call.url.startsWith("/auth/reset-password"),
    );
    expect(resetCall?.url).toBe(
      "/auth/reset-password?token=reset-token-123",
    );
    expect(resetCall?.body).toMatchObject({
      password: "NewStrongPass123!",
      confirmPassword: "NewStrongPass123!",
    });
    expect(calls.some((call) => call.url.startsWith("/admin"))).toBe(false);
  });

  test("in-portal reset action asks for confirmation and sends the staff email", async ({
    page,
  }) => {
    const calls = await mockApi(page, STAFF_SESSION);

    await page.goto("/admin/does-not-exist");
    await page
      .getByRole("button", { name: "Reset password" })
      .first()
      .click();

    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("staff@ownashop.example");

    await dialog.getByRole("button", { name: "Send reset link" }).click();
    await expect(dialog).toBeHidden();

    expect(
      calls.find(
        (call) =>
          call.method === "POST" && call.url === "/auth/forgot-password",
      )?.body,
    ).toEqual({ email: "staff@ownashop.example", portal: "admin" });
  });
});
