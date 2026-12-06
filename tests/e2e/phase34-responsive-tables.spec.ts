import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import fs from "node:fs";
import path from "node:path";
import { SCREENSHOT_DIR } from "./qaPaths";

const VIEWPORTS = [360, 390, 768, 1024, 1440] as const;

test.beforeAll(() => {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
});

test.describe("Phase 3.4 – Authenticated Responsive Data Tables & Matrix QA", () => {
  test("MatrixTab passes overflow, sticky column, keyboard region, and axe WCAG 2.2 AA across 360-1440px", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/", { waitUntil: "load" });

    // Open login modal and authenticate as synthetic QA player (qaplayer1 / 0000)
    await page.getByRole("button", { name: /Đăng nhập/i }).first().click();
    await page.locator("#login-username-field").fill("qaplayer1");
    await page.locator('dialog input[type="password"]').fill("0000");
    await page.locator('dialog button[type="submit"]').click();

    // Wait for authenticated workspace and open Matrix tab
    const matrixTabBtn = page
      .getByRole("button", { name: /Bảng Thu Trận/i })
      .first();
    await expect(matrixTabBtn).toBeVisible({ timeout: 20_000 });
    await matrixTabBtn.click();

    const matrixRegion = page.getByRole("region", {
      name: "Ma trận điểm danh và đóng quỹ theo cầu thủ và trận đấu",
    });
    await expect(matrixRegion).toBeVisible();
    await expect(matrixRegion).toHaveAttribute("tabindex", "0");

    for (const width of VIEWPORTS) {
      const height = width >= 1024 ? 900 : 844;
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(200);

      // 1. Zero global horizontal overflow (document & body stay within viewport, page cannot scroll horizontally)
      const overflow = await page.evaluate(() => {
        window.scrollTo(500, 0);
        const scrollXAfterAttempt = window.scrollX;
        const wrap = document.querySelector(".ds-table-wrap");
        return {
          bodyScrollWidth: document.body.scrollWidth,
          docScrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
          scrollXAfterAttempt,
          wrapRight: wrap ? Math.round(wrap.getBoundingClientRect().right) : 0,
          wrapClientW: wrap ? wrap.clientWidth : 0,
          wrapScrollW: wrap ? wrap.scrollWidth : 0,
        };
      });
      expect(overflow.bodyScrollWidth, `Body overflow at ${width}px`).toBeLessThanOrEqual(
        overflow.innerWidth
      );
      expect(overflow.docScrollWidth, `Document overflow at ${width}px`).toBeLessThanOrEqual(
        overflow.innerWidth
      );
      expect(overflow.scrollXAfterAttempt, `Global scrollX at ${width}px`).toBe(0);
      expect(overflow.wrapRight, `Wrap right at ${width}px`).toBeLessThanOrEqual(
        overflow.innerWidth
      );
      if (width <= 390) {
        expect(overflow.wrapScrollW).toBeGreaterThan(overflow.wrapClientW);
      }

      // 2. Sticky column CSS is active
      const stickyPos = await page.evaluate(() => {
        const el = document.querySelector(".matrix-table .sticky-col");
        return el ? window.getComputedStyle(el).position : null;
      });
      expect(stickyPos).toBe("sticky");

      // 3. Axe WCAG 2.2 AA check
      const axeResults = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag22aa"])
        .analyze();
      expect(axeResults.violations, `Axe violations at ${width}px`).toEqual([]);

      if (width === 390) {
        await page.screenshot({
          path: path.join(SCREENSHOT_DIR, "phase34-matrix-mobile-390.png"),
          fullPage: false,
        });
      }
      if (width === 1440) {
        await page.screenshot({
          path: path.join(SCREENSHOT_DIR, "phase34-matrix-desktop-1440.png"),
          fullPage: false,
        });
      }
    }
  });
});
