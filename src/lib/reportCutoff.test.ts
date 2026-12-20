import { expect, it } from "vitest";
import { buildPublicFinancialReport } from "./publicFinancialReport";

it("uses paid matches in the selected period, ignoring fixtures and future dates", () => {
  const data = {
    settings: { team_name: "FC", tournament_fund_reserve: 0 },
    matches: ["2026-11-20","2026-12-12","2026-12-15","2026-12-23"].map((match_date,id)=>({id,match_date})),
    attendances: [0,1,3].map(match_id=>({match_id, paid: 1, attended: 1, amount: 50})),
    expenses: [], otherIncomes: [],
  };
  const cutoff = (month: string) => buildPublicFinancialReport(data, {month,now:new Date("2026-12-11T17:30:00Z")}).latestActivityDate;
  expect(cutoff("all")).toBe("2026-12-12");
  expect(cutoff("2026-11")).toBe("2026-11-20");
  expect(cutoff("2026-10")).toBeNull();
});
