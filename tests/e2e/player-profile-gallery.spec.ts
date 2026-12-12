import { expect, test } from "@playwright/test";
import { DatabaseSync } from "node:sqlite";
import sharp from "sharp";
import { validateQaPaths } from "./qaPaths";

test("uploaded and prioritized photos stay in sync on the member and public profiles", async ({ page, browser, baseURL }) => {
  const { qaDbPath } = validateQaPaths();
  const sqlite = new DatabaseSync(qaDbPath);
  const original = sqlite.prepare(
    "SELECT profile_image_url, gallery_urls_json FROM players WHERE id = 2 AND username = 'qaplayer2'"
  ).get();
  if (!original) throw new Error("Missing synthetic Player profile");

  const guests = await browser.newContext({ baseURL });
  try {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto("/");
    const login = page.getByRole("button", { name: "Đăng nhập", exact: true });
    const username = page.locator("#login-username-field");
    await expect(async () => {
      if (!(await username.isVisible())) await login.click();
      await expect(username).toBeVisible({ timeout: 2000 });
    }).toPass();
    await username.fill("qaplayer2");
    await page.locator('dialog input[type="password"]').fill("0000");
    await page.locator('dialog button[type="submit"]').click();
    await expect(page.getByRole("button", { name: "Đăng xuất về Trang Khách" })).toBeVisible();
    await page.getByRole("navigation", { name: "Điều hướng di động" }).getByRole("button", { name: "Cá nhân", exact: true }).click();
    await page.getByRole("button", { name: "Sửa Thông Tin & Ảnh Hồ Sơ" }).click();

    const editor = page.getByRole("dialog", { name: /Cập Nhật Hồ Sơ Cá Nhân/ });
    const uploads = await Promise.all(Array.from({ length: 8 }, async (_, index) => ({
      name: `qa-match-${index + 1}.png`,
      mimeType: "image/png",
      buffer: await sharp({ create: { width: 140, height: 100, channels: 3, background: { r: 40 + index * 22, g: 65, b: 125 } } }).png().toBuffer(),
    })));
    await editor.locator('input[type="file"][multiple]').setInputFiles(uploads);
    await expect(editor.getByRole("status").filter({ hasText: "Đã chuyển thành công 8 ảnh" })).toBeVisible();
    await editor.getByRole("button", { name: "Ưu tiên ảnh 8", exact: true }).click();
    await editor.getByRole("button", { name: "Đặt ảnh #1 làm ảnh Profile rộng", exact: true }).click();
    await editor.getByRole("button", { name: "Lưu Hồ Sơ Của Tôi" }).click();
    await expect(editor).toBeHidden();

    const memberGallery = page.getByRole("region", { name: "Ảnh nổi bật" });
    await expect(memberGallery.getByRole("button")).toHaveCount(7);
    const memberPhotos = await memberGallery.locator("img").evaluateAll((images) => images.map((image) => image.getAttribute("src")!));
    expect(memberPhotos[0]).toMatch(/^data:image\/webp;base64,/);

    const publicPage = await guests.newPage();
    await publicPage.setViewportSize({ width: 360, height: 800 });
    await publicPage.goto("/cau-thu/2");
    const guestGallery = publicPage.getByRole("region", { name: "Ảnh nổi bật" });
    await expect(guestGallery.getByRole("button")).toHaveCount(7);
    const guestPhotos = await guestGallery.locator("img").evaluateAll((images) => images.map((image) => image.getAttribute("src")!));
    for (const [index, src] of guestPhotos.entries()) {
      if (!memberPhotos[index].startsWith("data:image/")) {
        expect(src).toBe(memberPhotos[index]);
        continue;
      }
      expect(src).toMatch(/^\/api\/media\/legacy\?/);
      const response = await publicPage.request.get(src);
      expect(response.ok()).toBe(true);
      expect((await response.body()).equals(Buffer.from(memberPhotos[index].split(",")[1], "base64"))).toBe(true);
    }

    await guestGallery.getByRole("button", { name: /Xem ảnh 7/ }).focus();
    await publicPage.keyboard.press("Enter");
    await expect(publicPage.getByRole("dialog", { name: "Xem ảnh phóng to" })).toBeVisible();
    expect(await publicPage.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  } finally {
    await guests.close();
    sqlite.prepare(
      "UPDATE players SET profile_image_url = ?, gallery_urls_json = ? WHERE id = 2 AND username = 'qaplayer2'"
    ).run(original.profile_image_url, original.gallery_urls_json);
    sqlite.close();
  }
});
