import { expect, test } from "@playwright/test";

const defender = "Trần Văn QA Hai";
const striker = "Nguyễn Văn QA Một";

test.use({ reducedMotion: "reduce" });

for (const width of [360, 390, 1440]) {
  test(`guests can find, select and open a player profile at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 1440 ? 900 : 800 });
    await page.goto("/#squad-section");

    const roster = page.getByRole("region", { name: "Tìm và chọn cầu thủ" });
    const search = roster.getByRole("searchbox", { name: "Tìm cầu thủ" });
    const filters = roster.getByRole("group", { name: "Lọc theo vị trí" });
    const detail = page.getByRole("region", { name: "Hồ sơ cầu thủ đang xem" });
    const defenderRow = roster.getByRole("button", { name: `Xem thẻ cầu thủ ${defender}`, exact: true });
    const defenderLink = detail.getByRole("link", { name: `Mở hồ sơ công khai của ${defender}`, exact: true });
    const strikerLink = detail.getByRole("link", { name: `Mở hồ sơ công khai của ${striker}`, exact: true });

    await expect(search).toBeVisible();
    await expect(detail).toBeVisible();
    const rosterBox = (await roster.boundingBox())!;
    const detailBox = (await detail.boundingBox())!;
    if (width === 1440) {
      expect(detailBox.x + detailBox.width).toBeLessThan(rosterBox.x);
      expect(Math.abs(detailBox.y - rosterBox.y)).toBeLessThan(2);
    } else {
      expect(rosterBox.y + rosterBox.height).toBeLessThan(detailBox.y);
      expect(await search.evaluate((input) => input.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);

    await defenderRow.focus();
    await page.keyboard.press("Enter");
    await expect(defenderRow).toHaveAttribute("aria-pressed", "true");
    await expect(defenderLink).toHaveAttribute("href", "/cau-thu/tran-van-qa-hai-4-b");
    await expect(detail.getByText(defender, { exact: true }).first()).toBeVisible();
    await expect(width === 1440 ? defenderRow : defenderLink).toBeFocused();
    if (width !== 1440) await expect(defenderLink).toBeInViewport();

    await search.fill("  nguyen van qa mot ");
    await expect(roster.getByRole("status")).toContainText("1 cầu thủ");
    await expect(defenderRow).toHaveCount(0);
    await expect(strikerLink).toHaveAttribute("href", "/cau-thu/nguyen-van-qa-mot-10-a");
    await expect(defenderLink).toHaveCount(0);

    await search.fill("#4");
    await expect(roster.getByRole("status")).toContainText("1 cầu thủ");
    await expect(defenderLink).toBeVisible();
    await filters.getByRole("button", { name: "Tiền đạo", exact: true }).click();
    await expect(filters.getByRole("button", { name: "Tiền đạo", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(roster.getByText("Không tìm thấy cầu thủ", { exact: true })).toBeVisible();
    await expect(roster.getByRole("status")).toContainText("0 cầu thủ");
    await expect(detail).toHaveCount(0);

    await roster.getByRole("button", { name: "Xóa tìm kiếm" }).click();
    await expect(search).toBeFocused();
    await expect(search).toHaveValue("");
    await expect(strikerLink).toBeVisible();

    await filters.getByRole("button", { name: "Hậu vệ", exact: true }).click();
    await search.fill("4");
    await expect(defenderRow).toBeVisible();
    await expect(defenderLink).toHaveAttribute("href", "/cau-thu/tran-van-qa-hai-4-b");
    await defenderLink.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/cau-thu\/tran-van-qa-hai-4-b$/);
    await expect(page.getByRole("main").getByText(defender, { exact: true }).first()).toBeVisible();
    const stats = page.getByRole("region", { name: "Thành tích theo mùa" });
    await expect(stats.getByRole("combobox")).toHaveValue("2026");
    await expect(stats.getByText("Thắng", { exact: true })).toBeVisible();
    await stats.getByRole("combobox").selectOption("all");
    await expect(stats.getByRole("heading")).toHaveText("Tất cả các năm");
    const teammates = page.getByRole("searchbox", { name: /Tìm đồng đội/ });
    await teammates.fill("nguyen van qa mot");
    const teammate = page.locator('a[href="/cau-thu/nguyen-van-qa-mot-10-a"]');
    await expect(teammate).toBeVisible();
    await teammates.fill("#99999");
    await expect(teammate).toHaveCount(0);
    await teammates.fill("#10");
    await expect(teammate).toBeVisible();
    await expect(page.getByRole("link", { name: "Xem toàn đội" })).toHaveAttribute("href", "/#squad-section");
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  });
}
