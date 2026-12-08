import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import {
  ensureAuditLogsReady,
  ensureFeedbackTableReady,
  getAsyncDb,
  recordAuditLog,
} from "@/lib/db";
import {
  isDeployedAuthEnv,
  requireManagerSession,
  requirePlayerSession,
  verifyCsrfOrigin,
} from "@/lib/auth";
import { hasValidActorHashSecret } from "@/lib/analytics/productEvents";
import {
  evaluateAnalyticsEventRateLimit,
  extractTrustedClientIp,
  hasValidUpstashConfig,
} from "@/lib/analytics/rateLimit";
import {
  isFeedbackCategory,
  isFeedbackStatus,
  resolveManagerReplyUpdate,
  validateCreateFeedbackInput,
  validateManagerUpdateInput,
  type FeedbackCategory,
  type FeedbackItemDto,
  type FeedbackStatus,
  type FeedbackSummary,
} from "@/lib/feedback";

export const dynamic = "force-dynamic";

const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate",
};

const LOCAL_RATE_LIMIT_WINDOW_MS = 60_000;
const LOCAL_RATE_LIMIT_MAX = 20;
const LOCAL_RATE_LIMIT_MAX_BUCKETS = 500;
const localFeedbackRateBuckets = new Map<
  string,
  { count: number; resetAt: number }
>();

interface FeedbackRow {
  id: string;
  player_id: number | null;
  player_name: string | null;
  player_short_name: string | null;
  jersey_number: number | null;
  position: string | null;
  category: string;
  subject: string;
  message: string;
  page_path: string;
  status: string;
  manager_reply: string;
  replied_by_player_id: number | null;
  replied_by_name: string | null;
  replied_at: string | null;
  created_at: string;
  updated_at: string;
}

const MAX_PATCH_CONFLICT_RETRIES = 3;

function isSqliteBusyOrConflictError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const code = String((err as { code?: unknown }).code || "").toUpperCase();
  const message = String(
    (err as { message?: unknown }).message || ""
  ).toLowerCase();
  return (
    code === "SQLITE_BUSY" ||
    code === "SQLITE_LOCKED" ||
    code === "ERR_SQLITE_BUSY" ||
    message.includes("sqlite_busy") ||
    message.includes("sqlite_locked") ||
    message.includes("database is locked") ||
    message.includes("database table is locked") ||
    message.includes("conflict")
  );
}

function jsonNoStore(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: NO_STORE_HEADERS });
}

function mapFeedbackRowToDto(row: FeedbackRow): FeedbackItemDto {
  const category: FeedbackCategory = isFeedbackCategory(row.category)
    ? row.category
    : "feature";
  const status: FeedbackStatus = isFeedbackStatus(row.status)
    ? row.status
    : "new";

  return {
    id: row.id,
    playerId:
      row.player_id === null || row.player_id === undefined
        ? null
        : Number(row.player_id),
    playerName: row.player_name ?? undefined,
    playerShortName: row.player_short_name ?? undefined,
    jerseyNumber: row.jersey_number ?? null,
    position: row.position ?? undefined,
    category,
    subject: row.subject,
    message: row.message,
    pagePath: row.page_path || "/",
    status,
    managerReply: row.manager_reply || "",
    repliedByPlayerId:
      row.replied_by_player_id === null ||
      row.replied_by_player_id === undefined
        ? null
        : Number(row.replied_by_player_id),
    repliedByName: row.replied_by_name ?? undefined,
    repliedAt: row.replied_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function computeSummary(items: FeedbackItemDto[]): FeedbackSummary {
  let unresolved = 0;
  let completed = 0;
  for (const item of items) {
    if (
      item.status === "new" ||
      item.status === "reviewing" ||
      item.status === "replied"
    ) {
      unresolved += 1;
    } else if (item.status === "resolved" || item.status === "closed") {
      completed += 1;
    }
  }
  return {
    total: items.length,
    unresolved,
    completed,
  };
}

function checkLocalFallbackRateLimit(playerId: number, headers: Headers): boolean {
  const now = Date.now();
  for (const [key, bucket] of localFeedbackRateBuckets.entries()) {
    if (now >= bucket.resetAt) {
      localFeedbackRateBuckets.delete(key);
    }
  }

  const clientIp = extractTrustedClientIp(headers);
  const key = `feedback:${playerId}:${clientIp}`;
  const existing = localFeedbackRateBuckets.get(key);
  if (!existing || now >= existing.resetAt) {
    while (localFeedbackRateBuckets.size >= LOCAL_RATE_LIMIT_MAX_BUCKETS) {
      const oldest = localFeedbackRateBuckets.keys().next().value;
      if (oldest === undefined) break;
      localFeedbackRateBuckets.delete(oldest);
    }
    localFeedbackRateBuckets.set(key, {
      count: 1,
      resetAt: now + LOCAL_RATE_LIMIT_WINDOW_MS,
    });
    return true;
  }

  if (existing.count >= LOCAL_RATE_LIMIT_MAX) {
    return false;
  }
  existing.count += 1;
  return true;
}

async function enforceFeedbackRateLimit(
  playerId: number,
  headers: Headers
): Promise<NextResponse | null> {
  if (hasValidUpstashConfig() && hasValidActorHashSecret()) {
    const rateLimit = await evaluateAnalyticsEventRateLimit({
      playerId,
      headers,
    });
    if (!rateLimit.allowed) {
      if (rateLimit.status === 503) {
        return jsonNoStore(
          { error: "Dịch vụ giới hạn tần suất chưa sẵn sàng." },
          503
        );
      }
      return jsonNoStore(
        { error: "Bạn thao tác quá nhanh, vui lòng thử lại sau ít phút." },
        429
      );
    }
    return null;
  }

  if (isDeployedAuthEnv()) {
    return jsonNoStore(
      { error: "Dịch vụ giới hạn tần suất chưa sẵn sàng." },
      503
    );
  }

  if (!checkLocalFallbackRateLimit(playerId, headers)) {
    return jsonNoStore(
      { error: "Bạn thao tác quá nhanh, vui lòng thử lại sau ít phút." },
      429
    );
  }

  return null;
}

const BASE_FEEDBACK_SELECT = `
  SELECT
    f.id,
    f.player_id,
    f.category,
    f.subject,
    f.message,
    f.page_path,
    f.status,
    f.manager_reply,
    f.replied_by_player_id,
    f.replied_at,
    f.created_at,
    f.updated_at,
    COALESCE(p.full_name, NULLIF(f.player_name_snapshot, '')) AS player_name,
    COALESCE(p.short_name, NULLIF(f.player_short_name_snapshot, '')) AS player_short_name,
    COALESCE(p.jersey_number, f.jersey_number_snapshot) AS jersey_number,
    COALESCE(p.position, NULLIF(f.position_snapshot, '')) AS position,
    COALESCE(rp.full_name, NULLIF(f.replied_by_name_snapshot, '')) AS replied_by_name
  FROM player_feedback f
  LEFT JOIN players p ON p.id = f.player_id
  LEFT JOIN players rp ON rp.id = f.replied_by_player_id
`;

export async function GET(req: NextRequest) {
  try {
    const auth = await requirePlayerSession(req);
    if (!auth.authorized || !auth.player) {
      return jsonNoStore({ error: auth.error || "Chưa đăng nhập." }, auth.status);
    }

    const searchParams = req.nextUrl.searchParams;
    const idParam = searchParams.get("id")?.trim() || "";
    const playerIdParam = searchParams.get("playerId")?.trim() || "";
    const categoryParam = searchParams.get("category")?.trim() || "";
    const statusParam = searchParams.get("status")?.trim() || "";

    if (categoryParam && !isFeedbackCategory(categoryParam)) {
      return jsonNoStore({ error: "Tham số category không hợp lệ." }, 400);
    }
    if (statusParam && !isFeedbackStatus(statusParam)) {
      return jsonNoStore({ error: "Tham số status không hợp lệ." }, 400);
    }

    const isManager = auth.player.access_role === "manager";
    const db = getAsyncDb();
    await ensureFeedbackTableReady();

    if (!isManager) {
      if (playerIdParam) {
        const parsedPlayerId = Number(playerIdParam);
        if (!Number.isInteger(parsedPlayerId) || parsedPlayerId !== auth.player.id) {
          return jsonNoStore(
            { error: "Bạn không có quyền xem góp ý của thành viên khác." },
            403
          );
        }
      }

      if (idParam) {
        const targetRow = await db.queryOne<{ id: string; player_id: number | null }>(
          `SELECT id, player_id FROM player_feedback WHERE id = ? LIMIT 1`,
          [idParam]
        );
        if (
          targetRow &&
          (targetRow.player_id === null ||
            Number(targetRow.player_id) !== auth.player.id)
        ) {
          return jsonNoStore(
            { error: "Bạn không có quyền xem góp ý của thành viên khác." },
            403
          );
        }
      }
    }

    const conditions: string[] = [];
    const params: Array<string | number> = [];

    if (!isManager) {
      conditions.push("f.player_id = ?");
      params.push(auth.player.id);
    } else if (playerIdParam) {
      const parsedPlayerId = Number(playerIdParam);
      if (!Number.isInteger(parsedPlayerId) || parsedPlayerId <= 0) {
        return jsonNoStore({ error: "Tham số playerId không hợp lệ." }, 400);
      }
      conditions.push("f.player_id = ?");
      params.push(parsedPlayerId);
    }

    if (idParam) {
      conditions.push("f.id = ?");
      params.push(idParam);
    }
    if (categoryParam) {
      conditions.push("f.category = ?");
      params.push(categoryParam);
    }
    if (statusParam) {
      conditions.push("f.status = ?");
      params.push(statusParam);
    }

    const whereClause =
      conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

    const rows = await db.query<FeedbackRow>(
      `${BASE_FEEDBACK_SELECT} ${whereClause} ORDER BY f.created_at DESC`,
      params
    );

    const items = rows.map(mapFeedbackRowToDto);
    const summary = computeSummary(items);

    return jsonNoStore({ items, summary }, 200);
  } catch (err) {
    console.error("GET /api/feedback error:", err);
    return jsonNoStore({ error: "Không thể tải danh sách góp ý." }, 500);
  }
}

export async function POST(req: NextRequest) {
  try {
    if (!verifyCsrfOrigin(req)) {
      return jsonNoStore({ error: "Origin không hợp lệ." }, 403);
    }

    const auth = await requirePlayerSession(req);
    if (!auth.authorized || !auth.player) {
      return jsonNoStore({ error: auth.error || "Chưa đăng nhập." }, auth.status);
    }

    const rateLimitedResponse = await enforceFeedbackRateLimit(
      auth.player.id,
      req.headers
    );
    if (rateLimitedResponse) {
      return rateLimitedResponse;
    }

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return jsonNoStore({ error: "Dữ liệu JSON không hợp lệ." }, 400);
    }

    const validation = validateCreateFeedbackInput(body);
    if (!validation.ok) {
      return jsonNoStore({ error: validation.error }, 400);
    }

    const db = getAsyncDb();
    await ensureFeedbackTableReady();

    const id = crypto.randomUUID();
    const nowIso = new Date().toISOString();
    const { category, subject, message, pagePath } = validation.data;

    await db.run(
      `INSERT INTO player_feedback (
        id,
        player_id,
        category,
        subject,
        message,
        page_path,
        status,
        manager_reply,
        replied_by_player_id,
        replied_at,
        created_at,
        updated_at,
        player_name_snapshot,
        player_short_name_snapshot,
        jersey_number_snapshot,
        position_snapshot,
        replied_by_name_snapshot
      ) VALUES (?, ?, ?, ?, ?, ?, 'new', '', NULL, NULL, ?, ?, ?, ?, ?, ?, '')`,
      [
        id,
        auth.player.id,
        category,
        subject,
        message,
        pagePath,
        nowIso,
        nowIso,
        auth.player.full_name || "",
        auth.player.short_name || "",
        auth.player.jersey_number ?? null,
        auth.player.position || "",
      ]
    );

    const item: FeedbackItemDto = {
      id,
      playerId: auth.player.id,
      playerName: auth.player.full_name,
      playerShortName: auth.player.short_name,
      jerseyNumber: auth.player.jersey_number ?? null,
      position: auth.player.position,
      category,
      subject,
      message,
      pagePath,
      status: "new",
      managerReply: "",
      repliedByPlayerId: null,
      repliedByName: undefined,
      repliedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    return jsonNoStore({ item }, 201);
  } catch (err) {
    console.error("POST /api/feedback error:", err);
    return jsonNoStore({ error: "Không thể gửi góp ý lúc này." }, 500);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    if (!verifyCsrfOrigin(req)) {
      return jsonNoStore({ error: "Origin không hợp lệ." }, 403);
    }

    const auth = await requireManagerSession(req);
    if (!auth.authorized || !auth.player) {
      return jsonNoStore(
        { error: auth.error || "Không có quyền thực hiện thao tác này." },
        auth.status
      );
    }

    const rateLimitedResponse = await enforceFeedbackRateLimit(
      auth.player.id,
      req.headers
    );
    if (rateLimitedResponse) {
      return rateLimitedResponse;
    }

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return jsonNoStore({ error: "Dữ liệu JSON không hợp lệ." }, 400);
    }

    const validation = validateManagerUpdateInput(body);
    if (!validation.ok) {
      return jsonNoStore({ error: validation.error }, 400);
    }

    const { id, status, managerReply } = validation.data;
    const db = getAsyncDb();
    await ensureFeedbackTableReady();
    await ensureAuditLogsReady();

    const actorPlayer = auth.player;

    type PatchTxResult =
      | { kind: "not_found" }
      | { kind: "ok"; item: FeedbackItemDto };

    let txResult: PatchTxResult | null = null;
    for (let attempt = 0; attempt < MAX_PATCH_CONFLICT_RETRIES; attempt += 1) {
      try {
        txResult = await db.transaction(async (tx): Promise<PatchTxResult> => {
          const existing = await tx.queryOne<
            FeedbackRow & { replied_by_name_snapshot: string | null }
          >(
            `SELECT
               f.id,
               f.player_id,
               f.category,
               f.subject,
               f.message,
               f.page_path,
               f.status,
               f.manager_reply,
               f.replied_by_player_id,
               f.replied_at,
               f.created_at,
               f.updated_at,
               f.replied_by_name_snapshot,
               COALESCE(p.full_name, NULLIF(f.player_name_snapshot, '')) AS player_name,
               COALESCE(p.short_name, NULLIF(f.player_short_name_snapshot, '')) AS player_short_name,
               COALESCE(p.jersey_number, f.jersey_number_snapshot) AS jersey_number,
               COALESCE(p.position, NULLIF(f.position_snapshot, '')) AS position,
               COALESCE(rp.full_name, NULLIF(f.replied_by_name_snapshot, '')) AS replied_by_name
             FROM player_feedback f
             LEFT JOIN players p ON p.id = f.player_id
             LEFT JOIN players rp ON rp.id = f.replied_by_player_id
             WHERE f.id = ?
             LIMIT 1`,
            [id]
          );

          if (!existing) {
            return { kind: "not_found" };
          }

          const nowIso = new Date().toISOString();
          const resolvedReply = resolveManagerReplyUpdate({
            incomingReply: managerReply,
            existingReply: existing.manager_reply,
            existingRepliedAt: existing.replied_at,
            existingRepliedByPlayerId: existing.replied_by_player_id,
            actorPlayerId: actorPlayer.id,
            nowIso,
          });
          const nextManagerReply = resolvedReply.managerReply;
          const repliedAt = resolvedReply.repliedAt;
          const repliedByPlayerId = resolvedReply.repliedByPlayerId;
          const nextRepliedByNameSnapshot = resolvedReply.replyChanged
            ? actorPlayer.full_name || ""
            : existing.replied_by_name_snapshot || existing.replied_by_name || "";

          const updateResult = resolvedReply.replyChanged
            ? await tx.run(
                `UPDATE player_feedback
                 SET status = ?,
                     manager_reply = ?,
                     replied_by_player_id = ?,
                     replied_by_name_snapshot = ?,
                     replied_at = ?,
                     updated_at = ?
                 WHERE id = ?`,
                [
                  status,
                  nextManagerReply,
                  repliedByPlayerId,
                  nextRepliedByNameSnapshot,
                  repliedAt,
                  nowIso,
                  id,
                ]
              )
            : await tx.run(
                `UPDATE player_feedback
                 SET status = ?,
                     updated_at = ?
                 WHERE id = ?`,
                [status, nowIso, id]
              );

          if (updateResult.changes === 0) {
            return { kind: "not_found" };
          }

          await recordAuditLog({
            actorId: actorPlayer.id,
            actorName: actorPlayer.full_name,
            actorRole: "manager",
            action: "feedback_manager_update",
            summary: `Cập nhật góp ý #${id.slice(0, 8)} -> ${status}`,
            tx,
          });

          const item = mapFeedbackRowToDto({
            ...existing,
            status,
            manager_reply: nextManagerReply,
            replied_by_player_id: repliedByPlayerId,
            replied_by_name: nextRepliedByNameSnapshot || null,
            replied_at: repliedAt,
            updated_at: nowIso,
          });

          return { kind: "ok", item };
        });
        break;
      } catch (txErr) {
        if (isSqliteBusyOrConflictError(txErr)) {
          if (attempt < MAX_PATCH_CONFLICT_RETRIES - 1) {
            await new Promise((resolve) =>
              setTimeout(resolve, 25 * (attempt + 1))
            );
            continue;
          }
          return jsonNoStore(
            {
              error:
                "Góp ý đang được quản lý khác cập nhật đồng thời. Vui lòng thử lại.",
            },
            409
          );
        }
        throw txErr;
      }
    }

    if (!txResult || txResult.kind === "not_found") {
      return jsonNoStore({ error: "Không tìm thấy góp ý cần cập nhật." }, 404);
    }

    return jsonNoStore({ item: txResult.item }, 200);
  } catch (err) {
    console.error("PATCH /api/feedback error:", err);
    return jsonNoStore({ error: "Không thể cập nhật góp ý." }, 500);
  }
}
