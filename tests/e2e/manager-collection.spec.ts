import { expect, test } from "@playwright/test";
import { DatabaseSync } from "node:sqlite";
import { getDraftStorageKey } from "../../src/lib/collectionDraft";
import { loginQaMember } from "./qaLogin";
import { validateQaPaths } from "./qaPaths";

const firstMatch = { id: 34, label: "Trận QA Thu Tiền 1", date: "2026-12-25" };
const secondMatch = { id: 35, label: "Trận QA Thu Tiền 2", date: "2026-12-26" };
const teammate = "Nguyễn Văn QA Một";
const playerName = "Trần Văn QA Hai";

interface FeeBatch {
  match_id: number;
  collected_by: string;
  items: Array<{
    player_id: number;
    attended: number;
    paid: number;
    amount: number;
    walk_in: number;
    remove: boolean;
  }>;
}

for (const width of [360, 390, 1440]) {
  test(`Manager opens the selected match and retries a failed collection at ${width}px`, async ({ page, browser, baseURL }) => {
    const db = new DatabaseSync(validateQaPaths().qaDbPath);
    const viewport = { width, height: 900 };
    let releaseFailure = () => {};
    const delayFailure = new Promise<void>((resolve) => { releaseFailure = resolve; });
    const playerContext = await browser.newContext({ baseURL, viewport, serviceWorkers: "block" });
    try {
      const insertMatch = db.prepare(
        `INSERT INTO matches (id, match_number, label, match_date, kickoff_time, venue, opponent, status, fee_per_player)
         VALUES (?, ?, ?, ?, '19:00', 'Sân QA Thu Tiền', 'FC QA', 'Sắp diễn ra', 100000)`
      );
      for (const match of [firstMatch, secondMatch]) {
        insertMatch.run(match.id, match.id, match.label, match.date);
      }
      const insertAttendance = db.prepare(
        `INSERT INTO match_attendances (match_id, player_id, rsvp_status, attended, paid, amount)
         VALUES (?, ?, ?, ?, ?, ?)`
      );
      insertAttendance.run(firstMatch.id, 1, "registered", 0, 0, 0);
      insertAttendance.run(firstMatch.id, 2, "absent_notice", 1, 0, 0);
      insertAttendance.run(secondMatch.id, 1, "registered", 1, 1, 140000);

      await page.setViewportSize(viewport);
      await loginQaMember(page, "qamanager");
      const isMobile = width < 768;
      const navigation = page.getByRole("navigation", { name: isMobile ? "Điều hướng di động" : "Điều hướng chính" });
      await navigation.getByRole("button", { name: isMobile ? "Điểm danh" : /Lịch.*Điểm Danh/i }).press("Enter");
      const picker = page.getByRole("group", { name: "Chọn trận điểm danh" });
      const matchButton = (match: typeof firstMatch) => picker.getByRole("button", { name: new RegExp(match.label) });
      await expect(matchButton(secondMatch)).toHaveAttribute("aria-pressed", "true");
      await matchButton(firstMatch).press("Enter");
      await expect(matchButton(firstMatch)).toHaveAttribute("aria-pressed", "true");
      await page.getByRole("button", { name: /Sang Mục Thu Tiền Trận/ }).press("Enter");

      const chooser = page.getByLabel("Chọn Trận Đấu Cần Thu");
      const teammateRow = page.getByRole("group", { name: teammate, exact: true });
      const playerRow = page.getByRole("group", { name: playerName, exact: true });
      const amountInput = teammateRow.getByRole("textbox", { name: "Số tiền thu của " + teammate });
      const paid = teammateRow.getByRole("button", { name: "Đánh dấu đã nộp của " + teammate });
      const attended = teammateRow.getByRole("button", { name: "Xác nhận ra sân của " + teammate });
      const footer = page.getByRole("region", { name: "Lưu phiếu thu", exact: true });
      const draftKey = getDraftStorageKey(firstMatch.id);

      await expect(chooser).toHaveValue(String(firstMatch.id));
      await expect(page.getByRole("heading", { name: "Thu Tiền Trận Nhanh — " + firstMatch.label })).toBeVisible();
      await expect(teammateRow.getByText("RSVP: Có mặt", { exact: true })).toBeVisible();
      await expect(teammateRow.getByText("Chưa ghi nhận ra sân", { exact: true })).toBeVisible();
      await expect(teammateRow.getByText("Chưa nộp", { exact: true })).toBeVisible();
      await expect(playerRow.getByText("RSVP: Báo vắng", { exact: true })).toBeVisible();
      await expect(playerRow.getByText("Đã ra sân", { exact: true })).toBeVisible();
      await expect(playerRow.getByText("Chưa nộp", { exact: true })).toBeVisible();

      const progress = page.getByRole("progressbar", { name: "Tỷ lệ người đã nộp tiền trận" });
      await expect(progress).toHaveAttribute("value", "0");
      const search = page.getByRole("searchbox", { name: "Tìm cầu thủ trong phiếu thu" });
      await search.fill("nguyen van qa mot");
      await expect(teammateRow).toBeVisible();
      await expect(playerRow).toHaveCount(0);
      await search.clear();
      await paid.press("Enter");
      await expect(progress).toHaveAttribute("value", "1");
      await amountInput.fill("125000");
      await expect(paid).toHaveAttribute("aria-pressed", "true");
      await expect(attended).toHaveAttribute("aria-pressed", "false");
      await expect(footer.getByRole("status")).toContainText("1 thay đổi chưa lưu");
      await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), draftKey)).toContain("125000");

      const attempts: FeeBatch[] = [];
      await page.route("**/api/team", async (route) => {
        const request = route.request();
        const mutation = request.method() === "POST" ? request.postDataJSON() : null;
        if (mutation?.action === "collect_match_fees_batch") {
          attempts.push(mutation.payload);
          if (attempts.length === 1) {
            await delayFailure;
            await route.fulfill({ status: 503, json: { error: "Máy chủ QA tạm thời không lưu được phiếu thu." } });
            return;
          }
        }
        await route.fallback();
      });

      await footer.getByRole("button", { name: "Lưu phiếu thu (1)", exact: true }).click();
      await expect(footer.getByRole("button", { name: "Đang lưu phiếu thu…" })).toBeDisabled();
      await expect(chooser).toBeDisabled();
      await expect(amountInput).toBeDisabled();
      releaseFailure();
      await expect(footer.getByRole("alert")).toContainText("Bản nháp vẫn được giữ");
      await expect(footer.getByRole("status")).toContainText("1 thay đổi chưa lưu");
      await expect(amountInput).toHaveValue("125000");
      await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), draftKey)).toContain("125000");
      const readSaved = db.prepare(
        "SELECT rsvp_status, attended, paid, amount FROM match_attendances WHERE match_id = ? AND player_id = 1"
      );
      expect(readSaved.get(firstMatch.id)).toMatchObject({ rsvp_status: "registered", attended: 0, paid: 0, amount: 0 });

      await footer.getByRole("button", { name: "Thử lại lưu phiếu thu", exact: true }).click();
      await expect(footer.getByRole("alert")).toHaveCount(0);
      await expect(footer.getByRole("status")).toContainText("Đã đồng bộ với máy chủ");
      await expect(footer.getByRole("button", { name: "Phiếu thu đã lưu", exact: true })).toBeDisabled();
      await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), draftKey)).toBeNull();
      expect(attempts).toHaveLength(2);
      for (const attempt of attempts) {
        expect(attempt.match_id).toBe(firstMatch.id);
        expect(attempt.items).toEqual([{ player_id: 1, attended: 0, paid: 1, amount: 125000, walk_in: 0, remove: false }]);
      }
      expect(readSaved.get(firstMatch.id)).toMatchObject({ rsvp_status: "registered", attended: 0, paid: 1, amount: 125000 });
      expect(readSaved.get(secondMatch.id)).toMatchObject({ rsvp_status: "registered", attended: 1, paid: 1, amount: 140000 });
      await chooser.selectOption(String(secondMatch.id));
      await expect(page.getByRole("heading", { name: "Thu Tiền Trận Nhanh — " + secondMatch.label })).toBeVisible();
      await expect(amountInput).toHaveValue("140000");
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);

      const player = await playerContext.newPage();
      await loginQaMember(player, "qaplayer2");
      await expect(player.getByRole("button", { name: /Sang Mục Thu Tiền Trận|Thu Tiền & Chi Sân/ })).toHaveCount(0);
      await expect(player.getByRole("button", { name: "Thu tiền", exact: true })).toHaveCount(0);
      const forbidden = await player.request.post("/api/team", {
        data: {
          action: "collect_match_fees_batch",
          payload: {
            match_id: secondMatch.id,
            items: [{ player_id: 2, attended: 1, paid: 1, amount: 100000, walk_in: 0 }],
          },
        },
      });
      expect(forbidden.status()).toBe(403);
      expect(db.prepare("SELECT 1 FROM match_attendances WHERE match_id = ? AND player_id = 2").get(secondMatch.id)).toBeUndefined();
    } finally {
      releaseFailure();
      await playerContext.close();
      db.prepare("DELETE FROM match_attendances WHERE match_id IN (?, ?)").run(firstMatch.id, secondMatch.id);
      db.prepare("DELETE FROM matches WHERE id IN (?, ?)").run(firstMatch.id, secondMatch.id);
      db.close();
    }
  });
}
