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

test("Archive keeps the first batch on failure and searches beyond visible cards", async ({ page }) => {
  let fail = true;
  await page.route("**/api/public/activities?archive=1*", async route => {
    const first = new URL(route.request().url()).searchParams.get("offset") === "0";
    if (!first && fail) return route.fulfill({ status: 503 });
    const { posts } = await (await route.fetch({ url: route.request().url().replace("offset=25", "offset=0") })).json();
    const base = { ...posts[0], eventYear: "2023", category: "giaidau" };
    await route.fulfill({ json: { more: first, posts: first
      ? Array.from({ length: 25 }, (_, i) => ({ ...base, id: String(i), title: "Tin " + i }))
      : [{ ...base, id: "last", title: "Kỷ niệm cuối mùa" }] } });
  });
  await page.goto("/hoat-dong?year=2023&category=giaidau#hoat-dong-cong-dong");
  await expect(page.getByText(/Chưa tải đủ/)).toBeVisible();
  await expect(page.locator("article")).toHaveCount(9);
  await expect(page.getByRole("button", { name: "2023", exact: true })).toHaveAttribute("aria-pressed", "true");
  fail = false;
  await page.getByRole("button", { name: "Thử lại" }).click();
  await expect(page.getByText("Đã hiện 9 / 26 bài viết")).toBeVisible();
  await page.getByRole("button", { name: "Xem thêm bài viết" }).click();
  await expect(page.locator("article")).toHaveCount(18);
  await page.getByRole("searchbox").fill("ky niem cuoi mua");
  await expect(page.locator("article")).toHaveCount(1);
  await expect(page.locator("article")).toContainText("Kỷ niệm cuối mùa");
});

test("Home archive links carry filters and Facebook waits for interaction", async ({ page }) => {
  await page.route("https://www.facebook.com/**", route => route.fulfill({ body: "QA" }));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const section = page.locator("#activities");
  await section.getByRole("button", { name: /Giải đấu/i }).first().click();
  const link = section.getByRole("link", { name: "Xem trong kho bài viết" });
  await expect(link).toHaveAttribute("href", /category=giaidau/);
  const feed = page.locator('iframe[title^="Fanpage"]');
  await expect(feed).toHaveCount(0);
  await page.getByRole("button", { name: "Xem bảng tin tại đây" }).click();
  await expect(feed).toHaveCount(1);
  await link.click();
  await expect(page.getByRole("button", { name: /Giải đấu/i }).first()).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Xóa bộ lọc bài viết" }).click();
  await expect(page).not.toHaveURL(/category=/);
});
