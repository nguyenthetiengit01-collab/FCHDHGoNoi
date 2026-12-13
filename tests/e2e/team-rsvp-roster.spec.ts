import { expect, test, type Page } from "@playwright/test";
import { DatabaseSync } from "node:sqlite";
import { validateQaPaths } from "./qaPaths";

const firstMatch = "Trận QA Sắp Tới";
const secondMatch = "Trận QA Điểm Danh Cả Đội";
const secondMatchId = 32;
const teammate = "Nguyễn Văn QA Một";
const ownName = "Trần Văn QA Hai";
const failureMessage = "QA tạm thời không lưu được phản hồi.";

interface RsvpPayload {
  match_id: number;
  player_id: number;
  rsvp_status: string;
}

async function openRoster(page: Page, username: string, width: number) {
  await page.goto("/", { waitUntil: "load" });
  const login = page.getByRole("button", { name: "Đăng nhập", exact: true });
  const usernameInput = page.locator("#login-username-field");
  await expect(async () => {
    if (!(await usernameInput.isVisible())) await login.click();
    await usernameInput.fill(username, { timeout: 2000 });
    await page.locator('dialog input[type="password"]').fill("0000", { timeout: 2000 });
  }).toPass();
  await page.locator('dialog button[type="submit"]').click();
  await expect(page.getByRole("button", { name: "Đăng xuất về Trang Khách" })).toBeVisible();

  if (width === 1440) {
    await page.getByRole("navigation", { name: "Điều hướng chính" })
      .getByRole("button", { name: /Lịch.*Điểm Danh/i }).press("Enter");
  } else {
    await page.getByRole("navigation", { name: "Điều hướng di động" })
      .getByRole("button", { name: "Điểm danh", exact: true }).press("Enter");
  }
  const showRoster = page.getByRole("button", { name: /Xem DS Đội/ });
  const rosterHeading = page.getByRole("heading", { name: "Điểm danh cả đội · " + secondMatch, exact: true });
  await expect(showRoster.or(rosterHeading)).toBeVisible();
  if (await showRoster.isVisible()) await showRoster.press("Enter");
  await expect(rosterHeading).toBeVisible();
}

for (const viewport of [
  { width: 360, height: 800 },
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
]) {
  test("team RSVP search, two matches, role permissions and failed-save retry at " + viewport.width + "px", async ({ browser, baseURL }) => {
    const db = new DatabaseSync(validateQaPaths().qaDbPath);
    const playerContext = await browser.newContext({ baseURL, viewport, serviceWorkers: "block" });
    const managerContext = await browser.newContext({ baseURL, viewport, serviceWorkers: "block" });
    let releaseFailure = () => {};
    const delayFailure = new Promise<void>((resolve) => { releaseFailure = resolve; });
    try {
      db.prepare(
        `INSERT INTO matches (id, match_number, label, match_date, kickoff_time, venue, opponent, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(secondMatchId, 32, secondMatch, "2026-12-23", "20:15", "Sân QA Điểm Danh", "FC QA", "Sắp diễn ra");
      db.prepare(
        "INSERT INTO match_attendances (match_id, player_id, rsvp_status) VALUES (?, 1, 'registered')"
      ).run(secondMatchId);

      const player = await playerContext.newPage();
      await openRoster(player, "qaplayer2", viewport.width);
      const playerRoster = player.getByRole("list", { name: "Danh sách điểm danh cả đội" });
      const playerRow = playerRoster.getByRole("listitem", { name: ownName });
      const teammateRow = playerRoster.getByRole("listitem", { name: teammate });
      await expect(teammateRow.getByText("Đã đăng ký có mặt", { exact: true })).toBeVisible();
      await expect(teammateRow.getByRole("button")).toHaveCount(0);
      await expect(playerRow.getByRole("button", { name: "Điểm danh Có mặt cho " + ownName })).toBeEnabled();
      const forbidden = await player.request.post("/api/team", {
        data: {
          action: "set_rsvp",
          payload: { match_id: secondMatchId, player_id: 1, rsvp_status: "absent_notice" },
        },
      });
      expect(forbidden.status()).toBe(403);

      await playerRow.getByRole("button", { name: "Báo vắng cho " + ownName }).press("Enter");
      await expect(playerRow.getByRole("status")).toContainText("Đã báo vắng");
      expect(await player.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);

      const manager = await managerContext.newPage();
      await openRoster(manager, "qamanager", viewport.width);
      const roster = manager.getByRole("list", { name: "Danh sách điểm danh cả đội" });
      const row = roster.getByRole("listitem", { name: teammate });
      const ownPlayerRow = roster.getByRole("listitem", { name: ownName });
      const search = manager.getByRole("searchbox", { name: "Tìm cầu thủ trong danh sách điểm danh" });
      const filters = manager.getByRole("group", { name: "Lọc theo trạng thái điểm danh" });
      const registered = filters.getByRole("button", { name: /^Có mặt \(/ });
      const absentFilter = filters.getByRole("button", { name: /^Báo vắng \(/ });
      const pending = filters.getByRole("button", { name: /^Chưa phản hồi \(/ });
      const all = filters.getByRole("button", { name: /^Tất cả \(/ });
      const matchPicker = manager.getByRole("group", { name: "Chọn trận điểm danh" });
      const first = matchPicker.getByRole("button", { name: new RegExp(firstMatch) });
      const second = matchPicker.getByRole("button", { name: new RegExp(secondMatch) });
      const going = row.getByRole("button", { name: "Điểm danh Có mặt cho " + teammate });
      const absent = row.getByRole("button", { name: "Báo vắng cho " + teammate });

      for (const query of ["Nguyễn Văn QA Một", "nguyen van qa mot", "qa mot", "10"]) {
        await search.fill(query);
        await expect(row).toBeVisible();
        await expect(ownPlayerRow).toHaveCount(0);
      }
      await search.fill("");
      await registered.press("Enter");
      await expect(registered).toHaveAttribute("aria-pressed", "true");
      await expect(row).toBeVisible();
      await expect(ownPlayerRow).toHaveCount(0);
      await absentFilter.press("Enter");
      await expect(ownPlayerRow).toBeVisible();
      await expect(row).toHaveCount(0);
      await pending.press("Enter");
      await expect(row).toHaveCount(0);
      await expect(ownPlayerRow).toHaveCount(0);
      await first.press("Enter");
      await expect(first).toHaveAttribute("aria-pressed", "true");
      await expect(pending).toHaveAttribute("aria-pressed", "true");
      await expect(row).toBeVisible();
      await expect(row.getByRole("status")).toContainText("Chưa phản hồi");
      await second.press("Enter");
      await expect(row).toHaveCount(0);
      await all.press("Enter");
      await expect(going).toHaveAttribute("aria-pressed", "true");

      const attempts: RsvpPayload[] = [];
      await manager.route("**/api/team", async (route) => {
        const request = route.request();
        const body = request.method() === "POST" ? request.postDataJSON() : null;
        if (body?.action === "set_rsvp") {
          attempts.push(body.payload);
          if (attempts.length === 1) {
            await delayFailure;
            await route.fulfill({ status: 503, json: { error: failureMessage } });
            return;
          }
        }
        await route.fallback();
      });

      await absent.press("Enter");
      await expect(row.getByRole("status")).toContainText("Đang lưu");
      await expect(going).toHaveAttribute("aria-pressed", "true");
      await expect(absent).toHaveAttribute("aria-disabled", "true");
      await absent.press("Enter");
      releaseFailure();
      await expect(row.getByRole("alert")).toHaveText(failureMessage);
      await expect(ownPlayerRow.getByRole("alert")).toHaveCount(0);
      await expect(going).toHaveAttribute("aria-pressed", "true");

      await first.press("Enter");
      await expect(row.getByRole("alert")).toHaveCount(0);
      await expect(row.getByRole("status")).toContainText("Chưa phản hồi");
      await second.press("Enter");
      const retry = row.getByRole("button", { name: "Thử lại", exact: true });
      await expect(retry).toBeVisible();
      if (viewport.width < 768) {
        for (const control of [search, registered, going, absent, retry]) {
          expect((await control.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        }
      }
      expect(await manager.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
      await retry.press("Enter");
      await expect(absent).toBeFocused();
      await expect(absent).toHaveAttribute("aria-pressed", "true");
      await expect(row.getByRole("status")).toContainText("Đã báo vắng");
      await expect(row.getByRole("alert")).toHaveCount(0);
      await absentFilter.press("Enter");
      await expect(row).toBeVisible();
      await expect(ownPlayerRow).toBeVisible();
      expect(attempts).toEqual([
        { match_id: secondMatchId, player_id: 1, rsvp_status: "absent_notice" },
        { match_id: secondMatchId, player_id: 1, rsvp_status: "absent_notice" },
      ]);
      expect(db.prepare(
        "SELECT player_id, rsvp_status FROM match_attendances WHERE match_id = ? ORDER BY player_id"
      ).all(secondMatchId)).toEqual([
        { player_id: 1, rsvp_status: "absent_notice" },
        { player_id: 2, rsvp_status: "absent_notice" },
      ]);
    } finally {
      releaseFailure();
      await Promise.all([playerContext.close(), managerContext.close()]);
      db.prepare("DELETE FROM match_attendances WHERE match_id = ?").run(secondMatchId);
      db.prepare("DELETE FROM matches WHERE id = ?").run(secondMatchId);
      db.close();
    }
  });
}
