import { expect, test } from "@playwright/test";
import { DatabaseSync } from "node:sqlite";
import { loginQaMember } from "./qaLogin";
import { validateQaPaths } from "./qaPaths";

for (const width of [360, 390, 1440]) {
  test(`Manager retries expense and other income saves after a lost response at ${width}px`, async ({ page, browser, baseURL, request }) => {
    const viewport = { width, height: 900 };
    const db = new DatabaseSync(validateQaPaths().qaDbPath);
    const expense = {
      expense_date: "2026-12-25", category: "Nước uống", description: "Chi nước QA " + width,
      amount: 125000, payer: "Người chi QA", match_id: null,
    };
    const income = {
      income_date: "2026-12-25", contributor: "Ủng hộ QA " + width,
      amount: 275000, fund_type: "Quỹ sinh hoạt", note: "Ghi chú QA",
    };
    const transactions = [
      {
        action: "upsert_expense",
        open: "Ghi Khoản Chi Mới",
        title: "Ghi Khoản Chi Tiêu Mới",
        submit: "Lưu Khoản Chi",
        fields: {
          "Ngày chi": expense.expense_date,
          "Nội dung chi tiết": expense.description,
          "Số tiền (VND)": String(expense.amount),
          "Người chi / Xác nhận": expense.payer,
        },
        payload: expense,
        savedRecord: expense,
        rows: () => db.prepare(
          "SELECT expense_date, category, description, amount, payer, match_id FROM expenses WHERE description = ?"
        ).all(expense.description),
      },
      {
        action: "upsert_other_income",
        open: "Ghi Khoản Thu Khác",
        title: "Thêm Khoản Thu Ngoài / Tài Trợ",
        submit: "Lưu Khoản Thu",
        fields: {
          "Ngày thu": income.income_date,
          "Người ủng hộ / Nguồn thu": income.contributor,
          "Số tiền cộng vào Quỹ Sinh Hoạt (VND)": String(income.amount),
          "Ghi chú / Mục đích": income.note,
        },
        payload: { ...income, sponsor_id: null },
        savedRecord: income,
        rows: () => db.prepare(
          "SELECT income_date, contributor, amount, fund_type, note FROM other_incomes WHERE contributor = ?"
        ).all(income.contributor),
      },
    ];

    let releaseFailure = () => {};
    try {
      await page.setViewportSize(viewport);
      await loginQaMember(page, "qamanager");
      if (width < 768) {
        await page.getByRole("navigation", { name: "Điều hướng di động" })
          .getByRole("button", { name: "Sổ quỹ", exact: true }).click();
      } else {
        await page.getByRole("navigation", { name: "Điều hướng chính" })
          .getByRole("button", { name: "Sổ Quỹ & Chi Tiêu", exact: true }).click();
      }

      for (const transaction of transactions) {
        const isExpense = transaction.action === "upsert_expense";
        if (!isExpense) await page.getByRole("button", { name: /Thu Khác & Quỹ Giải/ }).click();
        await page.getByRole("button", { name: transaction.open, exact: true }).click();
        const dialog = page.getByRole("dialog", { name: transaction.title });
        const fields = Object.entries(transaction.fields);
        for (const [label, value] of fields) {
          await dialog.getByLabel(label).fill(value);
        }
        const category = dialog.getByLabel("Hạng Mục Chi");
        if (isExpense) await category.selectOption(expense.category);

        const requests: Array<{ request_key: string } & Record<string, unknown>> = [];
        const auditCount = () => db.prepare(
          "SELECT count(*) AS count FROM audit_logs WHERE action = ?"
        ).get(transaction.action)?.count;
        const initialAuditCount = Number(auditCount());
        const pendingFailure = new Promise<void>((resolve) => { releaseFailure = resolve; });
        await page.route("**/api/team", async (route) => {
          const request = route.request();
          const body = request.method() === "POST" ? request.postDataJSON() : null;
          if (body?.action === transaction.action) {
            requests.push(body.payload);
            if (requests.length === 1) {
              await pendingFailure;
              await route.fulfill({ status: 503, json: { error: "Lỗi lưu tạm thời (QA)." } });
              return;
            }
            if (requests.length === 2) {
              // Let the real server commit, then discard its successful response.
              const response = await route.fetch();
              if (response.ok()) {
                await route.abort("connectionreset");
              } else {
                await route.fulfill({ response });
              }
              return;
            }
          }
          await route.fallback();
        });

        await dialog.getByRole("button", { name: transaction.submit, exact: true }).click();
        await expect(dialog.getByRole("button", { name: "Đang lưu…" })).toBeDisabled();
        await expect(dialog.getByLabel(fields[0][0])).toBeDisabled();
        await dialog.locator("form").dispatchEvent("submit", { bubbles: true, cancelable: true });
        await page.keyboard.press("Escape");
        await expect(dialog).toBeVisible();

        releaseFailure();
        await expect(dialog.getByRole("alert")).toContainText("Nội dung đã nhập vẫn được giữ");
        for (const [label, value] of fields) {
          await expect(dialog.getByLabel(label)).toHaveValue(value);
        }
        if (isExpense) await expect(category).toHaveValue(expense.category);
        const submitted = { ...transaction.payload, request_key: requests[0]?.request_key };
        expect(submitted.request_key).toMatch(/^[0-9a-f-]{36}$/i);
        expect(requests).toEqual([submitted]);
        expect(transaction.rows()).toEqual([]);

        const retry = dialog.getByRole("button", { name: "Thử lại", exact: true });
        await retry.click();
        await expect.poll(transaction.rows).toEqual([transaction.savedRecord]);
        await expect(dialog.getByRole("alert")).toContainText("Không thể kết nối máy chủ");
        for (const [label, value] of fields) {
          await expect(dialog.getByLabel(label)).toHaveValue(value);
        }
        expect(requests).toEqual([submitted, submitted]);

        await retry.click();
        await expect(dialog).toBeHidden();
        expect(requests).toEqual([submitted, submitted, submitted]);
        expect(transaction.rows()).toEqual([transaction.savedRecord]);

        const conflict = await page.request.post("/api/team", {
          data: { action: transaction.action, payload: { ...submitted, amount: 42 } },
        });
        expect(conflict.status()).toBe(409);
        expect(transaction.rows()).toEqual([transaction.savedRecord]);
        expect(Number(auditCount())).toBe(initialAuditCount + 1);
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        await page.unroute("**/api/team");
      }

      for (const transaction of transactions) {
        const response = await request.post("/api/team", {
          data: { action: transaction.action, payload: transaction.payload },
        });
        expect(response.status()).toBe(401);
        expect(transaction.rows()).toEqual([transaction.savedRecord]);
      }

      const playerContext = await browser.newContext({ baseURL, viewport, serviceWorkers: "block" });
      try {
        const player = await playerContext.newPage();
        await loginQaMember(player, "qaplayer2");
        if (width < 768) {
          await player.getByRole("navigation", { name: "Điều hướng di động" })
            .getByRole("button", { name: "Thêm", exact: true }).click();
        }
        await expect(player.getByRole("button", { name: /Sổ Quỹ & Chi Tiêu|^Sổ quỹ$/i })).toHaveCount(0);
        for (const transaction of transactions) {
          const response = await player.request.post("/api/team", {
            data: { action: transaction.action, payload: transaction.payload },
          });
          expect(response.status()).toBe(403);
          expect(transaction.rows()).toEqual([transaction.savedRecord]);
        }
      } finally {
        await playerContext.close();
      }
    } finally {
      releaseFailure();
      if (!page.isClosed()) await page.unrouteAll({ behavior: "ignoreErrors" });
      db.prepare("DELETE FROM expenses WHERE description = ?").run(expense.description);
      db.prepare("DELETE FROM other_incomes WHERE contributor = ?").run(income.contributor);
      db.close();
    }
  });
}
