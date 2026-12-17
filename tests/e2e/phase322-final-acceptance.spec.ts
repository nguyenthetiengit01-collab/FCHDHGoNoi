import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import fs from "node:fs";
import path from "node:path";
import { QA_DB_PATH, SCREENSHOT_DIR } from "./qaPaths";

const FINAL_ACCEPTANCE_ROUTES = [
  {
    path: "/bao-cao-tai-chinh",
    slug: "financial-report",
    heading: /Báo Cáo Tài Chính Minh Bạch/,
    apiPath: "/api/public/financial-report",
    loadingText: "Đang tải báo cáo tài chính...",
  },
  {
    path: "/nha-tai-tro",
    slug: "sponsors",
    heading: /Nhà Tài Trợ & Đối Tác Đồng Hành/,
    apiPath: "/api/public/sponsors",
    loadingText: "Đang tải danh sách đơn vị đồng hành...",
  },
  {
    path: "/cau-chuyen-go-noi",
    slug: "go-noi-story",
    heading: /Câu Chuyện Gò Nổi/,
    apiPath: null,
    loadingText: null,
  },
] as const;

const VIEWPORTS = [
  { name: "mobile-390", width: 390, height: 844 },
  { name: "desktop-1440", width: 1440, height: 900 },
] as const;

const WCAG_22_AA_TAGS = ["wcag2a", "wcag2aa", "wcag22aa"];

test.beforeAll(() => {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  expect(fs.existsSync(QA_DB_PATH)).toBe(true);
});

test.describe("Phase 3.2.2 – Final public-page acceptance", () => {
  for (const route of FINAL_ACCEPTANCE_ROUTES) {
    test(`${route.path} – mobile/desktop layout and WCAG 2.2 AA`, async ({ page }) => {
      const pageErrors: string[] = [];
      page.on("pageerror", (error) => pageErrors.push(error.message));

      for (const viewport of VIEWPORTS) {
        await page.setViewportSize({
          width: viewport.width,
          height: viewport.height,
        });

        // Register the API observer before navigation so fast local responses are not missed.
        const apiResponsePromise = route.apiPath
          ? page.waitForResponse(
              (response) =>
                new URL(response.url()).pathname === route.apiPath &&
                response.request().method() === "GET"
            )
          : null;

        const navigationResponse = await page.goto(route.path, {
          waitUntil: "load",
        });
        expect(
          navigationResponse?.status(),
          `${route.path} should return a successful document response`
        ).toBe(200);

        const main = page.locator("main#main-content");
        await expect(main).toBeVisible();
       // H1 có thể nằm trong Hero phía trước <main>, vì vậy tìm trên toàn trang.
       await expect(
          page.getByRole("heading", { level: 1, name: route.heading })
         ).toBeVisible();
        await expect(
          page.locator('a.skip-link[href="#main-content"]')
        ).toHaveCount(1);

        if (apiResponsePromise) {
          const apiResponse = await apiResponsePromise;
          expect(
            apiResponse.status(),
            `${route.apiPath} must respond successfully for ${route.path}`
          ).toBe(200);
          // A successful API response must be reflected in the page before evidence is captured.
          if (route.loadingText) {
            await expect(main.getByText(route.loadingText, { exact: true })).toHaveCount(0);
          }
        }

        await page.evaluate(() => document.fonts.ready.then(() => true));
const failedLocalImages = await page.locator("img").evaluateAll(
  async (elements) => {
    const images = elements as HTMLImageElement[];

    const localImages = images.filter((img) => {
      return new URL(img.currentSrc || img.src, location.href).origin ===
        location.origin;
    });

    // Buộc ảnh lazy-load được tải trước khi chụp toàn trang.
    for (const img of localImages) {
      img.loading = "eager";
    }

    await Promise.all(
      localImages.map(async (img) => {
        if (!img.complete) {
          await new Promise<void>((resolve) => {
            const finish = () => resolve();

            img.addEventListener("load", finish, { once: true });
            img.addEventListener("error", finish, { once: true });

            if (img.complete) finish();
          });
        }

        if (img.complete && img.naturalWidth > 0) {
          await img.decode().catch(() => undefined);
        }
      })
    );

    return localImages
      .filter((img) => !img.complete || img.naturalWidth === 0)
      .map((img) => img.currentSrc || img.src);
  }
);

expect(
  failedLocalImages,
  `${route.path} should not contain broken local images`
).toEqual([]);
        const layout = await page.evaluate(() => ({
          innerWidth: window.innerWidth,
          documentScrollWidth: document.documentElement.scrollWidth,
          bodyScrollWidth: document.body.scrollWidth,
        }));
        expect(
          Math.max(layout.documentScrollWidth, layout.bodyScrollWidth),
          `${route.path} overflows horizontally at ${viewport.width}px: ${JSON.stringify(layout)}`
        ).toBeLessThanOrEqual(layout.innerWidth);

        // Save visual evidence before assertions so screenshots remain available when axe finds issues.
        await page.screenshot({
          path: path.join(
            SCREENSHOT_DIR,
            `phase322-${route.slug}-${viewport.name}.png`
          ),
          fullPage: true,
          animations: "disabled",
        });

        const axeResults = await new AxeBuilder({ page })
          .withTags(WCAG_22_AA_TAGS)
          .analyze();
        expect(
          axeResults.violations,
          `${route.path} at ${viewport.width}x${viewport.height}: ${JSON.stringify(
            axeResults.violations,
            null,
            2
          )}`
        ).toEqual([]);
      }

      expect(pageErrors, `${route.path} should not produce uncaught page errors`).toEqual(
        []
      );
    });
  }
});
