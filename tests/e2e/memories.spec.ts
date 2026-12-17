import { test, expect } from "@playwright/test";

for (const width of [360, 1440]) {
  test(`Archive timeline, photo filters and viewer at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await page.route("**/api/public/activities?archive=1*", async route => {
      const response = await route.fetch();
      const { posts } = await response.json();
      await route.fulfill({ json: { more: false, posts: [{
        ...posts[0], eventYear: "2022", taggedPlayerNames: ["Đặng Văn Núi"],
        galleryImages: ["/images/cover-team.jpg"],
      }] } });
    });
    await page.goto("/hoat-dong#ky-niem");
    const timeline = page.getByRole("region", { name: "Dòng thời gian đội bóng" });
    await timeline.getByRole("button", { name: "Mở album năm 2022" }).click();
    await expect(page.getByLabel("Xem ảnh phóng to")).toBeVisible();
    await page.getByRole("button", { name: "Ảnh tiếp theo" }).click();
    await page.keyboard.press("Escape");
    await timeline.getByRole("link", { name: "Xem 2 ảnh" }).click();
    const year = page.getByLabel("Năm của kho ảnh");
    await expect(year).toHaveValue("2022");
    await page.getByRole("searchbox").fill("dang van nui");
    const images = page.getByRole("button", { name: /^Xem ảnh \d+:/ });
    await expect(images).toHaveCount(2);
    await year.selectOption("unknown");
    await expect(images).toHaveCount(0);
    await page.getByRole("searchbox").clear();
    await expect(images.first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}
