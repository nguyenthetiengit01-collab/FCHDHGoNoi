import { expect, test, type Page } from "@playwright/test";
import { DatabaseSync } from "node:sqlite";
import { validateQaPaths } from "./qaPaths";

const firstMatch = "Trận QA Sắp Tới";
const secondMatch = "Trận QA Mở Điểm Danh Thứ Hai";
const secondMatchId = 31;

async function loginPlayer(page: Page) {
  await page.goto("/", { waitUntil: "load" });
  const login = page.getByRole("button", { name: "Đăng nhập", exact: true });
  const username = page.locator("#login-username-field");
  await expect(async () => {
    if (!(await username.isVisible())) await login.click();
    await username.fill("qaplayer2", { timeout: 2000 });
    await page.locator('dialog input[type="password"]').fill("0000", { timeout: 2000 });
  }).toPass();
  await page.locator('dialog button[type="submit"]').click();
  await expect(page.getByRole("button", { name: "Đăng xuất về Trang Khách" })).toBeVisible();
}

for (const viewport of [
  { width: 360, height: 800 },
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
]) {
  test(`the player saves the selected match on either tab and retries a failed RSVP at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const db = new DatabaseSync(validateQaPaths().qaDbPath);
    const firstRsvp = db.prepare("SELECT rsvp_status FROM match_attendances WHERE match_id = 1 AND player_id = 2").get();
    db.prepare(
      `INSERT INTO matches (id, match_number, label, match_date, kickoff_time, venue, opponent, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(secondMatchId, 31, secondMatch, "2026-12-22", "20:15", "Sân QA Thứ Hai", "FC QA", "Sắp diễn ra");

    let releaseFailure = () => {};
    const delayFailure = new Promise<void>((resolve) => { releaseFailure = resolve; });
    const attempts: Array<{ match_id: number; player_id: number; rsvp_status: string }> = [];
    try {
      await loginPlayer(page);
      await page.route("**/api/team", async (route) => {
        const request = route.request();
        const body = request.method() === "POST" ? request.postDataJSON() : null;
        if (body?.action === "set_rsvp") {
          attempts.push(body.payload);
          if (attempts.length === 3) {
            await delayFailure;
            await route.fulfill({ status: 503, json: { error: "Máy chủ QA tạm thời bận." } });
            return;
          }
        }
        await route.fallback();
      });

      const desktop = viewport.width === 1440;
      const nav = page.getByRole("navigation", { name: desktop ? "Điều hướng chính" : "Điều hướng di động" });
      const openSchedule = nav.getByRole("button", { name: desktop ? /Lịch, Thông Báo & Điểm Danh/i : "Điểm danh", exact: !desktop });
      const openPersonal = nav.getByRole("button", { name: desktop ? /Cá Nhân & Đổi Mật Khẩu/i : "Cá nhân", exact: !desktop });
      const card = page.getByRole("region", { name: "Điểm danh trước trận" });
      const picker = card.getByRole("group", { name: "Chọn trận điểm danh" });
      const first = picker.getByRole("button", { name: new RegExp(firstMatch) });
      const second = picker.getByRole("button", { name: new RegExp(secondMatch) });
      const going = card.getByRole("button", { name: "Có mặt", exact: true });
      const absent = card.getByRole("button", { name: "Báo vắng", exact: true });
      const status = card.getByRole("status");

      await expect(second).toHaveAttribute("aria-pressed", "true");
      await first.focus();
      await page.keyboard.press("Enter");
      await expect(first).toHaveAttribute("aria-pressed", "true");
      await expect(card.getByRole("heading", { name: firstMatch, exact: true })).toBeVisible();
      await going.press("Enter");
      await expect(going).toHaveAttribute("aria-pressed", "true");
      await expect(status).toContainText("Đã đăng ký có mặt");

      await openPersonal.press("Enter");
      await expect(first).toHaveAttribute("aria-pressed", "true");
      await expect(going).toHaveAttribute("aria-pressed", "true");
      await second.press("Enter");
      await expect(second).toHaveAttribute("aria-pressed", "true");
      await expect(card.getByRole("heading", { name: secondMatch, exact: true })).toBeVisible();
      await expect(card.getByText("20:15", { exact: false })).toBeVisible();
      await expect(card.getByText("Sân QA Thứ Hai", { exact: true })).toBeVisible();
      await expect(status).toContainText("Chưa phản hồi");
      await going.press("Enter");
      await expect(going).toHaveAttribute("aria-pressed", "true");

      await absent.focus();
      await page.keyboard.press("Enter");
      await expect(status).toContainText("Đang lưu");
      await expect(absent).toHaveAttribute("aria-disabled", "true");
      await expect(first).toHaveAttribute("aria-disabled", "true");
      await expect(going).toHaveAttribute("aria-pressed", "true");
      releaseFailure();
      await expect(card.getByRole("alert")).toHaveText("Máy chủ QA tạm thời bận.");
      await expect(going).toHaveAttribute("aria-pressed", "true");
      await expect(absent).toHaveAttribute("aria-pressed", "false");

      await openSchedule.press("Enter");
      await expect(second).toHaveAttribute("aria-pressed", "true");
      await expect(card.getByRole("alert")).toBeVisible();
      const retry = card.getByRole("button", { name: "Thử lại", exact: true });
      await retry.focus();
      await page.keyboard.press("Enter");
      await expect(absent).toHaveAttribute("aria-pressed", "true");
      await expect(absent).toBeFocused();
      await expect(status).toContainText("Đã báo vắng");
      await expect(card.getByRole("alert")).toHaveCount(0);

      await first.press("Enter");
      await expect(going).toHaveAttribute("aria-pressed", "true");
      await openPersonal.press("Enter");
      await expect(first).toHaveAttribute("aria-pressed", "true");
      await expect(status).toContainText("Đã đăng ký có mặt");
      await second.press("Enter");
      await expect(status).toContainText("Đã báo vắng");
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
      if (!desktop) {
        for (const control of [second, going, absent]) {
          expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        }
      }
      expect(attempts).toEqual([
        { match_id: 1, player_id: 2, rsvp_status: "registered" },
        { match_id: secondMatchId, player_id: 2, rsvp_status: "registered" },
        { match_id: secondMatchId, player_id: 2, rsvp_status: "absent_notice" },
        { match_id: secondMatchId, player_id: 2, rsvp_status: "absent_notice" },
      ]);
      expect(db.prepare(
        "SELECT match_id, rsvp_status FROM match_attendances WHERE player_id = 2 AND match_id IN (1, ?) ORDER BY match_id"
      ).all(secondMatchId)).toEqual([
        { match_id: 1, rsvp_status: "registered" },
        { match_id: secondMatchId, rsvp_status: "absent_notice" },
      ]);
    } finally {
      releaseFailure();
      db.prepare("DELETE FROM match_attendances WHERE match_id = ?").run(secondMatchId);
      db.prepare("DELETE FROM matches WHERE id = ?").run(secondMatchId);
      if (firstRsvp) {
        db.prepare("UPDATE match_attendances SET rsvp_status = ? WHERE match_id = 1 AND player_id = 2")
          .run(firstRsvp.rsvp_status);
      } else {
        db.prepare("DELETE FROM match_attendances WHERE match_id = 1 AND player_id = 2").run();
      }
      db.close();
    }
  });
}
