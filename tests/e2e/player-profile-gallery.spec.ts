import { expect, test, type Locator, type Page } from "@playwright/test";
import { DatabaseSync } from "node:sqlite";
import sharp from "sharp";
import { validateQaPaths } from "./qaPaths";

const playerName = "Trần Văn QA Hai";

async function login(page: Page, username: string) {
  await page.goto("/");
  const button = page.getByRole("button", { name: "Đăng nhập", exact: true });
  const field = page.locator("#login-username-field");
  await expect(async () => {
    if (!(await field.isVisible())) await button.click();
    await expect(field).toBeVisible({ timeout: 2000 });
  }).toPass();
  await field.fill(username);
  await page.locator('dialog input[type="password"]').fill("0000");
  await page.locator('dialog button[type="submit"]').click();
  await expect(page.getByRole("button", { name: "Đăng xuất về Trang Khách" })).toBeVisible();
}

async function imageSources(region: Locator) {
  return region.locator("img").evaluateAll((images) => images.map((image) => image.getAttribute("src")!));
}

async function expectPublicPhoto(page: Page, src: string, expected: string) {
  const url = new URL(src, page.url());
  const imageSrc = url.pathname === "/_next/image" ? url.searchParams.get("url") : src;
  if (!expected.startsWith("data:image/")) {
    expect(imageSrc).toBe(expected);
    return;
  }
  expect(imageSrc).toMatch(/^\/api\/media\/legacy\?/);
  const response = await page.request.get(imageSrc!);
  expect(response.ok()).toBe(true);
  expect(await response.body()).toEqual(Buffer.from(expected.split(",")[1], "base64"));
}

for (const width of [360, 390]) {
  for (const role of ["Player", "Manager"]) {
    test(`${role} previews, retries and publishes the same player photos at ${width}px`, async ({ page, browser, baseURL }) => {
      const { qaDbPath } = validateQaPaths();
      const sqlite = new DatabaseSync(qaDbPath);
      const original = sqlite.prepare(
        "SELECT avatar_url, profile_image_url, gallery_urls_json FROM players WHERE id = 2 AND username = 'qaplayer2'"
      ).get();
      if (!original) throw new Error("Missing synthetic Player profile");

      const guests = await browser.newContext({ baseURL, viewport: { width, height: 800 } });
      let releaseFailure: () => void = () => {};
      const delayFailure = new Promise<void>((resolve) => { releaseFailure = resolve; });
      try {
        const baselinePhoto = await sharp({
          create: { width: 120, height: 140, channels: 3, background: "#1b4965" },
        }).webp().toBuffer();
        const baselineSrc = "data:image/webp;base64," + baselinePhoto.toString("base64");
        sqlite.prepare("UPDATE players SET avatar_url = ?, profile_image_url = ? WHERE id = 2")
          .run(baselineSrc, baselineSrc);
        await page.setViewportSize({ width, height: 800 });
        const manager = role === "Manager";
        await login(page, manager ? "qamanager" : "qaplayer2");
        const mobileNav = page.getByRole("navigation", { name: "Điều hướng di động" });
        const editButton = page.getByRole("button", {
          name: manager ? `Sửa hồ sơ ${playerName}` : "Sửa Thông Tin & Ảnh Hồ Sơ",
          exact: true,
        });
        if (manager) {
          await mobileNav.getByRole("button", { name: "Thêm", exact: true }).click();
          await page.getByRole("dialog", { name: "Tất cả chức năng ứng dụng" })
            .getByRole("button", { name: /Đội Hình & DS Thi Đấu/ }).click();
        } else {
          await mobileNav.getByRole("button", { name: "Cá nhân", exact: true }).click();
        }
        await editButton.click();

        const editor = page.getByRole("dialog", { name: manager ? /Cập Nhật Hồ Sơ & Ảnh/ : /Cập Nhật Hồ Sơ Cá Nhân/ });
        const preview = editor.getByRole("region", { name: "Xem trước bộ ảnh công khai" });
        const order = preview.getByRole("list", { name: "Thứ tự ảnh nổi bật" });
        const cover = preview.getByRole("img", { name: "Ảnh bìa công khai" });
        await expect(preview.getByRole("status")).toHaveText("Ảnh hồ sơ đã lưu");
        await expect(order).toHaveCount(0);

        const photoCount = width === 360 ? 8 : 3;
        const uploads = await Promise.all(Array.from({ length: photoCount }, async (_, index) => ({
          name: `qa-match-${index + 1}.png`,
          mimeType: "image/png",
          buffer: await sharp({ create: { width: 140, height: 100, channels: 3, background: { r: 40 + index * 22, g: 65, b: 125 } } }).png().toBuffer(),
        })));
        await editor.locator('input[type="file"][multiple]').setInputFiles(uploads);
        await expect(editor.getByRole("status").filter({ hasText: `Đã chuyển thành công ${photoCount} ảnh` })).toBeVisible();

        const promote = editor.getByRole("button", { name: `Ưu tiên ảnh ${photoCount}`, exact: true });
        await promote.focus();
        await page.keyboard.press("Enter");
        await editor.getByRole("button", { name: "Đặt ảnh #1 làm ảnh Profile rộng", exact: true }).click();
        await expect(preview.getByRole("status")).toHaveText("Thay đổi ảnh chưa lưu");
        await expect(order.getByRole("listitem")).toHaveCount(width === 360 ? 7 : 4);
        const expected = await imageSources(order);
        const draftCover = await cover.getAttribute("src");
        expect(draftCover).toMatch(/^data:image\/webp;base64,/);
        expect(expected[0]).toBe(draftCover);
        await expect.poll(() => cover.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
        expect(await preview.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
        expect(await editor.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);

        const action = manager ? "upsert_player" : "update_own_profile";
        let saveAttempts = 0;
        await page.route("**/api/team", async (route) => {
          const request = route.request();
          if (request.method() === "POST" && request.postDataJSON().action === action) {
            saveAttempts += 1;
            if (saveAttempts === 1) {
              await delayFailure;
              await route.fulfill({ status: 500, json: { error: "Lỗi giả lập trong lần lưu đầu tiên" } });
              return;
            }
          }
          await route.fallback();
        });

        const save = editor.getByRole("button", { name: manager ? "Lưu Hồ Sơ" : "Lưu Hồ Sơ Của Tôi", exact: true });
        await save.click();
        await expect(preview.getByRole("status")).toHaveText("Đang lưu hồ sơ…");
        await expect(editor.locator('button[type="submit"]')).toBeDisabled();
        releaseFailure();
        await expect(preview.getByRole("alert")).toContainText("Chưa lưu được hồ sơ");
        await expect(preview.getByRole("status")).toHaveText("Thay đổi ảnh chưa lưu");
        await expect(cover).toHaveAttribute("src", draftCover!);
        expect(await imageSources(order)).toEqual(expected);

        await save.click();
        await expect(editor).toBeHidden();
        expect(saveAttempts).toBe(2);

        if (!manager) {
          const memberGallery = page.getByRole("region", { name: "Ảnh nổi bật" });
          await expect(memberGallery.getByRole("button")).toHaveCount(expected.length);
          expect(await imageSources(memberGallery)).toEqual(expected);
        }

        await editButton.click();
        await expect(preview.getByRole("status")).toHaveText("Ảnh hồ sơ đã lưu");
        await expect(preview.getByRole("alert")).toHaveCount(0);
        expect(await imageSources(order)).toEqual(expected);

        const publicPage = await guests.newPage();
        await publicPage.goto("/cau-thu/2");
        const guestGallery = publicPage.getByRole("region", { name: "Ảnh nổi bật" });
        await expect(guestGallery.getByRole("button")).toHaveCount(expected.length);
        const guestPhotos = await imageSources(guestGallery);
        for (const [index, src] of guestPhotos.entries()) {
          await expectPublicPhoto(publicPage, src, expected[index]);
        }
        const guestCover = publicPage.getByRole("img", { name: `${playerName} - Ảnh Giới Thiệu Profile` }).first();
        await expect(guestCover).toBeVisible();
        await expectPublicPhoto(publicPage, (await guestCover.getAttribute("src"))!, draftCover!);

        await guestGallery.getByRole("button", { name: `Xem ảnh ${expected.length} của ${playerName}`, exact: true }).focus();
        await publicPage.keyboard.press("Enter");
        await expect(publicPage.getByRole("dialog", { name: "Xem ảnh phóng to" })).toBeVisible();
        expect(await publicPage.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      } finally {
        releaseFailure();
        sqlite.prepare(
          "UPDATE players SET avatar_url = ?, profile_image_url = ?, gallery_urls_json = ? WHERE id = 2 AND username = 'qaplayer2'"
        ).run(original.avatar_url, original.profile_image_url, original.gallery_urls_json);
        sqlite.close();
        await guests.close();
      }
    });
  }
}
