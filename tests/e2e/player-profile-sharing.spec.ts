import { expect, test, type Page } from "@playwright/test";

type ShareMode = "available" | "cancelled" | "unsupported" | "failed";

interface ProfileShareMock {
  clipboardAvailable: boolean;
  shareMode: ShareMode;
  clipboard: string;
  writeAttempts: string[];
  shared: ShareData[];
}

declare global {
  interface Window {
    profileShareMock: ProfileShareMock;
  }
}

async function mockProfileSharing(page: Page) {
  await page.addInitScript(() => {
    const state: ProfileShareMock = {
      clipboardAvailable: true,
      shareMode: "available",
      clipboard: "Nội dung cũ",
      writeAttempts: [],
      shared: [],
    };
    window.profileShareMock = state;
    Object.defineProperty(navigator, "share", {
      configurable: true,
      get: () => state.shareMode === "unsupported" ? undefined : async (data: ShareData) => {
        state.shared.push(data);
        if (state.shareMode === "cancelled") throw new DOMException("Cancelled", "AbortError");
        if (state.shareMode === "failed") throw new DOMException("Unavailable", "NotAllowedError");
      },
    });
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (value: string) => {
          state.writeAttempts.push(value);
          if (!state.clipboardAvailable) throw new DOMException("Blocked", "NotAllowedError");
          state.clipboard = value;
        },
      },
    });
  });
}

test.use({ reducedMotion: "reduce" });

for (const viewport of [
  { width: 360, height: 800 },
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
]) {
  for (const surface of ["public profile", "athlete card"]) {
    test(`${surface} lets guests share or copy a player URL at ${viewport.width}px`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await mockProfileSharing(page);
      const publicProfile = surface === "public profile";
      await page.goto(publicProfile ? "/cau-thu/2?from=qa" : "/#squad-section");
      if (!publicProfile) {
        await page.getByRole("button", { name: "Xem thẻ cầu thủ Trần Văn QA Hai", exact: true }).click();
      }

      const actions = page.getByRole("group", { name: "Chia sẻ hồ sơ cầu thủ", exact: true });
      await expect(actions).toHaveCount(1);
      const copy = actions.getByRole("button", { name: /sao chép.*liên kết/i });
      const share = actions.getByRole("button", { name: "Chia sẻ", exact: true });
      const manual = actions.getByRole("textbox", { name: "Liên kết hồ sơ để sao chép thủ công", exact: true });
      const copied = actions.getByText("Đã sao chép liên kết hồ sơ.", { exact: true });
      const expectedUrl = new URL("/cau-thu/tran-van-qa-hai-4-b", page.url()).href;
      await expect(copy).toBeVisible();
      await expect(share).toBeVisible();
      const copyBox = (await copy.boundingBox())!;
      const shareBox = (await share.boundingBox())!;
      if (viewport.width < 768) {
        for (const box of [copyBox, shareBox]) {
          expect(box.width).toBeGreaterThanOrEqual(44);
          expect(box.height).toBeGreaterThanOrEqual(44);
        }
      }
      expect(Math.abs(copyBox.y - shareBox.y)).toBeLessThan(2);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);

      await copy.focus();
      await page.keyboard.press("Enter");
      await expect(copy).toHaveText("Đã sao chép");
      await expect(copied).toHaveCount(1);
      expect(await page.evaluate(() => window.profileShareMock.clipboard)).toBe(expectedUrl);

      await share.click();
      await expect(share).toHaveAttribute("aria-disabled", "false");
      const native = await page.evaluate(() => window.profileShareMock);
      expect(native.shared).toEqual([{
        title: "Hồ sơ cầu thủ Trần Văn QA Hai #4",
        text: expect.stringContaining("FC HĐH Gò Nổi"),
        url: expectedUrl,
      }]);
      expect(native.writeAttempts).toEqual([expectedUrl]);

      await page.evaluate(() => {
        window.profileShareMock.shareMode = "cancelled";
        window.profileShareMock.clipboard = "Giữ lại nội dung hiện tại";
      });
      await share.click();
      await expect(share).toHaveAttribute("aria-disabled", "false");
      expect(await page.evaluate(() => ({
        clipboard: window.profileShareMock.clipboard,
        writes: window.profileShareMock.writeAttempts.length,
        shares: window.profileShareMock.shared.length,
      }))).toEqual({ clipboard: "Giữ lại nội dung hiện tại", writes: 1, shares: 2 });
      await expect(manual).toHaveCount(0);

      await page.evaluate(() => { window.profileShareMock.shareMode = "unsupported"; });
      await share.click();
      await expect(copy).toHaveText("Đã sao chép");
      expect(await page.evaluate(() => window.profileShareMock.clipboard)).toBe(expectedUrl);

      await page.evaluate(() => { window.profileShareMock.clipboardAvailable = false; });
      await copy.click();
      await expect(manual).toHaveValue(expectedUrl);
      await expect(manual).toBeFocused();
      await expect(actions.getByText("Không thể sao chép tự động.", { exact: false })).toBeVisible();
      expect(await manual.evaluate((input: HTMLInputElement) => [input.selectionStart, input.selectionEnd]))
        .toEqual([0, expectedUrl.length]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
      await manual.press("Escape");
      await expect(manual).toHaveCount(0);
      await expect(copy).toBeFocused();

      await page.evaluate(() => { window.profileShareMock.shareMode = "failed"; });
      await share.click();
      await expect(manual).toHaveValue(expectedUrl);
      await actions.getByRole("button", { name: "Đóng", exact: true }).click();
      await expect(manual).toHaveCount(0);
      await expect(share).toBeFocused();
    });
  }
}
