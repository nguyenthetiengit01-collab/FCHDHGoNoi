import { TEAM_PHOTOS } from "../../src/components/guest/shared";
import { test, expect } from "@playwright/test";
import { loginQaMember } from "./qaLogin";

test("Home navigation, slideshow and responsive menu", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.getByRole("button", { name: "Ảnh bìa tiếp theo" }).click();
  await expect(page.getByRole("button", { name: "Phát ảnh bìa" })).toBeVisible();
  const menu = page.getByRole("button", {name: "Mở menu điều hướng"});
  await menu.click();
  const drawer = page.getByRole("dialog", {name: /Danh mục trang chủ/i});
  await expect(drawer.getByRole("link", {name: "Dòng thời gian"})).toHaveAttribute("href", "/hoat-dong#ky-niem");
  await drawer.getByRole("button", {name: /Lịch đấu/}).click();
  await expect(drawer).toBeHidden();
  await expect(page.locator("#fixtures-section")).toBeInViewport();
  await menu.click();
  await expect(drawer.getByRole("button", {name: /Lịch đấu/})).toHaveAttribute("aria-current", "location");
  await page.setViewportSize({width: 1280, height: 850});
  await expect(drawer).toHaveCount(0);
  const nav = page.getByRole("navigation", {name: "Điều hướng trang khách"});
  await nav.getByRole("button", {name: "Hoạt động"}).click();
  await expect(page.locator("#activities")).toBeInViewport();
  await expect(nav.getByRole("button", {name: "Hoạt động"})).toHaveAttribute("aria-current", "location");
  expect(await page.locator("header").evaluate(el => el.scrollWidth <= el.clientWidth)).toBeTruthy();
});

test("Home defers extra photos and opens on-demand dialogs", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  const secondPhoto = (url: URL) => (url.searchParams.get("url") ?? url.pathname) === TEAM_PHOTOS[1].src;
  await page.route(secondPhoto, async route => {
    await waiting;
    await route.continue();
  });
  const hero = page.locator("#banner-hero");
  await expect(hero.getByRole("button", { name: "Phát ảnh bìa" })).toBeVisible();
  await expect(hero.locator("img")).toHaveCount(1);
  const requested = page.waitForRequest(req => secondPhoto(new URL(req.url())), { timeout: 8000 });
  await hero.getByRole("button", { name: "Ảnh bìa tiếp theo" }).click();
  await requested;
  await expect(hero.locator("img").first()).toHaveAttribute("aria-hidden", "false");
  release();
  await expect(hero.locator("img").nth(1)).toHaveAttribute("aria-hidden", "false");
  await expect(page.getByRole("button", { name: /Tải Ảnh (Đội Hình|Điểm Danh)/i })).toHaveCount(0);
  await page.locator("#gallery").getByRole("button", { name: /^Phóng to ảnh/ }).first().click();
  await expect(page.getByLabel("Xem ảnh phóng to")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByLabel("Xem ảnh phóng to")).toBeHidden();
});

test("manager can still open the attendance poster after signing in", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await loginQaMember(page, "qamanager");
  await page.getByRole("navigation", { name: "Điều hướng di động" })
    .getByRole("button", { name: "Điểm danh" }).press("Enter");
  await page.getByRole("button", { name: /Tải Ảnh Điểm Danh/i }).first().click();
  const close = page.getByRole("button", { name: "Đóng bảng điểm danh" });
  await close.click();
  await expect(close).toBeHidden();
});
