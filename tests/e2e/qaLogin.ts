import { expect, test, type Page, type Route } from "@playwright/test";

let loginClientCount = 0;

export async function loginQaMember(
  page: Page,
  username: string,
  pin = "0000",
  destination: "workspace" | "change-pin" = "workspace"
) {
  await page.goto("/", { waitUntil: "load" });
  const origin = new URL(page.url());
  if (origin.hostname !== "127.0.0.1") {
    throw new Error("Synthetic QA sign-in requires the Playwright localhost server.");
  }
  const authUrl = new URL("/api/auth", origin).href;

  // Model separate QA browser clients while keeping the real login and its rate limits.
  const clientIp = "2001:db8::" + test.info().workerIndex.toString(16) + ":" + (++loginClientCount).toString(16);
  const routeLogin = async (route: Route) => {
    const request = route.request();
    if (request.method() === "POST" && request.postDataJSON()?.action === "login") {
      await route.continue({ headers: { ...request.headers(), "x-real-ip": clientIp } });
    } else {
      await route.continue();
    }
  };
  await page.route(authUrl, routeLogin);

  try {
    const openLogin = page.getByRole("button", { name: "Đăng nhập", exact: true });
    const dialog = page.locator("dialog[open]");
    const usernameInput = dialog.locator("#login-username-field");
    const pinInput = dialog.locator('input[type="password"]');

    // The dialog may remount during local Next.js startup. Retry the form actions together.
    const [response] = await Promise.all([
      page.waitForResponse((candidate) =>
        candidate.url() === authUrl &&
        candidate.request().method() === "POST" &&
        candidate.request().postDataJSON()?.action === "login",
      { timeout: 30_000 }),
      expect(async () => {
        if (!(await usernameInput.isVisible())) await openLogin.click({ timeout: 2000 });
        await usernameInput.fill(username, { timeout: 2000 });
        await pinInput.fill(pin, { timeout: 2000 });
        await dialog.locator('button[type="submit"]').click({ timeout: 2000 });
      }).toPass({ timeout: 15_000 }),
    ]);

    const { success, code } = await response.json() as { success?: boolean; code?: string };
    expect(
      { status: response.status(), success },
      "Đăng nhập QA (" + username + "), mã lỗi " + (code || "—")
    ).toEqual({ status: 200, success: true });
    const ready = destination === "change-pin"
      ? page.getByTestId("force-change-pin-modal")
      : page.getByRole("button", { name: "Đăng xuất về Trang Khách" });
    await expect(ready).toBeVisible();
  } finally {
    await page.unroute(authUrl, routeLogin);
  }
}
