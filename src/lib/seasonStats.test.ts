import { describe, expect, it } from "vitest";
import { seasonFixtures, seasonRanking, seasonResults } from "./seasonStats";

const game = { id: 1, status: "Đã kết thúc", match_date: "2026-01-01", team_score: 0, opponent_score: 0 };
const fixtures = [
  game,
  { ...game, id: 2, team_score: 3 },
  { ...game, id: 3, opponent_score: null },
  { ...game, id: 4, match_date: "2025-12-31", opponent_score: 2 },
  { ...game, id: 5, status: "Sắp diễn ra", match_date: "2027-01-01" },
  { ...game, id: 6, status: "Đã hủy" },
];
const entry = { match_id: 1, player_id: 1, attended: 1, paid: 1, amount: 100000 };
const records = fixtures.map(m => ({ ...entry, match_id: m.id }));

describe("Thống kê mùa giải", () => {
  it("chọn năm gần nhất đã thi đấu, bỏ trận hủy và sắp diễn ra", () => {
    const season = seasonFixtures(fixtures);
    expect(season.years).toEqual(["2026", "2025"]);
    expect(season.year).toBe("2026");
    expect(season.games.map(m => m.id)).toEqual([1, 2, 3]);
    expect(seasonFixtures(fixtures, "2025").games.map(m => m.id)).toEqual([4]);
  });

  it("tính hòa 0–0, bỏ tỷ số thiếu nhưng giữ lần ra sân", () => {
    expect(seasonResults(1, seasonFixtures(fixtures, "all").games, records)).toMatchObject({
      wins: 1, draws: 1, losses: 1, matchesPlayed: 4, attendanceRate: 100,
    });
  });

  it("không tính đăng ký hoặc đóng góp khi vắng thành ra sân", () => {
    const entries = [{ ...entry, attended: 0, rsvp_status: "registered" }];
    expect(seasonResults(1, [game], entries)).toMatchObject({ matchesPlayed: 0, draws: 0 });
    expect(seasonRanking([{ id: 1 }], [game], entries, "matchesPlayed")).toEqual([]);
    expect(seasonRanking([{ id: 1 }], [game], entries, "totalPaid")[0].totalPaid).toBe(100000);
  });

  it("đồng hạng theo tiêu chí đã chọn và chỉ cộng tiền đã nộp trong kỳ", () => {
    const players = [{ id: 1 }, { id: 2 }, { id: 3 }];
    const entries = [...records, ...records.map(a => ({ ...a, player_id: 2, paid: 0 })),
      { ...entry, player_id: 3, amount: 400000 }];
    const { games } = seasonFixtures(fixtures);
    expect(seasonRanking(players, games, entries, "matchesPlayed").map(p => p.rank)).toEqual([1, 1, 3]);
    expect(seasonRanking(players, games, entries, "totalPaid").map(p => [p.id, p.totalPaid]))
      .toEqual([[3, 400000], [1, 300000]]);
  });

  it("không suy diễn tỷ lệ khi chưa đá trận nào", () => {
    expect(seasonResults(1, [], records).attendanceRate).toBeNull();
    expect(seasonRanking([{ id: 1 }], [], records, "matchesPlayed")).toEqual([]);
  });
});
