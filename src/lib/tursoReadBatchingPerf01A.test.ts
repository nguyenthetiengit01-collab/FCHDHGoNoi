import { DatabaseSync } from "node:sqlite";
import type { Client, InArgs, InStatement, ResultSet } from "@libsql/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  assertReadOnlySql,
  LocalSqliteAdapter,
  TursoDbAdapter,
} from "./db";
import * as dbModule from "./db";
import {
  getPublicHomePageData,
  getPublicPlayerProfileByIdOrJersey,
} from "./publicHome";

function makeResultSet(rows: Array<Record<string, unknown>>): ResultSet {
  const columns = rows.length > 0 ? Object.keys(rows[0]) : [];
  return {
    columns,
    columnTypes: columns.map(() => ""),
    rows: rows as unknown as ResultSet["rows"],
    rowsAffected: 0,
    lastInsertRowid: undefined,
    toJSON() {
      return { columns: this.columns, rows: this.rows };
    },
  };
}

function createFakeTursoClient(handlers: {
  onBatch?: (
    stmts: Array<InStatement | [string, InArgs?]>,
    mode?: string
  ) => Promise<ResultSet[]>;
  onExecute?: (stmt: InStatement) => Promise<ResultSet>;
}) {
  const batchCalls: Array<{
    stmts: Array<InStatement | [string, InArgs?]>;
    mode?: string;
  }> = [];
  const executeCalls: InStatement[] = [];

  const client = {
    batch: vi.fn(
      async (
        stmts: Array<InStatement | [string, InArgs?]>,
        mode?: string
      ): Promise<ResultSet[]> => {
        batchCalls.push({ stmts, mode });
        if (handlers.onBatch) {
          return handlers.onBatch(stmts, mode);
        }
        return stmts.map(() => makeResultSet([]));
      }
    ),
    execute: vi.fn(async (stmt: InStatement): Promise<ResultSet> => {
      executeCalls.push(stmt);
      if (handlers.onExecute) {
        return handlers.onExecute(stmt);
      }
      return makeResultSet([]);
    }),
    executeMultiple: vi.fn(async () => undefined),
    transaction: vi.fn(async () => {
      throw new Error("Write transactions must not be called in read tests");
    }),
  } as unknown as Client;

  return { client, batchCalls, executeCalls };
}

describe("PERF-01A — Turso Read Batching & SSR Query Optimization (Offline)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("enforces read-only SQL in assertReadOnlySql (single-pass lexical scanner) and batchRead, and passes mode='read' with bound args", async () => {
    // Valid SELECT, WITH...SELECT, semicolons/keywords inside literals, comments, and quoted identifiers
    for (const goodSql of [
      "SELECT * FROM players WHERE status != 'DELETE'",
      "SELECT 'a;b' AS note",
      "SELECT 'O''Reilly; DROP TABLE players' AS txt",
      "SELECT 'INSERT UPDATE DELETE REPLACE CREATE ALTER DROP PRAGMA' AS kw",
      "/* DROP TABLE players */ SELECT 1 -- DELETE FROM players\n",
      'SELECT "delete", `update`, [pragma] FROM players;',
      "WITH cte AS (SELECT id FROM players) SELECT * FROM cte",
      "WITH cte AS (SELECT id FROM players) SELECT id FROM cte;  ",
    ]) {
      expect(() => assertReadOnlySql(goodSql)).not.toThrow();
    }

    // Reject empty, multi-statement, comment-quote bypass, unclosed quote/comment, DML/DDL, WITH+DML
    for (const badSql of [
      "",
      "   ",
      ";",
      "-- only comment",
      "/* only block comment */",
      "SELECT '/*'; DELETE FROM players; SELECT '*/'",
      "INSERT INTO players (full_name) VALUES ('x')",
      "UPDATE players SET full_name = 'x'",
      "DELETE FROM players",
      "REPLACE INTO players (id) VALUES (1)",
      "DROP TABLE players",
      "ALTER TABLE players ADD COLUMN x TEXT",
      "CREATE TABLE foo (id INT)",
      "PRAGMA table_info(players)",
      "BEGIN TRANSACTION",
      "WITH cte AS (SELECT id FROM players) DELETE FROM players WHERE id IN (SELECT id FROM cte)",
      "WITH cte AS (SELECT id FROM players) INSERT INTO players (id) SELECT id FROM cte",
      "WITH cte AS (SELECT id FROM players) UPDATE players SET status = 'x'",
      "SELECT 1; DELETE FROM players",
      "SELECT 1; SELECT 2",
      "SELECT 1;;",
      "SELECT 'unclosed literal",
      'SELECT "unclosed double quote FROM players',
      "SELECT `unclosed backtick FROM players",
      "SELECT [unclosed bracket FROM players",
      "SELECT /* unclosed block comment",
    ]) {
      expect(() => assertReadOnlySql(badSql)).toThrow(/Read batch rejected/);
    }

    const { client, batchCalls } = createFakeTursoClient({
      onBatch: async () => [
        makeResultSet([{ id: 1, name: "A" }]),
        makeResultSet([{ id: 2, name: "B" }]),
      ],
    });
    const adapter = new TursoDbAdapter(client);

    expect(await adapter.batchRead([])).toEqual([]);
    expect(batchCalls).toHaveLength(0);

    // Invalid statement at any position (1st or 2nd) must reject before calling client
    await expect(
      adapter.batchRead([{ sql: "DELETE FROM players WHERE id = ?", params: [1] }])
    ).rejects.toThrow(/Read batch rejected/);
    await expect(
      adapter.batchRead([
        { sql: "SELECT id FROM players" },
        { sql: "SELECT '/*'; DELETE FROM players; SELECT '*/'" },
      ])
    ).rejects.toThrow(/Read batch rejected/);
    expect(batchCalls).toHaveLength(0);

    const results = await adapter.batchRead([
      { sql: "SELECT id, name FROM players WHERE id = ?", params: [1] },
      { sql: "SELECT id, name FROM matches WHERE id = ?", params: [2] },
    ]);

    expect(batchCalls).toHaveLength(1);
    expect(batchCalls[0].mode).toBe("read");
    expect(batchCalls[0].stmts).toEqual([
      { sql: "SELECT id, name FROM players WHERE id = ?", args: [1] },
      { sql: "SELECT id, name FROM matches WHERE id = ?", args: [2] },
    ]);
    expect(results).toHaveLength(2);
    expect(results[0].rows[0]).toEqual({ id: 1, name: "A" });
    expect(results[1].rows[0]).toEqual({ id: 2, name: "B" });

    // Write batch semantics preserved
    await adapter.batch([{ sql: "UPDATE players SET status = ?", params: ["active"] }]);
    expect(batchCalls).toHaveLength(2);
    expect(batchCalls[1].mode).toBe("write");
  });

  it("propagates batch rejection cleanly without swallowing errors", async () => {
    const { client } = createFakeTursoClient({
      onBatch: async () => {
        throw new Error("Simulated Turso HTTP 503");
      },
    });
    const adapter = new TursoDbAdapter(client);
    await expect(
      adapter.batchRead([{ sql: "SELECT 1" }])
    ).rejects.toThrow("Simulated Turso HTTP 503");
  });

  it("getPublicHomePageData issues 1 readBatch (3 core queries) + 3 independent fallback queries (4 pipeline calls total) and preserves team_settings/optional fallback", async () => {
    const samplePlayer = {
      id: 1,
      code_order: 1,
      full_name: "Nguyễn Văn A",
      short_name: "Văn A",
      jersey_number: 10,
      position: "Tiền đạo",
      birth_year: "1998.0",
      role: "Thành viên",
      status: "Đang sinh hoạt",
      hometown: "Xã Điện Quang",
      nickname: "Sát thủ",
      playing_style: "Tốc độ",
      bio: "Bio",
      avatar_url: "/images/a.webp",
      profile_image_url: "/images/p.webp",
    };
    const sampleMatch = {
      id: 10,
      match_number: 1,
      label: "Trận 1",
      match_date: "2026-04-01",
      kickoff_time: "19:00",
      venue: "Sân Gò Nổi",
      opponent: "FC Bạn",
      fee_per_player: 100000,
      pitch_cost: 900000,
      payer_name: "Anh A",
      team_score: 3,
      opponent_score: 2,
      status: "completed",
      notes: "",
    };

    const { client, batchCalls, executeCalls } = createFakeTursoClient({
      onBatch: async () => [
        makeResultSet([samplePlayer]),
        makeResultSet([sampleMatch]),
        makeResultSet([
          { id: 100, match_id: 10, player_id: 1, rsvp_status: "going", attended: 1 },
        ]),
      ],
      onExecute: async (stmt) => {
        const sql = typeof stmt === "string" ? stmt : stmt.sql;
        if (sql.includes("FROM team_settings")) {
          throw new Error("no such table: team_settings");
        }
        if (sql.includes("FROM club_posts")) {
          throw new Error("no such table: club_posts");
        }
        if (sql.includes("FROM sponsors")) {
          throw new Error("no such table: sponsors");
        }
        return makeResultSet([]);
      },
    });

    const adapter = new TursoDbAdapter(client);
    vi.spyOn(dbModule, "getAsyncDb").mockReturnValue(adapter);

    const data = await getPublicHomePageData();

    // 1 read batch (3 core queries) + 3 independent fallback queries = 4 pipeline calls total (down from 6), zero writes
    expect(batchCalls).toHaveLength(1);
    expect(batchCalls[0].mode).toBe("read");
    expect(batchCalls[0].stmts).toHaveLength(3);
    expect(executeCalls).toHaveLength(3);

    // Core DTO & statistics intact despite team_settings + optional table errors
    expect(data.settings.team_name).toBe("Đội Bóng HĐH Gò Nổi");
    expect(data.players).toHaveLength(1);
    expect(data.players[0].birth_year).toBe("1998");
    expect(data.players[0].pin_code).toBe("");
    expect(data.matches).toEqual([sampleMatch]);
    expect(data.attendances).toHaveLength(1);
    expect(data.attendances[0].attended).toBe(1);
    expect(data.statistics?.matches.total).toBe(1);
    expect((data.posts || []).length).toBeGreaterThan(0); // CLUB_ACTIVITIES_POSTS fallback
    expect(data.sponsors).toEqual([]); // sponsors error fallback
  });

  it("LocalSqliteAdapter.batchRead supports multi-statement SELECT, empty batch, invalid SQL rejection, rollback, and recovers cleanly", async () => {
    const rawDb = new DatabaseSync(":memory:");
    rawDb.exec(`
      CREATE TABLE players (id INTEGER PRIMARY KEY, name TEXT);
      INSERT INTO players (id, name) VALUES (1, 'Tiếng'), (2, 'Nam');
      CREATE TABLE matches (id INTEGER PRIMARY KEY, label TEXT);
      INSERT INTO matches (id, label) VALUES (10, 'Trận mở màn');
    `);
    const localAdapter = new LocalSqliteAdapter(rawDb);

    try {
      // Empty batch
      expect(await localAdapter.batchRead([])).toEqual([]);

      // Multi-statement SELECT preserves ResultSet order & rows
      const res = await localAdapter.batchRead([
        { sql: "SELECT id, name FROM players WHERE id = ?", params: [2] },
        { sql: "SELECT id, label FROM matches ORDER BY id ASC" },
      ]);
      expect(res).toHaveLength(2);
      expect(res[0].columns).toEqual(["id", "name"]);
      expect(res[0].rows).toEqual([{ id: 2, name: "Nam" }]);
      expect(res[1].rows).toEqual([{ id: 10, label: "Trận mở màn" }]);

      // Invalid SQL rejected before touching SQLite
      await expect(
        localAdapter.batchRead([
          { sql: "SELECT id FROM players" },
          { sql: "DELETE FROM players" },
        ])
      ).rejects.toThrow(/Read batch rejected/);

      // Statement failure triggers rollback and does not leave a hanging transaction
      await expect(
        localAdapter.batchRead([
          { sql: "SELECT id FROM players" },
          { sql: "SELECT * FROM non_existent_table" },
        ])
      ).rejects.toThrow(/non_existent_table/);

      // Adapter remains usable after rollback
      const after = await localAdapter.batchRead([
        { sql: "SELECT COUNT(*) AS total FROM players" },
      ]);
      expect(after[0].rows).toEqual([{ total: 2 }]);
    } finally {
      rawDb.close();
    }
  });

  it("getPublicPlayerProfileByIdOrJersey makes 0 calls for invalid IDs, 1 readBatch for valid IDs, and returns null/empty when missing", async () => {
    const { client, batchCalls, executeCalls } = createFakeTursoClient({
      onBatch: async (stmts) => {
        const firstArg = (stmts[0] as { args?: unknown[] }).args?.[0];
        if (firstArg === 999) {
          return [makeResultSet([]), makeResultSet([]), makeResultSet([])];
        }
        return [
          makeResultSet([
            {
              id: 7,
              code_order: 7,
              full_name: "Cầu Thủ 7",
              short_name: "Số 7",
              jersey_number: 10,
              position: "Tiền vệ",
              birth_year: 1995,
              role: "Thành viên",
              status: "Đang sinh hoạt",
              hometown: "Xã Điện Trung",
              nickname: "",
              playing_style: "",
              bio: "",
              avatar_url: "/images/7.webp",
              profile_image_url: "",
              gallery_urls_json: "[]",
            },
          ]),
          makeResultSet([
            {
              id: 1,
              match_number: 1,
              label: "Trận 1",
              match_date: "2026-04-01",
              kickoff_time: "19:00",
              venue: "Sân A",
              opponent: "FC B",
              fee_per_player: 100000,
              pitch_cost: 800000,
              payer_name: "A",
              team_score: 2,
              opponent_score: 1,
              status: "completed",
              notes: "",
            },
          ]),
          makeResultSet([
            { id: 50, match_id: 1, player_id: 7, rsvp_status: "going", attended: 1 },
          ]),
        ];
      },
    });

    const adapter = new TursoDbAdapter(client);
    vi.spyOn(dbModule, "getAsyncDb").mockReturnValue(adapter);

    // Invalid non-integer IDs -> 0 DB calls
    expect(await getPublicPlayerProfileByIdOrJersey("abc")).toEqual({
      player: null,
      matches: [],
      attendances: [],
    });
    expect(await getPublicPlayerProfileByIdOrJersey("1.5")).toEqual({
      player: null,
      matches: [],
      attendances: [],
    });
    expect(batchCalls).toHaveLength(0);
    expect(executeCalls).toHaveLength(0);

    // Not found -> 1 readBatch (3 statements with EXISTS gating), returns null + empty arrays
    expect(await getPublicPlayerProfileByIdOrJersey("999")).toEqual({
      player: null,
      matches: [],
      attendances: [],
    });
    expect(batchCalls).toHaveLength(1);
    expect(batchCalls[0].mode).toBe("read");
    expect(batchCalls[0].stmts).toHaveLength(3);

    // Found -> 1 readBatch (3 statements), exact bound args & response contract
    const found = await getPublicPlayerProfileByIdOrJersey("7");
    expect(batchCalls).toHaveLength(2);
    expect(executeCalls).toHaveLength(0);
    expect((batchCalls[1].stmts[0] as { args?: unknown[] }).args).toEqual([7, 7, 7]);
    expect((batchCalls[1].stmts[1] as { args?: unknown[] }).args).toEqual([7, 7]);
    expect((batchCalls[1].stmts[2] as { args?: unknown[] }).args).toEqual([7, 7, 7]);
    expect(found.player?.id).toBe(7);
    expect(found.player?.pin_code).toBe("");
    expect(found.matches).toHaveLength(1);
    expect(found.attendances).toHaveLength(1);
    expect(found.attendances[0].player_id).toBe(7);
  });
});
