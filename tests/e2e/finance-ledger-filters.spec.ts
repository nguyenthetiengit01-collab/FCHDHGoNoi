import { expect, test } from "@playwright/test";
import { DatabaseSync } from "node:sqlite";
import { formatVND } from "../../src/lib/format";
import { loginQaMember } from "./qaLogin";
import { validateQaPaths } from "./qaPaths";

const january = { from: "2090-01-01", to: "2090-01-31" };
const february = { from: "2090-02-01", to: "2090-02-28" };

for (const width of [360, 390, 1440]) {
  test(`Manager filters each ledger independently and sees the matching total at ${width}px`, async ({ page }) => {
    const db = new DatabaseSync(validateQaPaths().qaDbPath);
    const expenseIds: Array<number | bigint> = [];
    const incomeIds: Array<number | bigint> = [];
    const prefix = "Đối soát QA " + width;
    const water = prefix + " nước tháng 1";
    const field = prefix + " sân tháng 1";
    const equipment = prefix + " áo tháng 2";
    const januaryIncome = prefix + " thu tháng 1";
    const februaryIncome = prefix + " thu tháng 2";
    const februaryNote = prefix + " ghi chú giải tháng 2";

    try {
      const expenseInsert = db.prepare(
        "INSERT INTO expenses (expense_date, category, description, amount, payer) VALUES (?, ?, ?, ?, 'QA')"
      );
      expenseIds.push(expenseInsert.run(january.from, "Nước uống", water, 125000).lastInsertRowid);
      expenseIds.push(expenseInsert.run(january.to, "Tiền sân", field, 275000).lastInsertRowid);
      expenseIds.push(expenseInsert.run(february.from, "Áo đấu/Phụ kiện", equipment, 450000).lastInsertRowid);

      const incomeInsert = db.prepare(
        "INSERT INTO other_incomes (income_date, contributor, amount, fund_type, note) VALUES (?, ?, ?, ?, 'QA')"
      );
      incomeIds.push(incomeInsert.run(january.to, januaryIncome, 190000, "Quỹ sinh hoạt").lastInsertRowid);
      incomeIds.push(incomeInsert.run(february.from, februaryIncome, 220000, "Quỹ sinh hoạt").lastInsertRowid);
      incomeIds.push(incomeInsert.run(february.to, februaryNote, 0, "Ghi chú Quỹ giải").lastInsertRowid);

      const allExpenses = db.prepare("SELECT count(*) AS count, sum(amount) AS total FROM expenses").get()!;
      const allIncomes = db.prepare("SELECT count(*) AS count, sum(amount) AS total FROM other_incomes").get()!;
      const margin = db.prepare("SELECT tournament_fund_reserve FROM team_settings WHERE id = 1").get()!;

      await page.setViewportSize({ width, height: 900 });
      await loginQaMember(page, "qamanager");
      const mobile = width < 768;
      await page.getByRole("navigation", { name: mobile ? "Điều hướng di động" : "Điều hướng chính" })
        .getByRole("button", { name: mobile ? "Sổ quỹ" : "Sổ Quỹ & Chi Tiêu", exact: true }).click();

      const breakdown = page.locator("details").filter({ hasText: "Phân tích nguồn thu và các khoản chi" });
      await expect(breakdown).toHaveJSProperty("open", false);
      await breakdown.locator("summary").click();
      await expect(breakdown).toHaveJSProperty("open", true);
      await breakdown.locator("summary").click();
      const expensesTab = page.getByRole("button", { name: /^Sổ Chi Tiêu/ });
      const incomesTab = page.getByRole("button", { name: /^Thu Khác & Quỹ Giải/ });
      const expenseList = mobile
        ? page.getByLabel("Sổ chi tiêu quỹ đội bóng (di động)", { exact: true })
        : page.getByRole("region", { name: "Sổ chi tiêu quỹ đội bóng", exact: true });
      const incomeList = mobile
        ? page.getByLabel("Bảng các khoản thu ngoài và tài trợ (di động)", { exact: true })
        : page.getByRole("region", { name: "Bảng các khoản thu ngoài và tài trợ", exact: true });
      const fromDate = page.getByLabel("Từ ngày", { exact: true });
      const toDate = page.getByLabel("Đến ngày", { exact: true });
      const expenseSearch = page.getByRole("searchbox", { name: "Tìm khoản chi" });
      const incomeSearch = page.getByRole("searchbox", { name: "Tìm khoản thu khác" });
      const fundType = page.getByRole("combobox", { name: "Lọc theo loại quỹ" });
      const clear = page.getByRole("button", { name: "Xoá bộ lọc", exact: true });
      const summary = page.getByRole("status").filter({ hasText: "Tổng theo danh sách" });

      const expectSummary = async (count: number, kind: "chi" | "thu", total: number) => {
        await expect(summary).toContainText(count + " khoản " + kind);
        await expect(summary).toContainText("Tổng theo danh sách " + formatVND(total));
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
      };

      await expectSummary(Number(allExpenses.count), "chi", Number(allExpenses.total));
      await fromDate.fill(january.from);
      await toDate.fill(january.to);
      await expectSummary(2, "chi", 400000);
      await expect(expenseList.getByText(water, { exact: true })).toBeVisible();
      await expect(expenseList.getByText(field, { exact: true })).toBeVisible();
      await expect(expenseList.getByText(equipment, { exact: true })).toHaveCount(0);

      const waterFilter = page.getByRole("button", { name: "Nước uống", exact: true });
      await waterFilter.click();
      await expect(waterFilter).toHaveAttribute("aria-pressed", "true");
      await expectSummary(1, "chi", 125000);
      await expect(expenseList.getByText(field, { exact: true })).toHaveCount(0);

      await incomesTab.click();
      await expect(incomesTab).toHaveAttribute("aria-pressed", "true");
      await expect(fromDate).toHaveValue("");
      await expect(toDate).toHaveValue("");
      await expectSummary(Number(allIncomes.count), "thu", Number(allIncomes.total));
      await fromDate.fill(february.from);
      await toDate.fill(february.to);
      await expectSummary(2, "thu", 220000);
      await expect(incomeList.getByText(januaryIncome, { exact: true })).toHaveCount(0);
      await expect(incomeList.getByText(februaryIncome, { exact: true })).toBeVisible();
      await expect(incomeList.getByText(februaryNote, { exact: true })).toBeVisible();

      await fundType.selectOption("Ghi chú Quỹ giải");
      await expectSummary(1, "thu", 0);
      await expect(incomeList.getByText(februaryNote, { exact: true })).toBeVisible();
      await expect(incomeList.getByText(februaryIncome, { exact: true })).toHaveCount(0);
      await expect(page.getByText("Còn lại: " + formatVND(Number(margin.tournament_fund_reserve)), { exact: true })).toBeVisible();
      await incomeSearch.fill("không có khoản thu QA này");
      await expectSummary(0, "thu", 0);
      await expect(incomeList.getByText("Không tìm thấy khoản thu phù hợp")).toBeVisible();

      await expensesTab.click();
      await expect(fromDate).toHaveValue(january.from);
      await expect(toDate).toHaveValue(january.to);
      await expect(waterFilter).toHaveAttribute("aria-pressed", "true");
      await expectSummary(1, "chi", 125000);
      await expenseSearch.fill("không có khoản chi QA này");
      await expectSummary(0, "chi", 0);
      await expect(expenseList.getByText("Không tìm thấy khoản chi nào")).toBeVisible();
      await clear.click();
      await expect(expenseSearch).toHaveValue("");
      await expect(fromDate).toHaveValue("");
      await expect(toDate).toHaveValue("");
      await expect(waterFilter).toHaveAttribute("aria-pressed", "false");
      await expectSummary(Number(allExpenses.count), "chi", Number(allExpenses.total));
      await expect(expenseList.getByText(equipment, { exact: true })).toBeVisible();

      await incomesTab.click();
      await expect(fromDate).toHaveValue(february.from);
      await expect(toDate).toHaveValue(february.to);
      await expect(fundType).toHaveValue("Ghi chú Quỹ giải");
      await expect(incomeSearch).toHaveValue("không có khoản thu QA này");
      await expectSummary(0, "thu", 0);
      await clear.click();
      await expect(fromDate).toHaveValue("");
      await expect(toDate).toHaveValue("");
      await expect(fundType).toHaveValue("");
      await expect(incomeSearch).toHaveValue("");
      await expectSummary(Number(allIncomes.count), "thu", Number(allIncomes.total));
      await expect(incomeList.getByText(januaryIncome, { exact: true })).toBeVisible();
    } finally {
      for (const id of expenseIds) db.prepare("DELETE FROM expenses WHERE id = ?").run(id);
      for (const id of incomeIds) db.prepare("DELETE FROM other_incomes WHERE id = ?").run(id);
      db.close();
    }
  });
}
