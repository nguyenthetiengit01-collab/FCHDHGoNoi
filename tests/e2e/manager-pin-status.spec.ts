import { test, expect } from "@playwright/test";
import { DatabaseSync } from "node:sqlite";
import { hashPassword } from "../../src/lib/auth";
import { loginQaMember } from "./qaLogin";
import { validateQaPaths } from "./qaPaths";

const api = "/api/manager/pin-status";

test("Guest and player cannot read PIN tracking", async ({ page }) => {
  expect((await page.request.get(api)).status()).toBe(401);
  await loginQaMember(page, "qaplayer2");
  expect((await page.request.get(api)).status()).toBe(403);
  await expect(page.getByText("Theo dõi đổi PIN")).toHaveCount(0);
});

for (const width of [360, 1440]) {
  test("Manager tracks actual PIN changes and resets at " + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 880 });
    await loginQaMember(page, "qamanager");
    const db = new DatabaseSync(validateQaPaths().qaDbPath);
    const original = db.prepare("SELECT id, pin_code, must_change_pin FROM players WHERE username='qaplayer2'").get()!;
    const update = db.prepare("UPDATE players SET pin_code=?, must_change_pin=? WHERE id=?");
    let auditId: number | bigint | undefined;
    try {
      update.run(hashPassword("Synthetic!37"), 1, original.id);
      const response = await page.request.get(api);
      expect(response.status()).toBe(200);
      expect(response.headers()["cache-control"]).toContain("no-store");
      const { members } = await response.json();
      for (const row of members) expect(Object.keys(row).sort()).toEqual(["changedAt","id","state"]);
      if (width < 768) await page.getByRole("navigation", { name: "Điều hướng di động" })
        .getByRole("button", { name: "Thêm", exact: true }).click();
      await page.getByRole("button", { name: /Đội Hình & DS Thi Đấu/i }).first().click();
      await page.getByText("Theo dõi đổi PIN", { exact: true }).click();
      const panel = page.getByRole("region", { name: "Trạng thái đổi PIN" });
      const search = panel.getByRole("searchbox");
      await search.fill("tran van qa hai");
      const item = panel.getByRole("listitem");
      await expect(item).toContainText("Cần đổi PIN");
      expect(await panel.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
      const refresh = panel.getByRole("button", { name: "Làm mới" });
      auditId = db.prepare(`INSERT INTO audit_logs (actor_id,actor_name,actor_role,action,summary)
        SELECT id,full_name,access_role,'change_own_password','QA' FROM players WHERE id=?`).run(original.id).lastInsertRowid;
      update.run(hashPassword("Synthetic!38"), 0, original.id);
      await refresh.click();
      await expect(item).toContainText("Đã đổi PIN");
      await expect(item.locator("time")).toBeVisible();
      await search.fill("#4");
      await panel.getByRole("button", { name: /^Đã đổi PIN/ }).click();
      await expect(item).toHaveCount(1);
      update.run(hashPassword("Synthetic!39"), 1, original.id);
      await refresh.click();
      await expect(panel.getByText("Không có thành viên phù hợp.")).toBeVisible();
      await panel.getByRole("button", { name: /^Cần đổi PIN/ }).click();
      await expect(item).toContainText("Cần đổi PIN");
      await page.route("**" + api, route => route.fulfill({ status: 403 }));
      await refresh.click();
      await expect(panel.getByText(/Cần đăng nhập lại/)).toBeVisible();
      await expect(item).toHaveCount(0);
    } finally {
      if (auditId !== undefined) db.prepare("DELETE FROM audit_logs WHERE id=?").run(auditId);
      update.run(original.pin_code, original.must_change_pin, original.id);
      db.close();
    }
  });
}
