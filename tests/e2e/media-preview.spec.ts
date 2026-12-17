import { expect, test } from "@playwright/test";
import { loginQaMember } from "./qaLogin";

test("Avatar preview stays readable until the crop editor closes", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await loginQaMember(page, "qaplayer2");
  const edit = page.getByRole("button", { name: "Sửa Thông Tin & Ảnh Hồ Sơ", exact: true });
  await expect(async () => {
    await page.getByRole("navigation", { name: "Điều hướng di động" })
      .getByRole("button", { name: "Cá nhân", exact: true }).click({ timeout: 2500 });
    await expect(edit).toBeVisible({ timeout: 3000 });
  }).toPass({ timeout: 15000 });
  await edit.click();
  const editor = page.getByRole("dialog", { name: /Cập Nhật Hồ Sơ Cá Nhân/ });
  await editor.locator('input[type="file"]:not([multiple])').first().setInputFiles("public/images/logo.jpg");
  const preview = page.getByAltText("Crop Preview");
  await expect(preview).toBeVisible();
  const url = await preview.evaluate(async (image: HTMLImageElement) => {
    await image.decode();
    return image.src;
  });
  expect(await page.evaluate(async src => (await fetch(src)).ok, url)).toBe(true);
  await page.getByRole("button", { name: /Áp Dụng Vào Biểu Mẫu/i }).click();
  await expect(preview).toBeHidden();
  await expect.poll(() => page.evaluate(async src => fetch(src).then(() => false, () => true), url)).toBe(true);
});
