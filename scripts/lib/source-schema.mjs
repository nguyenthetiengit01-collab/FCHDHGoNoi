/**
 * Canonical Source DB required schema & PK/UNIQUE constraints for P1-03 cutover preflight.
 * Derived directly from all SELECT, INSERT ... ON CONFLICT, INSERT OR IGNORE/REPLACE,
 * and migration queries across the codebase.
 */
export const CUTOVER_REQUIRED_SOURCE_SCHEMA = Object.freeze({
  team_settings: Object.freeze([
    "id",
    "team_name",
    "short_name",
    "default_match_fee",
    "bank_bin",
    "bank_name",
    "bank_account_no",
    "bank_account_name",
    "tournament_fund_reserve",
    "tournament_fund_note",
    "fanpage_url",
  ]),
  players: Object.freeze([
    "id",
    "code_order",
    "full_name",
    "short_name",
    "jersey_number",
    "position",
    "phone",
    "birth_year",
    "avatar_url",
    "profile_image_url",
    "bio",
    "role",
    "access_role",
    "username",
    "pin_code",
    "must_change_pin",
    "status",
    "notes",
    "hometown",
    "nickname",
    "playing_style",
    "gallery_urls_json",
  ]),
  matches: Object.freeze([
    "id",
    "match_number",
    "label",
    "match_date",
    "kickoff_time",
    "venue",
    "opponent",
    "fee_per_player",
    "pitch_cost",
    "payer_name",
    "team_score",
    "opponent_score",
    "status",
    "notes",
  ]),
  match_attendances: Object.freeze([
    "id",
    "match_id",
    "player_id",
    "rsvp_status",
    "walk_in",
    "attended",
    "paid",
    "amount",
    "collected_by",
    "note",
  ]),
  other_incomes: Object.freeze([
    "id",
    "income_date",
    "contributor",
    "amount",
    "fund_type",
    "note",
  ]),
  expenses: Object.freeze([
    "id",
    "expense_date",
    "category",
    "description",
    "amount",
    "payer",
    "match_id",
  ]),
  club_posts: Object.freeze([
    "id",
    "category",
    "category_label",
    "category_badge_class",
    "title",
    "slug",
    "summary",
    "published_date",
    "author",
    "featured_image",
    "gallery_images_json",
    "reading_time",
    "paragraphs_json",
    "quote",
    "highlights_json",
    "event_year",
    "tagged_players_json",
  ]),
  sponsors: Object.freeze([
    "id",
    "name",
    "tier",
    "logo_url",
    "banner_url",
    "website_url",
    "description",
    "start_date",
    "end_date",
    "display_positions_json",
    "is_active",
    "sort_order",
    "note",
    "created_at",
  ]),
  audit_logs: Object.freeze([
    "id",
    "actor_id",
    "actor_name",
    "actor_role",
    "action",
    "summary",
    "created_at",
  ]),
  media_upload_records: Object.freeze([
    "blob_url",
    "pathname",
    "entity",
    "player_id",
    "uploaded_by_player_id",
    "content_type",
    "status",
    "created_at",
    "updated_at",
  ]),
  schema_migrations: Object.freeze(["version", "applied_at"]),
});

/**
 * PK / UNIQUE column-set constraints required by actual INSERT ... ON CONFLICT /
 * INSERT OR IGNORE / INSERT OR REPLACE / migration operations.
 */
export const CUTOVER_REQUIRED_UNIQUE_CONSTRAINTS = Object.freeze({
  media_upload_records: Object.freeze([Object.freeze(["blob_url"])]),
  schema_migrations: Object.freeze([Object.freeze(["version"])]),
  match_attendances: Object.freeze([Object.freeze(["match_id", "player_id"])]),
  team_settings: Object.freeze([Object.freeze(["id"])]),
  club_posts: Object.freeze([Object.freeze(["id"])]),
});

function sameColumnSet(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
    return false;
  }
  const setA = new Set(a);
  const setB = new Set(b);
  if (setA.size !== a.length || setB.size !== b.length) {
    return false;
  }
  return b.every((col) => setA.has(col));
}

function extractValidUniqueIndexColumns(infoRows) {
  if (!Array.isArray(infoRows) || infoRows.length === 0) {
    return null;
  }
  for (const r of infoRows) {
    if (!r || typeof r !== "object") return null;
    if (typeof r.name !== "string" || r.name.trim().length === 0) return null;
    if (typeof r.cid !== "number" || !Number.isSafeInteger(r.cid) || r.cid < 0) return null;
    if (typeof r.seqno !== "number" || !Number.isSafeInteger(r.seqno) || r.seqno < 0) return null;
  }
  const sorted = [...infoRows].sort((a, b) => a.seqno - b.seqno);
  for (let i = 0; i < sorted.length; i += 1) {
    if (sorted[i].seqno !== i) {
      return null;
    }
  }
  return sorted.map((r) => r.name);
}

/**
 * Evaluate read-only Source DB schema & required PK/UNIQUE constraints
 * using only SELECT and PRAGMA (table_info, index_list, index_info).
 */
export async function evaluateSourceSchemaPreflight(queryFn) {
  const existingTableRows = await queryFn(
    "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'"
  );
  const existingTables = new Set(existingTableRows.map((r) => String(r.name)));

  const checkedTables = [];
  const missingTables = [];
  const missingColumns = {};
  const missingConstraints = {};

  for (const [tableName, requiredCols] of Object.entries(CUTOVER_REQUIRED_SOURCE_SCHEMA)) {
    checkedTables.push(tableName);
    if (!existingTables.has(tableName)) {
      missingTables.push(tableName);
      continue;
    }

    const colRows = await queryFn(`PRAGMA table_info("${tableName}")`);
    const existingCols = new Set(colRows.map((c) => String(c.name)));
    const absentCols = requiredCols.filter((col) => !existingCols.has(col));
    if (absentCols.length > 0) {
      missingColumns[tableName] = absentCols;
    }

    const requiredTuples = CUTOVER_REQUIRED_UNIQUE_CONSTRAINTS[tableName];
    if (requiredTuples && requiredTuples.length > 0) {
      const pkCols = colRows
        .filter((c) => Number(c.pk) > 0)
        .sort((a, b) => Number(a.pk) - Number(b.pk))
        .map((c) => String(c.name));

      const uniqueIndexSets = [];
      if (pkCols.length > 0) {
        uniqueIndexSets.push(pkCols);
      }

      const idxRows = await queryFn(`PRAGMA index_list("${tableName}")`);
      for (const idx of idxRows) {
        if (!idx || Number(idx.unique) !== 1 || typeof idx.name !== "string" || !idx.name) {
          continue;
        }
        // Fail closed on partial UNIQUE indexes or missing partial metadata.
        if (idx.partial === undefined || idx.partial === null || Number(idx.partial) !== 0) {
          continue;
        }
        const idxName = idx.name.replace(/"/g, '""');
        const infoRows = await queryFn(`PRAGMA index_info("${idxName}")`);
        const idxCols = extractValidUniqueIndexColumns(infoRows);
        if (!idxCols) {
          continue;
        }
        uniqueIndexSets.push(idxCols);
      }

      const absentTuples = requiredTuples.filter(
        (reqTuple) => !uniqueIndexSets.some((existingSet) => sameColumnSet(reqTuple, existingSet))
      );
      if (absentTuples.length > 0) {
        missingConstraints[tableName] = absentTuples.map((t) => [...t]);
      }
    }
  }

  const hasMissingColumns = Object.keys(missingColumns).length > 0;
  const hasMissingConstraints = Object.keys(missingConstraints).length > 0;
  if (missingTables.length > 0 || hasMissingColumns || hasMissingConstraints) {
    const parts = [];
    if (missingTables.length > 0) {
      parts.push(`missing tables: ${missingTables.join(", ")}`);
    }
    if (hasMissingColumns) {
      const colSummary = Object.entries(missingColumns)
        .map(([tbl, cols]) => `${tbl}(${cols.join(", ")})`)
        .join("; ");
      parts.push(`missing columns: ${colSummary}`);
    }
    if (hasMissingConstraints) {
      const conSummary = Object.entries(missingConstraints)
        .map(([tbl, tuples]) => `${tbl}(UNIQUE/PK on ${tuples.map((t) => t.join("+")).join(", ")})`)
        .join("; ");
      parts.push(`missing PK/UNIQUE constraints: ${conSummary}`);
    }
    return {
      ok: false,
      decision: "NO-GO",
      checkedTables,
      missingTables,
      missingColumns,
      missingConstraints,
      reason: `Source DB schema incomplete (${parts.join(" | ")}).`,
    };
  }

  return {
    ok: true,
    decision: "GO",
    checkedTables,
    missingTables: [],
    missingColumns: {},
    missingConstraints: {},
  };
}
