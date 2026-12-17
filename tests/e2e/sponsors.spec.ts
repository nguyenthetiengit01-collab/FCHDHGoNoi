import { test, expect } from "@playwright/test";

test("Sponsor directory filters and public fields", async ({ page }) => {
  const response = page.waitForResponse(res => res.url().endsWith("/api/public/sponsors"));
  await page.goto("/nha-tai-tro");
  const { sponsors } = await (await response).json();
  expect(sponsors[0]).not.toHaveProperty("note");
  const search = page.getByRole("searchbox", { name: "Tìm theo tên đơn vị" });
  await search.fill("don vi dong hanh");
  await page.getByLabel("Hạng đồng hành").selectOption("title");
  const card = page.getByRole("heading", { name: /Đơn Vị Đồng Hành QA/i });
  await expect(card).toBeVisible();
  await search.fill("zzzz");
  await expect(card).toHaveCount(0);
  await page.getByRole("button", { name: "Xóa bộ lọc" }).click();
  await expect(card).toBeVisible();
  await expect(search).toHaveValue("");
});
