import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";

for (const width of [360, 1440]) {
  test(`athlete preview matches PNG at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.addInitScript((mobile) => {
      Object.defineProperty(navigator, "canShare", { value: () => mobile });
      Object.defineProperty(navigator, "share", { value: async ({ files }: ShareData) => {
        if (files?.length) document.body.dataset.shared = URL.createObjectURL(files[0]);
      } });
    }, width === 360);
    await page.goto("/cau-thu/2");
    await page.getByRole("button", { name: "Tải thẻ cầu thủ (PNG)" }).click();
    const modal = page.getByRole("dialog", { name: "Xem trước thẻ vận động viên" });
    const preview = modal.getByRole("img");
    await expect(preview).toBeVisible();
    const bytes = await preview.evaluate(async (node: HTMLImageElement) => {
      await node.decode();
      return { width: node.naturalWidth, height: node.naturalHeight, src: node.src };
    });
    expect([bytes.width, bytes.height]).toEqual([1080, 1350]);
    expect(await modal.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      modal.getByRole("button", { name: "Tải PNG" }).click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/^The-VDV-.*Tran-Van-QA-Hai-FCHDHGoNoi.png$/);
    const png = await readFile(await download.path());
    const readBlob = (src: string) => page.evaluate(async url => {
      const blob = await (await fetch(url)).blob();
      return new Promise<string>(resolve => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1]);
        reader.readAsDataURL(blob);
      });
    }, src);
    expect(await readBlob(bytes.src) === png.toString("base64")).toBe(true);
    if (width === 360) {
      await modal.getByRole("button", { name: "Chia sẻ ảnh" }).click();
      expect(await readBlob(await page.evaluate(() => document.body.dataset.shared!)) === png.toString("base64")).toBe(true);
    } else {
      await expect(modal.getByText(/Facebook/)).toBeVisible();
    }
    await modal.getByLabel("Phủ kín khung").check();
    await expect(preview).toBeVisible();
    await expect(preview).not.toHaveAttribute("src", bytes.src);
    await page.keyboard.press("Escape");
    await expect(modal).toBeHidden();
    await page.getByRole("button", { name: "Tải thẻ cầu thủ (PNG)" }).click();
    await expect(preview).toBeVisible();
    await modal.getByRole("button", { name: "Đóng xem trước" }).click();
    await expect(modal).toBeHidden();
  });
}
