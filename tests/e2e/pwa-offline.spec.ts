import { expect, test } from "@playwright/test";

// Only these tests use a live worker. Each has an isolated browser context.
test.use({ serviceWorkers: "allow" });

for (const width of [360, 390]) {
  test(`PWA at ${width}px preserves first navigation and recovers the original page offline`, async ({ page, context }) => {
    await page.setViewportSize({ width, height: 800 });
    const path = "/cau-chuyen-go-noi";
    await page.addInitScript(() => {
      if (window.top !== window || location.pathname !== "/cau-chuyen-go-noi") return;
      // Next also changes history within a document. Only a full reload resets a draft.
      const key = "qa-document-loads";
      sessionStorage.setItem(key, String(Number(sessionStorage.getItem(key)) + 1));
      void caches.open("unrelated-app");
    });
    await page.goto(path, { waitUntil: "domcontentloaded" });
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller),
      { timeout: 45000 }).toBe(true);
    await expect(page.locator('link[rel="apple-touch-icon"]').first()).toHaveAttribute("href", /apple-touch-icon.png/);
    await expect(page.locator('meta[name="apple-mobile-web-app-capable"]')).toHaveAttribute("content", "yes");
    await expect(page.locator('meta[name="apple-mobile-web-app-status-bar-style"]')).toHaveAttribute("content", "black-translucent");
    await expect(page.locator('link[rel="manifest"]').first()).toHaveAttribute("href", /manifest.webmanifest/);
    const cached = await page.evaluate(async () => {
      await fetch("/api/auth", { cache: "no-store" });
      const names = await caches.keys();
      const urls = await Promise.all(names.map(async name =>
        (await (await caches.open(name)).keys()).map(request => new URL(request.url).pathname)));
      return { names, paths: urls.flat() };
    });
    expect(cached.names).toContain("unrelated-app");
    expect(cached.paths).toEqual(expect.arrayContaining(["/offline", "/icons/icon-maskable-512.png"]));
    expect(cached.paths.some(url => url.startsWith("/api/") || url === path)).toBe(false);
    expect(await page.evaluate(() => sessionStorage.getItem("qa-document-loads"))).toBe("1");

    const target = "/hoat-dong?qa=offline";
    try {
      await context.setOffline(true);
      await page.goto(target, { waitUntil: "domcontentloaded" });
      await expect(page.getByRole("heading", { name: "BẠN ĐANG NGOẠI TUYẾN" })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    } finally {
      await context.setOffline(false);
    }
    await page.getByRole("link", { name: "Thử tải lại" }).click();
    await expect(page.getByRole("heading", { name: "BẠN ĐANG NGOẠI TUYẾN" })).toHaveCount(0);
    await expect(page).toHaveURL(target);
    await expect(page.locator("main").first()).toBeVisible();
  });
}

test("PWA applies an available update only after confirmation", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/cau-chuyen-go-noi", { waitUntil: "domcontentloaded" });
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller),
    { timeout: 45000 }).toBe(true);
  await page.evaluate(async () => {
    // A different script URL starts a real update without changing the server.
    await navigator.serviceWorker.register("/sw.js?qa=update", { scope: "/" });
  });
  const update = page.getByRole("button", { name: "Cập nhật", exact: true });
  await expect(update).toBeInViewport();
  expect(await page.evaluate(() => navigator.serviceWorker.controller?.scriptURL.endsWith("/sw.js"))).toBe(true);
  await Promise.all([page.waitForEvent("domcontentloaded"), update.click()]);
  expect(await page.evaluate(() => navigator.serviceWorker.controller?.scriptURL.endsWith("?qa=update"))).toBe(true);
});
