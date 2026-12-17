import { expect, test } from "@playwright/test";

for (const width of [360, 1440]) {
  test("Match center and results at " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    await page.goto("/#fixtures-section");
    const list = page.locator("#fixtures-section");
    const center = page.locator("#match-center");
    await expect(list.getByText("FC Đối Thủ QA")).toBeVisible();
    await list.getByRole("button", { name: /Đã đấu/ }).click();
    await list.getByLabel("Năm thi đấu").selectOption("2026");
    const input = list.getByRole("searchbox");
    await input.fill("giao huu");
    await expect(list.getByText("Thắng 1")).toBeVisible();
    await expect(list.getByText("3 - 1")).toBeVisible();
    await list.getByRole("button", {name: /Chi tiết/}).click();
    await expect(center.getByText("FC Giao Hữu QA")).toBeVisible();
    await expect(center.getByText("Đăng nhập để điểm danh")).toHaveCount(0);
    await expect(center.getByRole("link", {name: /Tìm sân/})).toHaveAttribute("href", /maps.*query=/);
    await input.fill("zzz");
    await expect(list.getByText("Không tìm thấy trận phù hợp.")).toBeVisible();
    await list.getByRole("button", {name: "Xóa bộ lọc"}).click();
    await list.getByRole("button", {name: /Sắp tới/}).click();
    await list.getByRole("button", {name: /Chi tiết/}).click();
    await expect(center.getByText("Đăng nhập để điểm danh")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}
