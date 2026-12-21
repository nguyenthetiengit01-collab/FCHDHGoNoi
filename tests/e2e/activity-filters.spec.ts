import { test, expect } from "@playwright/test";

test("Activity filters survive reload and clearing articles preserves the album", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/hoat-dong?year=1999&gallery=giaidau&order=old#hoat-dong-cong-dong");
  const order = page.locator("select:has(option[value=old])");
  await expect(order).toHaveValue("old");
  await order.selectOption("new");
  await expect(page).not.toHaveURL(/order=/);
  await order.selectOption("old");
  await expect(page).toHaveURL(/order=old/);
  await page.reload();
  await expect(order).toHaveValue("old");
  await page.getByRole("button", { name: "Xóa bộ lọc bài viết" }).click();
  await expect(page).not.toHaveURL(/year=/);
  await expect(page).toHaveURL(/gallery=giaidau/);
  await expect(page).toHaveURL(/#hoat-dong-cong-dong$/);
});
