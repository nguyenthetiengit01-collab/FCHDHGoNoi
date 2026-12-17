import { test, expect } from "@playwright/test";

test("Club news, community links and publication order", async ({ page }) => {
  await page.route("**/api/public/activities?archive=1*", async route => {
    const { posts } = await (await route.fetch()).json();
    await route.fulfill({ json: { more: false, posts: [
      { ...posts[0], id: "past", title: "Giải đồng hương", category: "giaidau", publishedDate: "2025-01-20" },
      { ...posts[0], id: "new", title: "Ngày hội Gò Nổi", category: "giaoluu", publishedDate: "2026-02-10" },
    ] } });
  });
  await page.goto("/hoat-dong");
  await expect(page.locator("#ban-tin h2").first()).toHaveText("Ngày hội Gò Nổi");
  const cards = page.locator("article");
  await page.getByLabel("Sắp xếp bài viết").selectOption("old");
  await expect(cards.first()).toContainText("Giải đồng hương");
  await page.getByRole("link", { name: /Giao lưu cộng đồng/ }).click();
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText("Ngày hội Gò Nổi");
  await page.getByRole("button", {name: "Xóa bộ lọc bài viết"}).click();
  await expect(cards).toHaveCount(2);
  await page.getByRole("searchbox").fill("ngay hoi");
  await expect(cards).toHaveCount(1);
});
