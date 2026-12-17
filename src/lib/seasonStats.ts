import type { MatchAttendance, MatchRecord } from "@/types/app";
import { calculatePlayerAttendanceStats, isCompletedMatch } from "./teamStatistics";

type Fixture = Pick<MatchRecord, "id" | "match_date" | "status" | "team_score" | "opponent_score">;
type Entry = Pick<MatchAttendance, "match_id" | "player_id" | "attended" | "paid" | "amount">;

export function seasonFixtures(matches: readonly Fixture[], selected?: string) {
  const completed = matches.filter(isCompletedMatch);
  const years = [...new Set(completed.map(m => m.match_date.slice(0, 4))
    .filter(year => /^\d{4}$/.test(year)))].sort().reverse();
  const year = selected === "all" || (selected && years.includes(selected))
    ? selected : years[0] ?? "all";
  const games = year === "all" ? completed : completed.filter(m => m.match_date.startsWith(year));
  return { years, year, games };
}

export function seasonResults(playerId: number, games: Fixture[], entries: Pick<Entry, "player_id" | "match_id" | "attended">[]) {
  const played = new Set(entries.filter(a => a.player_id === playerId && a.attended === 1)
    .map(a => a.match_id));
  let wins = 0, draws = 0, losses = 0;
  for (const game of games) {
    if (!played.has(game.id) || game.team_score == null || game.opponent_score == null) continue;
    if (game.team_score > game.opponent_score) wins++;
    else if (game.team_score < game.opponent_score) losses++;
    else draws++;
  }
  return { ...calculatePlayerAttendanceStats(playerId, games, entries), wins, draws, losses };
}

export type RankingMetric = "matchesPlayed" | "totalPaid";

export function seasonRanking<T extends { id: number }>(
  players: T[], games: Fixture[], entries: Entry[], metric: RankingMetric
) {
  const ids = new Set(games.map(m => m.id));
  const byPlayer = new Map<number, Entry[]>();
  for (const entry of entries) {
    if (!ids.has(entry.match_id)) continue;
    const list = byPlayer.get(entry.player_id) ?? [];
    list.push(entry);
    byPlayer.set(entry.player_id, list);
  }
  const rows = players.map(player => {
    const records = byPlayer.get(player.id) ?? [];
    const totalPaid = records.reduce((sum, a) => sum + (a.paid === 1 ? a.amount : 0), 0);
    return { ...player, ...calculatePlayerAttendanceStats(player.id, games, records), totalPaid };
  }).filter(row => row[metric] > 0).sort((a, b) => b[metric] - a[metric] || a.id - b.id);
  let rank = 0;
  return rows.map((row, index) => {
    if (!index || rows[index - 1][metric] !== row[metric]) rank = index + 1;
    return { ...row, rank };
  });
}
