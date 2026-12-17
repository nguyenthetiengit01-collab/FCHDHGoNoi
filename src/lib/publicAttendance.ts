import type { MatchAttendance, MatchRecord, Player } from "@/types/app";
import { seasonFixtures, seasonResults } from "./seasonStats";
import { isUpcomingMatch } from "./teamStatistics";

type Appearance = Pick<MatchAttendance, "match_id" | "player_id" | "attended">;

// Only season totals may cross the public server/client boundary.
export function publicSeasons(id: number, matches: MatchRecord[], rows: Appearance[]) {
  const { years } = seasonFixtures(matches);
  const own = rows.filter(row => row.player_id === id);
  return Object.fromEntries(["all", ...years].map(year => [
    year, seasonResults(id, seasonFixtures(matches, year).games, own),
  ]));
}

export function publicAttendance(
  players: Player[],
  matches: MatchRecord[],
  rows: (Appearance & { rsvp_status: string })[],
) {
  const upcoming = new Set(matches.filter(isUpcomingMatch).map(m => m.id));
  const counts = new Map<number, number>();
  for (const row of rows) {
    const counted = upcoming.has(row.match_id)
      ? ["registered", "going", "attending"].includes(row.rsvp_status)
      : row.attended === 1;
    if (counted) counts.set(row.match_id, (counts.get(row.match_id) ?? 0) + 1);
  }
  return {
    players: players.map(player => ({
      ...player, publicSeasons: publicSeasons(player.id, matches, rows),
    })),
    matches: matches.map(match => ({
      ...match, publicCount: counts.get(match.id) ?? 0,
    })),
    attendances: [],
  };
}
