import { revalidatePath } from "next/cache";
import { privateResponse } from "@/lib/privateResponse";
import { createHash } from "node:crypto";
import type { Player } from "@/types/app";
import { scheduleNotice, sendSchedule, type Fixture } from "@/lib/schedulePush";
import { after, NextRequest, NextResponse } from "next/server";
import {
  getAsyncDb,
  getFullAppData,
  seedAsyncInitialDataIfNeeded,
  ensureClubPostsReady,
  ensureFeedbackTableReady,
  ensureSponsorsReady,
  recordAuditLog,
  type AsyncDbTx,
} from "@/lib/db";
import {
  AUTH_PLAYER_PROFILE_COLUMNS,
  getAuthSession,
  hashPassword,
  verifyPassword,
  validatePasswordStrength,
  unissuedPinHash,
  createSessionToken,
  requiresMandatoryPinChange,
  SESSION_COOKIE_NAME,
  requireManagerSession,
  requirePlayerSession,
  verifyCsrfOrigin,
  sanitizeDataForPublic,
  sanitizeDataForPlayer,
} from "@/lib/auth";
import { ensureWebpDataUrlServer, MediaValidationError } from "@/lib/serverWebp";
import { formatBirthYear } from "@/lib/athleteProfile";
import { getTeamStatistics, isUpcomingMatch } from "@/lib/teamStatistics";
import {
  recordPlayerLifecycleEvent,
  validateSponsorIdForIncome,
} from "@/lib/analytics/lifecycle";
import type { FullAppData } from "@/types/app";

type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

function parseNonNegativeIntVnd(
  raw: unknown,
  fieldName = "Số tiền"
): ValidationResult<number> {
  if (raw === undefined || raw === null) {
    return { ok: false, error: `${fieldName} không được để trống.` };
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) {
      return { ok: false, error: `${fieldName} không được để trống.` };
    }
    const num = Number(trimmed);
    if (!Number.isFinite(num) || !Number.isInteger(num) || num < 0) {
      return {
        ok: false,
        error: `${fieldName} phải là số nguyên VNĐ không âm (≥ 0).`,
      };
    }
    return { ok: true, value: num === 0 ? 0 : num };
  }
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || !Number.isInteger(raw) || raw < 0) {
      return {
        ok: false,
        error: `${fieldName} phải là số nguyên VNĐ không âm (≥ 0).`,
      };
    }
    return { ok: true, value: raw === 0 ? 0 : raw };
  }
  return {
    ok: false,
    error: `${fieldName} phải là số nguyên VNĐ hợp lệ.`,
  };
}

function parsePositiveIntId(
  raw: unknown,
  fieldName = "Mã định danh"
): ValidationResult<number> {
  if (raw === undefined || raw === null || raw === "") {
    return { ok: false, error: `Thiếu ${fieldName}.` };
  }
  const num =
    typeof raw === "number"
      ? raw
      : typeof raw === "string" && raw.trim() !== ""
      ? Number(raw.trim())
      : NaN;
  if (!Number.isFinite(num) || !Number.isInteger(num) || num <= 0) {
    return { ok: false, error: `${fieldName} không hợp lệ.` };
  }
  return { ok: true, value: num };
}

function parseBinaryFlag(
  raw: unknown,
  fieldName: string,
  options?: { defaultWhenMissing?: 0 | 1 }
): ValidationResult<0 | 1> {
  if (raw === undefined || raw === null) {
    if (options?.defaultWhenMissing !== undefined) {
      return { ok: true, value: options.defaultWhenMissing };
    }
    return { ok: false, error: `${fieldName} không được để trống.` };
  }
  if (raw === true || raw === 1) {
    return { ok: true, value: 1 };
  }
  if (raw === false || raw === 0) {
    return { ok: true, value: 0 };
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed === "1" || trimmed === "true") {
      return { ok: true, value: 1 };
    }
    if (trimmed === "0" || trimmed === "false") {
      return { ok: true, value: 0 };
    }
  }
  return {
    ok: false,
    error: `${fieldName} chỉ chấp nhận giá trị 0, 1, true hoặc false.`,
  };
}

function resolveMatchFeeAmount(params: {
  amount: unknown;
  isPaid: 0 | 1;
  isAttended: 0 | 1;
  defaultFee: number;
}): ValidationResult<number> {
  const { amount, isPaid, isAttended, defaultFee } = params;
  const hasExplicitAmount =
    amount !== undefined &&
    amount !== null &&
    !(typeof amount === "string" && amount.trim() === "");

  if (hasExplicitAmount) {
    const parsed = parseNonNegativeIntVnd(amount, "Số tiền quỹ trận");
    if (!parsed.ok) return parsed;
    if (isPaid === 0 && isAttended === 0 && parsed.value > 0) {
      return {
        ok: false,
        error:
          "Chỉ nhập số tiền khi có đóng góp.",
      };
    }
    return isPaid === 1 ? parsed : { ok: true, value: 0 };
  }

  return {
    ok: true,
    value: isPaid === 1 ? defaultFee : 0,
  };
}

function parseMatchFeeFlagsAndAmount(params: {
  attended: unknown;
  paid: unknown;
  walk_in: unknown;
  amount: unknown;
  defaultFee: number;
}): ValidationResult<{
  isAttended: 0 | 1;
  isPaid: 0 | 1;
  isWalkIn: 0 | 1;
  finalAmount: number;
}> {
  const paidCheck = parseBinaryFlag(params.paid, "Trạng thái đóng tiền (paid)");
  if (!paidCheck.ok) return paidCheck;

  const attendedCheck = parseBinaryFlag(
    params.attended,
    "Trạng thái ra sân (attended)"
  );
  if (!attendedCheck.ok) return attendedCheck;

  const walkInCheck = parseBinaryFlag(
    params.walk_in,
    "Trạng thái phát sinh (walk_in)",
    { defaultWhenMissing: 0 }
  );
  if (!walkInCheck.ok) return walkInCheck;

  const amountCheck = resolveMatchFeeAmount({
    amount: params.amount,
    isPaid: paidCheck.value,
    isAttended: attendedCheck.value,
    defaultFee: params.defaultFee,
  });
  if (!amountCheck.ok) return amountCheck;

  return {
    ok: true,
    value: {
      isAttended: attendedCheck.value,
      isPaid: paidCheck.value,
      isWalkIn: walkInCheck.value,
      finalAmount: amountCheck.value,
    },
  };
}

export async function GET(req: NextRequest) {
  try {
    const rawSession = getAuthSession(req);
    let validatedAuth: Awaited<ReturnType<typeof requirePlayerSession>> | null = null;

    if (rawSession) {
      const auth = await requirePlayerSession(req);
      if (!auth.authorized) {
        return NextResponse.json(
          {
            error: auth.error,
            ...(auth.errorCode ? { code: auth.errorCode } : {}),
          },
          { status: auth.status, headers: { "Cache-Control": "no-store" } }
        );
      }

      // Từ chối ngay token cũ mang claim manager nếu DB đã hạ quyền khỏi manager
      if (
        auth.session?.accessRole === "manager" &&
        auth.player?.access_role !== "manager"
      ) {
        return NextResponse.json(
          {
            error:
              "Phiên đăng nhập không còn hợp lệ do vai trò tài khoản đã thay đổi. Vui lòng đăng nhập lại.",
          },
          { status: 401, headers: { "Cache-Control": "no-store" } }
        );
      }

      validatedAuth = auth;
    }

    const data = await getFullAppData();
    // Tính thống kê từ nguồn canonical trước khi sanitize theo vai trò
    const statistics = getTeamStatistics(data);

    const validatedPlayer = validatedAuth?.player;
    const isValidatedManager = Boolean(
      validatedPlayer &&
        validatedPlayer.access_role === "manager" &&
        validatedAuth?.session?.accessRole === "manager"
    );

    let sanitizedData: FullAppData;
    if (isValidatedManager) {
      // Ban Quản Lý đã xác thực DB: Được xem toàn bộ dữ liệu (loại bỏ hoàn toàn pin_code khỏi JSON)
      sanitizedData = {
        ...data,
        players: data.players.map((p) => ({ ...p, pin_code: "" })),
      };
    } else if (validatedPlayer) {
      // Cầu thủ đăng nhập hợp lệ: Xem số liệu chung và hồ sơ của mình, ẩn SĐT/ghi chú riêng tư của người khác
      sanitizedData = sanitizeDataForPlayer(data, validatedPlayer.id);
    } else {
      // Khách (Guest): Chỉ nhận thông tin công khai (ẩn liên hệ, ghi chú, sổ hóa đơn chi tiết)
      sanitizedData = sanitizeDataForPublic(data);
    }

    const safePlayers = sanitizedData.players.map((player) => {
      const { pin_code: _omittedPinCode, ...safePlayer } = player;
      void _omittedPinCode;
      return safePlayer;
    });

    return NextResponse.json(
      {
        ...sanitizedData,
        players: safePlayers,
        statistics,
      },
      {
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate",
        },
      }
    );
  } catch (error) {
    console.error("GET /api/team error:", error);
    return NextResponse.json(
      { error: "Không thể tải dữ liệu đội bóng" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}

export async function POST(req: NextRequest) {
  return privateResponse(await handlePOST(req));
}

async function handlePOST(req: NextRequest) {
  try {
    // 1. Chống CSRF trên toàn bộ mutating actions
    if (!verifyCsrfOrigin(req)) {
      return NextResponse.json(
        { error: "Yêu cầu bị từ chối do vi phạm bảo mật CSRF / Origin." },
        { status: 403, headers: { "Cache-Control": "no-store" } }
      );
    }

    const body = await req.json();
    const { action, payload } = body;
    const db = getAsyncDb();
    const session = getAuthSession(req);
    let validatedMember: Player | undefined;
    let auditRecordedInTx = false;

    // Danh sách các hành động nhạy cảm yêu cầu quyền Ban Quản Lý (Manager)
    const MANAGER_ONLY_ACTIONS = new Set([
      "upsert_player",
      "delete_player",
      "reset_player_password",
      "upsert_match",
      "delete_match",
      "set_match_status",
      "quick_pitch_expense",
      "collect_match_fee",
      "collect_match_fees_batch",
      "add_walkin_player",
      "upsert_expense",
      "delete_expense",
      "upsert_other_income",
      "delete_other_income",
      "update_settings",
      "upsert_club_post",
      "delete_club_post",
      "upsert_sponsor",
      "delete_sponsor",
      "reset_to_excel",
    ]);

    if (MANAGER_ONLY_ACTIONS.has(action)) {
      const auth = await requireManagerSession(req);
      if (!auth.authorized) {
        return NextResponse.json(
          {
            error:
              auth.error ||
              "Thao tác yêu cầu quyền Ban Quản Lý (Manager). Vui lòng đăng nhập với tài khoản Ban Quản Lý.",
            ...(auth.errorCode ? { code: auth.errorCode } : {}),
          },
          { status: auth.status, headers: { "Cache-Control": "no-store" } }
        );
      }
    }

    // Các hành động yêu cầu cầu thủ đã đăng nhập vào hệ thống
    if (action === "update_own_profile" || action === "change_own_password") {
      const auth = await requirePlayerSession(req, {
        allowPendingPinChange: action === "change_own_password",
      });
      if (!auth.authorized) {
        return NextResponse.json(
          {
            error: auth.error || "Vui lòng đăng nhập để cập nhật hồ sơ cá nhân",
            ...(auth.errorCode ? { code: auth.errorCode } : {}),
          },
          { status: auth.status, headers: { "Cache-Control": "no-store" } }
        );
      }
      const targetPlayerId = Number(payload?.player_id ?? payload?.id);
      const pendingPinSelfOnly =
        action === "change_own_password" &&
        auth.player &&
        requiresMandatoryPinChange(auth.player);
      if (
        (pendingPinSelfOnly || auth.player?.access_role !== "manager") &&
        targetPlayerId !== auth.player?.id
      ) {
        return NextResponse.json(
          {
            error:
              "Bảo mật: Bạn chỉ có thể cập nhật tài khoản cá nhân của chính mình",
          },
          { status: 403, headers: { "Cache-Control": "no-store" } }
        );
      }
      validatedMember = auth.player;
    }

    if (action === "set_rsvp") {
      const auth = await requirePlayerSession(req);
      if (!auth.authorized) {
        return NextResponse.json(
          {
            error: auth.error || "Vui lòng đăng nhập để điểm danh",
            ...(auth.errorCode ? { code: auth.errorCode } : {}),
          },
          { status: auth.status, headers: { "Cache-Control": "no-store" } }
        );
      }
      if (
        auth.player?.access_role !== "manager" &&
        Number(payload?.player_id) !== auth.player?.id
      ) {
        return NextResponse.json(
          {
            error:
              "Bảo mật: Bạn chỉ có thể thực hiện điểm danh cho tài khoản của chính mình",
          },
          { status: 403, headers: { "Cache-Control": "no-store" } }
        );
      }
      validatedMember = auth.player;
    }

    async function saveFinanceTransaction(
      write: (targetDb: AsyncDbTx) => Promise<NextResponse | undefined>
    ) {
      const key = payload?.request_key;
      if (key === undefined) return write(db);
      if (typeof key !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(key)) {
        return NextResponse.json({ error: "Mã yêu cầu lưu không hợp lệ." }, { status: 400 });
      }
      if (!session) {
        return NextResponse.json({ error: "Yêu cầu đăng nhập tài khoản." }, { status: 401 });
      }

      const receiptId = [session.playerId, action, key.toLowerCase()];
      const fields = Object.entries(payload).filter(([name]) => name !== "request_key");
      fields.sort(([a], [b]) => a.localeCompare(b));
      const fingerprint = createHash("sha256").update(JSON.stringify(fields)).digest("hex");

      const error = await db.transaction(async (tx) => {
        // Keep receipts independent of individual ledger rows so a delayed retry cannot restore a deleted row.
        await tx.run(`CREATE TABLE IF NOT EXISTS finance_write_receipts (
          actor_id INTEGER NOT NULL,
          action TEXT NOT NULL,
          request_key TEXT NOT NULL,
          fingerprint TEXT NOT NULL,
          PRIMARY KEY (actor_id, action, request_key)
        )`);
        const claim = await tx.run(
          `INSERT INTO finance_write_receipts (actor_id, action, request_key, fingerprint)
           VALUES (?, ?, ?, ?) ON CONFLICT (actor_id, action, request_key) DO NOTHING`,
          [...receiptId, fingerprint]
        );
        const receiptPredicate = "WHERE actor_id = ? AND action = ? AND request_key = ?";
        if (!claim.changes) {
          const receipt = await tx.queryOne<{ fingerprint: string }>(
            "SELECT fingerprint FROM finance_write_receipts " + receiptPredicate,
            receiptId
          );
          if (receipt?.fingerprint === fingerprint) return undefined;
          return NextResponse.json(
            { error: "Giao dịch đã được lưu với nội dung trước đó. Hãy tải lại Sổ quỹ và mở giao dịch đã lưu để sửa." },
            { status: 409 }
          );
        }

        const rejected = await write(tx);
        if (rejected) {
          await tx.run("DELETE FROM finance_write_receipts " + receiptPredicate, receiptId);
          return rejected;
        }
        await recordAuditLog({
          actorId: session.playerId,
          actorName: session.fullName,
          actorRole: session.accessRole,
          action,
          summary: "Thực hiện thao tác " + action,
          tx,
        });
        return undefined;
      });
      if (!error) auditRecordedInTx = true;
      return error;
    }

    const notify = !!process.env.SCHEDULE_VAPID &&
      ["upsert_match", "delete_match", "set_match_status"].includes(action);
    let fixtureId = notify ? Number(action === "set_match_status" ? payload.match_id : payload.id) : 0;
    const previous = fixtureId ? await db.queryOne<Fixture>(
      "SELECT id,status,match_date,kickoff_time,venue,opponent FROM matches WHERE id=?", [fixtureId]
    ) : null;

    switch (action) {
      case "upsert_player": {
        const {
          id,
          code_order,
          full_name,
          short_name,
          jersey_number,
          position,
          phone,
          birth_year,
          avatar_url,
          profile_image_url,
          role,
          access_role,
          pin_code,
          status,
          notes,
          hometown,
          nickname,
          playing_style,
          bio,
          gallery_urls,
        } = payload;

        const cleanName = String(full_name || "").trim();
        if (!cleanName) {
          return NextResponse.json(
            { error: "Vui lòng nhập họ và tên cầu thủ" },
            { status: 400 }
          );
        }
        const derivedShort =
          String(short_name || "").trim() ||
          cleanName.split(/\s+/).slice(-1)[0] ||
          cleanName;

        const webpAvatar = await ensureWebpDataUrlServer(
          avatar_url || "/uploads/avatars/member-1.jpg",
          { maxWidth: 600, maxHeight: 800, quality: 85 }
        );

        let webpProfileImage: string | undefined = undefined;
        if (profile_image_url !== undefined) {
          webpProfileImage = profile_image_url
            ? await ensureWebpDataUrlServer(profile_image_url, {
                maxWidth: 1600,
                maxHeight: 1000,
                quality: 88,
              })
            : "";
        }

        // Chuyển đổi WebP cho album ảnh cá nhân nếu có
        const rawGal = Array.isArray(gallery_urls)
          ? gallery_urls.map(String).filter(Boolean)
          : [];
        const webpGallery: string[] = [];
        for (const gUrl of rawGal) {
          const conv = await ensureWebpDataUrlServer(gUrl, {
            maxWidth: 1000,
            maxHeight: 1000,
            quality: 85,
          });
          if (conv) webpGallery.push(conv);
        }

        const rawPin = String(pin_code ?? "").trim();
        if (rawPin && (rawPin.startsWith("scrypt$") || !validatePasswordStrength(rawPin).valid)) {
          return NextResponse.json({ error: "PIN tạm không hợp lệ. Hãy chọn mã riêng từ 6 đến 128 ký tự." }, { status: 400 });
        }
        if (id) {
          const existing = await db.queryOne<{
            pin_code: string;
            gallery_urls_json: string;
            profile_image_url?: string;
            status?: string;
          }>(
            "SELECT pin_code, gallery_urls_json, profile_image_url, status FROM players WHERE id = ?",
            [Number(id)]
          );
          const finalGalleryJson =
            gallery_urls !== undefined
              ? JSON.stringify(webpGallery)
              : existing?.gallery_urls_json || "[]";
          const finalProfileImage =
            profile_image_url !== undefined
              ? (webpProfileImage || "")
              : existing?.profile_image_url || "";

          await db.run(
            `UPDATE players
            SET code_order = ?, full_name = ?, short_name = ?, jersey_number = ?,
                position = ?, phone = ?, birth_year = ?, avatar_url = ?, profile_image_url = ?, bio = ?,
                role = ?, access_role = ?, pin_code = COALESCE(?, pin_code),
                must_change_pin = CASE WHEN ? = 1 THEN 1 ELSE must_change_pin END, status = ?, notes = ?,
                hometown = ?, nickname = ?, playing_style = ?, gallery_urls_json = ?
            WHERE id = ?`,
            [
              Number(code_order) || 1,
              cleanName,
              derivedShort,
              jersey_number !== "" &&
                jersey_number !== null &&
                jersey_number !== undefined
                ? Number(jersey_number)
                : null,
              position || "Đa năng",
              phone || "",
              formatBirthYear(birth_year),
              webpAvatar,
              finalProfileImage,
              typeof bio === "string" ? bio : typeof payload.bio === "string" ? payload.bio : "",
              role || "Thành viên",
              access_role === "manager" ? "manager" : "player",
              rawPin ? hashPassword(rawPin) : null,
              rawPin ? 1 : 0,
              status || "Đang sinh hoạt",
              notes || "",
              String(hometown || "").trim(),
              String(nickname || "").trim(),
              String(playing_style || "").trim(),
              finalGalleryJson,
              Number(id),
            ]
          );
          const nextStatus = status || "Đang sinh hoạt";
          if (existing?.status && existing.status !== nextStatus) {
            await recordPlayerLifecycleEvent({
              db,
              playerId: Number(id),
              eventType: "status_changed",
              fromStatus: existing.status,
              toStatus: nextStatus,
              actorId: session?.playerId ?? null,
              source: "manager_action",
            });
          }
        } else {
          const maxRow = await db.queryOne<{ maxOrder: number }>(
            "SELECT COALESCE(MAX(code_order), 0) as maxOrder FROM players"
          );
          const nextOrder = Number(code_order) || ((maxRow?.maxOrder ?? 0) + 1);
          const res = await db.run(
            `INSERT INTO players (
              code_order, full_name, short_name, jersey_number,
              position, phone, birth_year, avatar_url, profile_image_url, bio, role, access_role, pin_code, must_change_pin, status, notes,
              hometown, nickname, playing_style, gallery_urls_json
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?)`,
            [
              nextOrder,
              cleanName,
              derivedShort,
              jersey_number !== "" &&
                jersey_number !== null &&
                jersey_number !== undefined
                ? Number(jersey_number)
                : null,
              position || "Đa năng",
              phone || "",
              formatBirthYear(birth_year),
              webpAvatar,
              webpProfileImage || "",
              typeof bio === "string" ? bio : typeof payload.bio === "string" ? payload.bio : "",
              role || "Thành viên",
              access_role === "manager" ? "manager" : "player",
              rawPin ? hashPassword(rawPin) : unissuedPinHash(),
              status || "Đang sinh hoạt",
              notes || "",
              String(hometown || "").trim(),
              String(nickname || "").trim(),
              String(playing_style || "").trim(),
              JSON.stringify(webpGallery),
            ]
          );
          const newPlayerId = Number(res.lastInsertRowid);
          await recordPlayerLifecycleEvent({
            db,
            playerId: newPlayerId,
            eventType: "joined",
            fromStatus: null,
            toStatus: status || "Đang sinh hoạt",
            actorId: session?.playerId ?? null,
            source: "manager_action",
          });
          const existingMatches = await db.query<{ id: number }>(
            "SELECT id FROM matches"
          );
          for (const m of existingMatches) {
            await db.run(
              `INSERT OR IGNORE INTO match_attendances (
                match_id, player_id, rsvp_status, walk_in, attended, paid, amount, collected_by, note
              )
              VALUES (?, ?, 'none', 0, 0, 0, 0, '', '')`,
              [m.id, newPlayerId]
            );
          }
        }
        break;
      }

      // Cầu thủ chỉ được phép cập nhật thông tin cá nhân & ảnh đại diện của chính mình
      case "update_own_profile": {
        const {
          player_id,
          full_name,
          short_name,
          jersey_number,
          position,
          phone,
          birth_year,
          avatar_url,
          profile_image_url,
          bio,
          notes,
          hometown,
          nickname,
          playing_style,
          gallery_urls,
        } = payload;

        if (!player_id) {
          return NextResponse.json(
            { error: "Thông tin cầu thủ không hợp lệ" },
            { status: 400 }
          );
        }
        const existingPlayer = await db.queryOne<{ full_name: string; short_name: string }>(
          "SELECT full_name, short_name FROM players WHERE id = ?",
          [Number(player_id)]
        );
        if (!existingPlayer) {
          return NextResponse.json(
            { error: "Không tìm thấy cầu thủ" },
            { status: 404 }
          );
        }

        const cleanName =
          String(full_name || "").trim() || existingPlayer.full_name;
        const derivedShort =
          String(short_name || "").trim() ||
          existingPlayer.short_name ||
          cleanName.split(/\s+/).slice(-1)[0] ||
          cleanName;

        const webpAvatar = await ensureWebpDataUrlServer(
          avatar_url || "/uploads/avatars/member-1.jpg",
          { maxWidth: 600, maxHeight: 800, quality: 85 }
        );

        const hasProfileImageInPayload = profile_image_url !== undefined;
        let webpProfileImage = "";
        if (hasProfileImageInPayload && profile_image_url) {
          webpProfileImage = await ensureWebpDataUrlServer(profile_image_url, {
            maxWidth: 1600,
            maxHeight: 1000,
            quality: 88,
          });
        }

        // Chuyển đổi WebP cho album ảnh cá nhân nếu có
        const rawGal = Array.isArray(gallery_urls) ? gallery_urls.map(String).filter(Boolean) : [];
        const webpGallery: string[] = [];
        for (const gUrl of rawGal) {
          const conv = await ensureWebpDataUrlServer(gUrl, { maxWidth: 1000, maxHeight: 1000, quality: 85 });
          if (conv) webpGallery.push(conv);
        }

        const hasGalleryInPayload = Array.isArray(gallery_urls);
        const finalGalleryJson = JSON.stringify(webpGallery);

        await db.run(
          `UPDATE players
          SET full_name = ?, short_name = ?, jersey_number = ?,
              position = ?, phone = ?, birth_year = ?, avatar_url = ?,
              profile_image_url = CASE WHEN ? = 1 THEN ? ELSE profile_image_url END,
              bio = ?, notes = ?,
              hometown = ?, nickname = ?, playing_style = ?,
              gallery_urls_json = CASE WHEN ? = 1 THEN ? ELSE gallery_urls_json END
          WHERE id = ?`,
          [
            cleanName,
            derivedShort,
            jersey_number !== "" &&
              jersey_number !== null &&
              jersey_number !== undefined
              ? Number(jersey_number)
              : null,
            position || "Đa năng",
            phone || "",
            formatBirthYear(birth_year),
            webpAvatar,
            hasProfileImageInPayload ? 1 : 0,
            webpProfileImage,
            typeof bio === "string" ? bio : "",
            notes || "",
            String(hometown || "").trim(),
            String(nickname || "").trim(),
            String(playing_style || "").trim(),
            hasGalleryInPayload ? 1 : 0,
            finalGalleryJson,
            Number(player_id),
          ]
        );
        break;
      }

      // Cầu thủ tự đổi tên đăng nhập (username) và mật khẩu (PIN) của chính mình
      case "change_own_password": {
        const { player_id, current_pin, old_pin, new_pin, new_username } = payload;
        const providedOldPin = String(old_pin ?? current_pin ?? "").trim();
        const cleanNewPin = String(new_pin || "").trim();
        const cleanNewUser = String(new_username || "").trim();

        if (!providedOldPin) {
          return NextResponse.json(
            { error: "Vui lòng nhập mật khẩu hiện tại để xác thực" },
            { status: 400 }
          );
        }

        const row = await db.queryOne<{ pin_code: string; username: string }>(
          "SELECT pin_code, username FROM players WHERE id = ?",
          [Number(player_id)]
        );
        if (!row) {
          return NextResponse.json(
            { error: "Không tìm thấy hồ sơ cầu thủ" },
            { status: 404 }
          );
        }
        if (!row.pin_code || providedOldPin === "1234" || !verifyPassword(providedOldPin, row.pin_code)) {
          return NextResponse.json(
            { error: "Mật khẩu hiện tại không đúng. Vui lòng kiểm tra lại hoặc liên hệ Ban Quản Lý." },
            { status: 400 }
          );
        }

        if (cleanNewUser) {
          if (cleanNewUser.length < 3) {
            return NextResponse.json(
              { error: "Tên đăng nhập mới cần có ít nhất 3 ký tự" },
              { status: 400 }
            );
          }
          const existOther = await db.queryOne(
            "SELECT id FROM players WHERE LOWER(username) = ? AND id != ?",
            [cleanNewUser.toLowerCase(), Number(player_id)]
          );
          if (existOther) {
            return NextResponse.json(
              { error: "Tên đăng nhập này đã có người sử dụng. Vui lòng chọn tên khác." },
              { status: 400 }
            );
          }
          if (!cleanNewPin) {
            await db.run(
              "UPDATE players SET username = ? WHERE id = ?",
              [cleanNewUser, Number(player_id)]
            );
          }
        }

        if (cleanNewPin) {
          if (cleanNewPin === providedOldPin) {
            return NextResponse.json(
              { error: "Vui lòng chọn mã PIN mới khác mã hiện tại." },
              { status: 400 }
            );
          }
          const strength = validatePasswordStrength(cleanNewPin, cleanNewUser || row.username);
          if (!strength.valid) {
            return NextResponse.json(
              { error: strength.message || "Mật khẩu mới chưa đủ an toàn (tối thiểu 6 ký tự)." },
              { status: 400 }
            );
          }
          const hashedPin = hashPassword(cleanNewPin);
          const targetId = Number(player_id);
          await db.transaction(async (tx) => {
            const upd = cleanNewUser
              ? await tx.run(
                  "UPDATE players SET username = ?, pin_code = ?, must_change_pin = 0 WHERE id = ?",
                  [cleanNewUser, hashedPin, targetId]
                )
              : await tx.run(
                  "UPDATE players SET pin_code = ?, must_change_pin = 0 WHERE id = ?",
                  [hashedPin, targetId]
                );
            if (upd.changes !== 1) {
              throw new Error(`Expected 1 updated player row during PIN change, got ${upd.changes}`);
            }
            if (session) {
              await recordAuditLog({
                actorId: session.playerId,
                actorName: session.fullName,
                actorRole: session.accessRole,
                action,
                summary: `Đổi mã PIN cá nhân cho player_id=${targetId} và hoàn tất must_change_pin=0`,
                tx,
              });
            }
          });
          auditRecordedInTx = Boolean(session);
        }
        break;
      }

      // Ban quản lý reset mật khẩu giúp cầu thủ
      case "reset_player_password": {
        const { player_id, new_pin } = payload;
        const cleanPin = String(new_pin ?? "").trim();
        if (cleanPin.startsWith("scrypt$") || !validatePasswordStrength(cleanPin).valid) {
          return NextResponse.json({ error: "PIN tạm không hợp lệ." }, { status: 400 });
        }
        const hashedPin = hashPassword(cleanPin);
        await db.run(
          "UPDATE players SET pin_code = ?, must_change_pin = 1 WHERE id = ?",
          [hashedPin, Number(player_id)]
        );
        break;
      }

      case "delete_player": {
        const playerId = Number(payload.id);
        await ensureFeedbackTableReady();
        await db.transaction(async (tx) => {
          const targetPlayer = await tx.queryOne<{
            id: number;
            full_name: string | null;
            short_name: string | null;
            jersey_number: number | null;
            position: string | null;
          }>(
            `SELECT id, full_name, short_name, jersey_number, position FROM players WHERE id = ? LIMIT 1`,
            [playerId]
          );

          if (targetPlayer) {
            await tx.run(
              `UPDATE player_feedback
               SET player_id = NULL,
                   player_name_snapshot = CASE WHEN player_name_snapshot = '' THEN ? ELSE player_name_snapshot END,
                   player_short_name_snapshot = CASE WHEN player_short_name_snapshot = '' THEN ? ELSE player_short_name_snapshot END,
                   jersey_number_snapshot = COALESCE(jersey_number_snapshot, ?),
                   position_snapshot = CASE WHEN position_snapshot = '' THEN ? ELSE position_snapshot END
               WHERE player_id = ?`,
              [
                targetPlayer.full_name || "",
                targetPlayer.short_name || "",
                targetPlayer.jersey_number ?? null,
                targetPlayer.position || "",
                playerId,
              ]
            );
            await tx.run(
              `UPDATE player_feedback
               SET replied_by_player_id = NULL,
                   replied_by_name_snapshot = CASE WHEN replied_by_name_snapshot = '' THEN ? ELSE replied_by_name_snapshot END
               WHERE replied_by_player_id = ?`,
              [targetPlayer.full_name || "", playerId]
            );
          }

          await tx.run("DELETE FROM players WHERE id = ?", [playerId]);
        });
        break;
      }

      case "upsert_match": {
        const {
          id,
          match_number,
          label,
          match_date,
          kickoff_time,
          venue,
          opponent,
          fee_per_player,
          pitch_cost,
          payer_name,
          team_score,
          opponent_score,
          status,
          notes,
          sync_pitch_expense,
        } = payload;

        const fee = Number(fee_per_player) || 100000;
        const pitchCostNum = Number(pitch_cost) || 0;

        if (id) {
          await db.run(
            `UPDATE matches
            SET match_number = ?, label = ?, match_date = ?, kickoff_time = ?,
                venue = ?, opponent = ?, fee_per_player = ?, pitch_cost = ?,
                payer_name = ?, team_score = ?, opponent_score = ?, status = ?, notes = ?
            WHERE id = ?`,
            [
              Number(match_number) || 1,
              label || `Trận ${match_number}`,
              match_date || "2026-11-03",
              kickoff_time || "19:00",
              venue || "Sân Vĩnh Lộc",
              opponent || "Giao hữu / Nội bộ",
              fee,
              pitchCostNum,
              payer_name || "Tiếng",
              team_score !== "" &&
                team_score !== null &&
                team_score !== undefined
                ? Number(team_score)
                : null,
              opponent_score !== "" &&
                opponent_score !== null &&
                opponent_score !== undefined
                ? Number(opponent_score)
                : null,
              status || "Đã kết thúc",
              notes || "",
              Number(id),
            ]
          );

          if (sync_pitch_expense && pitchCostNum > 0) {
            const existingExp = await db.queryOne<{ id: number }>(
              "SELECT id FROM expenses WHERE match_id = ? AND category = 'Tiền sân'",
              [Number(id)]
            );
            if (existingExp) {
              await db.run(
                `UPDATE expenses
                SET expense_date = ?, description = ?, amount = ?, payer = ?
                WHERE id = ?`,
                [
                  match_date,
                  `Tiền sân ${label}`,
                  pitchCostNum,
                  payer_name || "Tiếng",
                  existingExp.id,
                ]
              );
            } else {
              await db.run(
                `INSERT INTO expenses (expense_date, category, description, amount, payer, match_id)
                VALUES (?, 'Tiền sân', ?, ?, ?, ?)`,
                [
                  match_date,
                  `Tiền sân ${label}`,
                  pitchCostNum,
                  payer_name || "Tiếng",
                  Number(id),
                ]
              );
            }
          }
        } else {
          const maxMatch = await db.queryOne<{ maxNum: number }>(
            "SELECT COALESCE(MAX(match_number), 0) as maxNum FROM matches"
          );
          const nextNum = Number(match_number) || ((maxMatch?.maxNum ?? 0) + 1);
          const dateStr = match_date || new Date().toISOString().slice(0, 10);
          const [, monthStr, dayStr] = dateStr.split("-");
          const computedLabel =
            String(label || "").trim() ||
            `Trận ${nextNum} - ${dayStr}/${Number(monthStr)}`;

          const res = await db.run(
            `INSERT INTO matches (
              match_number, label, match_date, kickoff_time, venue,
              opponent, fee_per_player, pitch_cost, payer_name,
              team_score, opponent_score, status, notes
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              nextNum,
              computedLabel,
              dateStr,
              kickoff_time || "19:00",
              venue || "Sân Vĩnh Lộc",
              opponent || "Giao hữu / Nội bộ",
              fee,
              pitchCostNum,
              payer_name || "Tiếng",
              team_score !== "" &&
                team_score !== null &&
                team_score !== undefined
                ? Number(team_score)
                : null,
              opponent_score !== "" &&
                opponent_score !== null &&
                opponent_score !== undefined
                ? Number(opponent_score)
                : null,
              status || "Sắp diễn ra",
              notes || "",
            ]
          );

          const newMatchId = Number(res.lastInsertRowid);
          fixtureId = newMatchId;
          const allPlayers = await db.query<{ id: number }>(
            "SELECT id FROM players"
          );
          for (const p of allPlayers) {
            await db.run(
              `INSERT OR IGNORE INTO match_attendances (
                match_id, player_id, rsvp_status, walk_in, attended, paid, amount, collected_by, note
              )
              VALUES (?, ?, 'none', 0, 0, 0, 0, '', '')`,
              [newMatchId, p.id]
            );
          }

          if (sync_pitch_expense && pitchCostNum > 0) {
            await db.run(
              `INSERT INTO expenses (expense_date, category, description, amount, payer, match_id)
              VALUES (?, 'Tiền sân', ?, ?, ?, ?)`,
              [
                dateStr,
                `Tiền sân trận tuần ${nextNum} (${computedLabel})`,
                pitchCostNum,
                payer_name || "Tiếng",
                newMatchId,
              ]
            );
          }
        }
        break;
      }

      case "delete_match": {
        const { id } = payload;
        await db.run("DELETE FROM expenses WHERE match_id = ?", [Number(id)]);
        await db.run("DELETE FROM matches WHERE id = ?", [Number(id)]);
        break;
      }

      // Chuyển nhanh trạng thái trận đấu: "Sắp diễn ra" <-> "Đã kết thúc"
      case "set_match_status": {
        const { match_id, status, team_score, opponent_score } = payload;
        if (!match_id) {
          return NextResponse.json(
            { error: "Thiếu mã trận đấu" },
            { status: 400 }
          );
        }
        const newStatus =
          status === "Sắp diễn ra" ? "Sắp diễn ra" : "Đã kết thúc";
        if (team_score !== undefined || opponent_score !== undefined) {
          await db.run(
            `UPDATE matches
            SET status = ?,
                team_score = ?,
                opponent_score = ?
            WHERE id = ?`,
            [
              newStatus,
              team_score !== "" && team_score !== null && team_score !== undefined
                ? Number(team_score)
                : null,
              opponent_score !== "" &&
                opponent_score !== null &&
                opponent_score !== undefined
                ? Number(opponent_score)
                : null,
              Number(match_id),
            ]
          );
        } else {
          await db.run("UPDATE matches SET status = ? WHERE id = ?", [
            newStatus,
            Number(match_id),
          ]);
        }
        break;
      }

      // Ghi nhanh Chi Tiền Sân tiện lợi cho Ban Quản Lý
      case "quick_pitch_expense": {
        const { match_id, venue, pitch_cost, payer_name, expense_date } =
          payload || {};
        const costCheck = parseNonNegativeIntVnd(
          pitch_cost,
          "Chi phí tiền sân"
        );
        if (!costCheck.ok) {
          return NextResponse.json({ error: costCheck.error }, { status: 400 });
        }
        const costNum = costCheck.value;
        const cleanVenue = String(venue || "Sân Vĩnh Lộc").trim();
        const shortVenue = cleanVenue.replace(/^Sân\s+/i, "");
        const rawPayer = String(payer_name || "Tiếng").trim();
        const formattedPayer = rawPayer.includes("-")
          ? rawPayer
          : `${rawPayer} - ${shortVenue}`;

        const hasMatchId =
          match_id !== undefined && match_id !== null && match_id !== "";

        if (hasMatchId) {
          const matchIdCheck = parsePositiveIntId(match_id, "Mã trận đấu");
          if (!matchIdCheck.ok) {
            return NextResponse.json(
              { error: matchIdCheck.error },
              { status: 400 }
            );
          }

          const mRow = await db.queryOne<{
            id: number;
            match_number: number;
            label: string;
            match_date: string;
          }>(
            "SELECT id, match_number, label, match_date FROM matches WHERE id = ?",
            [matchIdCheck.value]
          );

          if (!mRow) {
            return NextResponse.json(
              { error: "Không tìm thấy trận đấu." },
              { status: 404 }
            );
          }

          const desc = `Tiền sân trận tuần ${mRow.match_number} - ${mRow.label.replace(/^Trận\s+\d+\s*-\s*/i, "")}`;

          await db.transaction(async (tx) => {
            await tx.run(
              `UPDATE matches
              SET venue = ?, pitch_cost = ?, payer_name = ?
              WHERE id = ?`,
              [cleanVenue, costNum, formattedPayer, mRow.id]
            );

            const existingExp = await tx.queryOne<{ id: number }>(
              `SELECT id FROM expenses
               WHERE match_id = ? AND category = 'Tiền sân'
               ORDER BY id ASC
               LIMIT 1`,
              [mRow.id]
            );

            if (existingExp) {
              await tx.run(
                `UPDATE expenses
                SET expense_date = ?, description = ?, amount = ?, payer = ?, match_id = ?
                WHERE id = ?`,
                [
                  mRow.match_date,
                  desc,
                  costNum,
                  formattedPayer,
                  mRow.id,
                  existingExp.id,
                ]
              );
            } else if (costNum > 0) {
              await tx.run(
                `INSERT INTO expenses (expense_date, category, description, amount, payer, match_id)
                VALUES (?, 'Tiền sân', ?, ?, ?, ?)`,
                [
                  mRow.match_date,
                  desc,
                  costNum,
                  formattedPayer,
                  mRow.id,
                ]
              );
            }
          });
        } else if (costNum > 0) {
          const dStr =
            String(expense_date || "").trim() ||
            new Date().toISOString().slice(0, 10);
          const [, mm, dd] = dStr.split("-");
          await db.run(
            `INSERT INTO expenses (expense_date, category, description, amount, payer, match_id)
            VALUES (?, 'Tiền sân', ?, ?, ?, NULL)`,
            [
              dStr,
              `Tiền sân ${cleanVenue} ngày ${dd}/${Number(mm)}`,
              costNum,
              formattedPayer,
            ]
          );
        }
        break;
      }

      // PHẦN 1: ĐIỂM DANH BÁO LỊCH TUẦN (Cầu thủ tự báo hoặc Quản lý điểm danh trước trận)
      case "set_rsvp": {
        const { match_id, player_id, rsvp_status, note } = payload;
        const validRsvp =
          rsvp_status === "registered" || rsvp_status === "absent_notice"
            ? rsvp_status
            : "none";

        const saveRsvp = (connection: AsyncDbTx) => connection.run(
          `INSERT INTO match_attendances (
            match_id, player_id, rsvp_status, walk_in, attended, paid, amount, collected_by, note
          )
          VALUES (?, ?, ?, 0, 0, 0, 0, '', ?)
          ON CONFLICT(match_id, player_id)
          DO UPDATE SET
            rsvp_status = excluded.rsvp_status,
            note = COALESCE(NULLIF(excluded.note, ''), match_attendances.note)`,
          [
            Number(match_id),
            Number(player_id),
            validRsvp,
            String(note || ""),
          ]
        );

        if (validatedMember?.access_role === "manager") {
          await saveRsvp(db);
        } else {
          const saved = await db.transaction(async (tx) => {
            const match = await tx.queryOne<{ status: string }>(
              "SELECT status FROM matches WHERE id = ?", [Number(match_id)]
            );
            if (!match || !isUpcomingMatch(match)) return false;
            await saveRsvp(tx);
            return true;
          });
          if (!saved) {
            return NextResponse.json(
              { error: "Trận này không còn mở điểm danh. Vui lòng tải lại lịch thi đấu." },
              { status: 409, headers: { "Cache-Control": "no-store" } }
            );
          }
        }
        break;
      }

      // PHẦN 2: THU TIỀN TRẬN (Dành riêng cho 2-3 người có trách nhiệm quản lý thu tiền)
      case "collect_match_fee": {
        const {
          match_id,
          player_id,
          attended,
          paid,
          amount,
          walk_in,
          collected_by,
          note,
        } = payload || {};

        const matchIdCheck = parsePositiveIntId(match_id, "Mã trận đấu");
        if (!matchIdCheck.ok) {
          return NextResponse.json(
            { error: matchIdCheck.error },
            { status: 400 }
          );
        }
        const playerIdCheck = parsePositiveIntId(player_id, "Mã cầu thủ");
        if (!playerIdCheck.ok) {
          return NextResponse.json(
            { error: playerIdCheck.error },
            { status: 400 }
          );
        }

        const matchRow = await db.queryOne<{
          id: number;
          fee_per_player: number;
        }>("SELECT id, fee_per_player FROM matches WHERE id = ?", [
          matchIdCheck.value,
        ]);
        if (!matchRow) {
          return NextResponse.json(
            { error: "Không tìm thấy trận đấu." },
            { status: 404 }
          );
        }

        const playerRow = await db.queryOne<{ id: number }>(
          "SELECT id FROM players WHERE id = ?",
          [playerIdCheck.value]
        );
        if (!playerRow) {
          return NextResponse.json(
            { error: "Không tìm thấy cầu thủ." },
            { status: 404 }
          );
        }

        const defaultFee = matchRow.fee_per_player ?? 100000;

        // Chuẩn hóa 3 trạng thái độc lập: Attended và Paid hoàn toàn độc lập
        const feeCheck = parseMatchFeeFlagsAndAmount({
          attended,
          paid,
          walk_in,
          amount,
          defaultFee,
        });
        if (!feeCheck.ok) {
          return NextResponse.json({ error: feeCheck.error }, { status: 400 });
        }
        const { isPaid, isAttended, finalAmount, isWalkIn } = feeCheck.value;

        await db.run(
          `INSERT INTO match_attendances (
            match_id, player_id, rsvp_status, walk_in, attended, paid, amount, collected_by, note
          )
          VALUES (?, ?, 'none', ?, ?, ?, ?, ?, ?)
          ON CONFLICT(match_id, player_id)
          DO UPDATE SET
            walk_in = CASE WHEN excluded.walk_in = 1 THEN 1 ELSE match_attendances.walk_in END,
            attended = excluded.attended,
            paid = excluded.paid,
            amount = excluded.amount,
            collected_by = CASE WHEN excluded.collected_by != '' THEN excluded.collected_by ELSE match_attendances.collected_by END,
            note = CASE WHEN excluded.note != '' THEN excluded.note ELSE match_attendances.note END`,
          [
            matchIdCheck.value,
            playerIdCheck.value,
            isWalkIn,
            isAttended,
            isPaid,
            finalAmount,
            String(collected_by || "Tiếng"),
            String(note || ""),
          ]
        );
        break;
      }

      // THU TIỀN HÀNG LOẠT (Lưu tạm trên máy trước khi bấm lưu 1 lần theo transaction batch)
      case "collect_match_fees_batch": {
        const { match_id, collected_by, items, idempotency_key } =
          payload || {};
        void idempotency_key;
        const matchIdCheck = parsePositiveIntId(match_id, "Mã trận đấu");
        if (!matchIdCheck.ok) {
          return NextResponse.json(
            { error: matchIdCheck.error },
            { status: 400 }
          );
        }
        if (!Array.isArray(items) || items.length === 0) {
          break; // Không có thay đổi nào cần lưu
        }

        const matchRow = await db.queryOne<{
          id: number;
          fee_per_player: number;
        }>("SELECT id, fee_per_player FROM matches WHERE id = ?", [
          matchIdCheck.value,
        ]);
        if (!matchRow) {
          return NextResponse.json(
            { error: "Không tìm thấy trận đấu." },
            { status: 404 }
          );
        }
        const defaultFee = matchRow.fee_per_player ?? 100000;
        const collector = String(collected_by || "Tiếng").trim();

        const sql = `INSERT INTO match_attendances (
          match_id, player_id, rsvp_status, walk_in, attended, paid, amount, collected_by, note
        )
        VALUES (?, ?, 'none', ?, ?, ?, ?, ?, ?)
        ON CONFLICT(match_id, player_id)
        DO UPDATE SET
          walk_in = CASE WHEN excluded.walk_in = 1 THEN 1 ELSE match_attendances.walk_in END,
          attended = excluded.attended,
          paid = excluded.paid,
          amount = excluded.amount,
          collected_by = CASE WHEN excluded.collected_by != '' THEN excluded.collected_by ELSE match_attendances.collected_by END,
          note = CASE WHEN excluded.note != '' THEN excluded.note ELSE match_attendances.note END`;

        const verifiedPlayerIds = new Set<number>();
        const statements: Array<{ sql: string; params: unknown[] }> = [];
        for (const item of items) {
          const playerIdCheck = parsePositiveIntId(
            item?.player_id,
            "Mã cầu thủ"
          );
          if (!playerIdCheck.ok) {
            return NextResponse.json(
              { error: playerIdCheck.error },
              { status: 400 }
            );
          }
          const playerId = playerIdCheck.value;

          if (!verifiedPlayerIds.has(playerId)) {
            const playerRow = await db.queryOne<{ id: number }>(
              "SELECT id FROM players WHERE id = ?",
              [playerId]
            );
            if (!playerRow) {
              return NextResponse.json(
                { error: `Không tìm thấy cầu thủ (ID: ${playerId}).` },
                { status: 404 }
              );
            }
            verifiedPlayerIds.add(playerId);
          }

          if (item.remove) {
            statements.push({
              sql: `UPDATE match_attendances
                    SET attended = 0, paid = 0, amount = 0, rsvp_status = 'absent_notice'
                    WHERE match_id = ? AND player_id = ?`,
              params: [matchIdCheck.value, playerId],
            });
            continue;
          }

          // Chuẩn hóa 3 trạng thái độc lập: Không tự động coi Paid là Attended
          const feeCheck = parseMatchFeeFlagsAndAmount({
            attended: item.attended,
            paid: item.paid,
            walk_in: item.walk_in,
            amount: item.amount,
            defaultFee,
          });
          if (!feeCheck.ok) {
            return NextResponse.json(
              { error: feeCheck.error },
              { status: 400 }
            );
          }
          const { isPaid, isAttended, finalAmount, isWalkIn } = feeCheck.value;

          statements.push({
            sql,
            params: [
              matchIdCheck.value,
              playerId,
              isWalkIn,
              isAttended,
              isPaid,
              finalAmount,
              collector,
              String(item.note || ""),
            ],
          });
        }

        if (statements.length > 0) {
          await db.batch(statements);
        }
        break;
      }

      // Thêm cầu thủ không đăng ký trước (Walk-in: thành viên có sẵn hoặc khách/cầu thủ mới) vào danh sách tham gia & thu tiền
      case "add_walkin_player": {
        const {
          match_id,
          player_id,
          new_player_name,
          amount,
          paid,
          collected_by,
        } = payload;

        const matchRow = await db.queryOne<{ fee_per_player: number }>(
          "SELECT fee_per_player FROM matches WHERE id = ?",
          [Number(match_id)]
        );
        const defaultFee = matchRow?.fee_per_player ?? 100000;
        const feeAmount =
          amount !== undefined && amount !== null && amount !== ""
            ? Number(amount)
            : defaultFee;
        const isPaid = paid === undefined ? 1 : Number(paid) === 1 ? 1 : 0;

        let targetPlayerId = Number(player_id) || 0;

        if (!targetPlayerId && String(new_player_name || "").trim()) {
          const cleanName = String(new_player_name).trim();
          const derivedShort =
            cleanName.split(/\s+/).slice(-1)[0] || cleanName;
          const maxRow = await db.queryOne<{ maxOrder: number }>(
            "SELECT COALESCE(MAX(code_order), 0) as maxOrder FROM players"
          );
          const res = await db.run(
            `INSERT INTO players (
              code_order, full_name, short_name, jersey_number,
              position, phone, role, access_role, pin_code, must_change_pin, status, notes
            )
            VALUES (?, ?, ?, NULL, 'Đa năng', '', 'Thành viên', 'player', ?, 1, 'Đang sinh hoạt', 'Bổ sung trực tiếp tại sân')`,
            [
              ((maxRow?.maxOrder ?? 0) + 1),
              cleanName,
              derivedShort,
              unissuedPinHash(),
            ]
          );
          targetPlayerId = Number(res.lastInsertRowid);
        }

        if (!targetPlayerId) {
          return NextResponse.json(
            { error: "Vui lòng chọn cầu thủ hoặc nhập tên cầu thủ tham gia" },
            { status: 400 }
          );
        }

        await db.run(
          `INSERT INTO match_attendances (
            match_id, player_id, rsvp_status, walk_in, attended, paid, amount, collected_by, note
          )
          VALUES (?, ?, 'none', 1, 1, ?, ?, ?, 'Tham gia không đăng ký trước')
          ON CONFLICT(match_id, player_id)
          DO UPDATE SET
            walk_in = 1,
            attended = 1,
            paid = excluded.paid,
            amount = excluded.amount,
            collected_by = excluded.collected_by,
            note = 'Tham gia không đăng ký trước'`,
          [
            Number(match_id),
            targetPlayerId,
            isPaid,
            isPaid ? feeAmount : 0,
            String(collected_by || "Tiếng"),
          ]
        );
        break;
      }

      case "upsert_expense": {
        const error = await saveFinanceTransaction(async (targetDb) => {
          const {
            id,
            expense_date,
            category,
            description,
            amount,
            payer,
            match_id,
          } = payload || {};

          const amountCheck = parseNonNegativeIntVnd(amount, "Số tiền chi");
          if (!amountCheck.ok) {
            return NextResponse.json(
              { error: amountCheck.error },
              { status: 400 }
            );
          }

          let validMatchId: number | null = null;
          if (match_id !== undefined && match_id !== null && match_id !== "") {
            const matchIdCheck = parsePositiveIntId(match_id, "Mã trận đấu");
            if (!matchIdCheck.ok) {
              return NextResponse.json(
                { error: matchIdCheck.error },
                { status: 400 }
              );
            }
            const matchRow = await targetDb.queryOne<{ id: number }>(
              "SELECT id FROM matches WHERE id = ?",
              [matchIdCheck.value]
            );
            if (!matchRow) {
              return NextResponse.json(
                { error: "Không tìm thấy trận đấu." },
                { status: 404 }
              );
            }
            validMatchId = matchIdCheck.value;
          }

          if (id !== undefined && id !== null && id !== "") {
            const idCheck = parsePositiveIntId(id, "Mã khoản chi");
            if (!idCheck.ok) {
              return NextResponse.json({ error: idCheck.error }, { status: 400 });
            }
            await targetDb.run(
              `UPDATE expenses
              SET expense_date = ?, category = ?, description = ?, amount = ?, payer = ?, match_id = ?
              WHERE id = ?`,
              [
                expense_date || "2026-11-03",
                category || "Tiền sân",
                description || "",
                amountCheck.value,
                payer || "",
                validMatchId,
                idCheck.value,
              ]
            );
          } else {
            await targetDb.run(
              `INSERT INTO expenses (expense_date, category, description, amount, payer, match_id)
              VALUES (?, ?, ?, ?, ?, ?)`,
              [
                expense_date || new Date().toISOString().slice(0, 10),
                category || "Tiền sân",
                description || "",
                amountCheck.value,
                payer || "",
                validMatchId,
              ]
            );
          }
          return undefined;
        });
        if (error) return error;
        break;
      }

      case "delete_expense": {
        const { id } = payload;
        await db.run("DELETE FROM expenses WHERE id = ?", [Number(id)]);
        break;
      }

      case "upsert_other_income": {
        const error = await saveFinanceTransaction(async (targetDb) => {
          const { id, income_date, contributor, amount, fund_type, note, sponsor_id } =
            payload || {};
          const amountCheck = parseNonNegativeIntVnd(amount, "Số tiền thu");
          if (!amountCheck.ok) {
            return NextResponse.json(
              { error: amountCheck.error },
              { status: 400 }
            );
          }
          const sponsorCheck = await validateSponsorIdForIncome(targetDb, sponsor_id);
          if (!sponsorCheck.ok) {
            return NextResponse.json({ error: sponsorCheck.error }, { status: 400 });
          }
          if (id !== undefined && id !== null && id !== "") {
            const idCheck = parsePositiveIntId(id, "Mã khoản thu");
            if (!idCheck.ok) {
              return NextResponse.json({ error: idCheck.error }, { status: 400 });
            }
            if (sponsorCheck.columnSupported) {
              await targetDb.run(
                `UPDATE other_incomes
                SET income_date = ?, contributor = ?, amount = ?, fund_type = ?, note = ?, sponsor_id = ?
                WHERE id = ?`,
                [
                  income_date || "2026-11-03",
                  contributor || "",
                  amountCheck.value,
                  fund_type || "Quỹ sinh hoạt",
                  note || "",
                  sponsorCheck.sponsorId,
                  idCheck.value,
                ]
              );
            } else {
              await targetDb.run(
                `UPDATE other_incomes
                SET income_date = ?, contributor = ?, amount = ?, fund_type = ?, note = ?
                WHERE id = ?`,
                [
                  income_date || "2026-11-03",
                  contributor || "",
                  amountCheck.value,
                  fund_type || "Quỹ sinh hoạt",
                  note || "",
                  idCheck.value,
                ]
              );
            }
          } else {
            if (sponsorCheck.columnSupported) {
              await targetDb.run(
                `INSERT INTO other_incomes (income_date, contributor, amount, fund_type, note, sponsor_id)
                VALUES (?, ?, ?, ?, ?, ?)`,
                [
                  income_date || new Date().toISOString().slice(0, 10),
                  contributor || "",
                  amountCheck.value,
                  fund_type || "Quỹ sinh hoạt",
                  note || "",
                  sponsorCheck.sponsorId,
                ]
              );
            } else {
              await targetDb.run(
                `INSERT INTO other_incomes (income_date, contributor, amount, fund_type, note)
                VALUES (?, ?, ?, ?, ?)`,
                [
                  income_date || new Date().toISOString().slice(0, 10),
                  contributor || "",
                  amountCheck.value,
                  fund_type || "Quỹ sinh hoạt",
                  note || "",
                ]
              );
            }
          }
          return undefined;
        });
        if (error) return error;
        break;
      }

      case "delete_other_income": {
        const { id } = payload;
        await db.run("DELETE FROM other_incomes WHERE id = ?", [Number(id)]);
        break;
      }

      case "update_settings": {
        const rawPayload =
          payload && typeof payload === "object"
            ? (payload as Record<string, unknown>)
            : {};
        const hasOwn = (key: string) =>
          Object.prototype.hasOwnProperty.call(rawPayload, key) &&
          rawPayload[key] !== undefined;

        const SETTINGS_UPDATERS: ReadonlyArray<{
          key: string;
          column: string;
          normalize: (val: unknown) => unknown;
        }> = [
          {
            key: "team_name",
            column: "team_name",
            normalize: (v) => String(v ?? "").trim() || "Đội Bóng HĐH Gò Nổi",
          },
          {
            key: "short_name",
            column: "short_name",
            normalize: (v) => String(v ?? "").trim() || "FC HĐH GÒ NỔI",
          },
          {
            key: "default_match_fee",
            column: "default_match_fee",
            normalize: (v) => Number(v) || 100000,
          },
          {
            key: "bank_bin",
            column: "bank_bin",
            normalize: (v) => String(v ?? "").trim() || "970422",
          },
          {
            key: "bank_name",
            column: "bank_name",
            normalize: (v) => String(v ?? "").trim() || "MB Bank",
          },
          {
            key: "bank_account_no",
            column: "bank_account_no",
            normalize: (v) => String(v ?? ""),
          },
          {
            key: "bank_account_name",
            column: "bank_account_name",
            normalize: (v) => String(v ?? "").trim() || "NGUYEN THE TIENG",
          },
          {
            key: "tournament_fund_reserve",
            column: "tournament_fund_reserve",
            normalize: (v) => Number(v) || 0,
          },
          {
            key: "tournament_fund_note",
            column: "tournament_fund_note",
            normalize: (v) => String(v ?? ""),
          },
          {
            key: "fanpage_url",
            column: "fanpage_url",
            normalize: (v) => String(v ?? ""),
          },
        ];

        const setClauses: string[] = [];
        const params: unknown[] = [];
        for (const field of SETTINGS_UPDATERS) {
          if (hasOwn(field.key)) {
            setClauses.push(`${field.column} = ?`);
            params.push(field.normalize(rawPayload[field.key]));
          }
        }

        if (setClauses.length > 0) {
          await db.run(
            `UPDATE team_settings SET ${setClauses.join(", ")} WHERE id = 1`,
            params
          );
        }
        break;
      }

      case "upsert_club_post": {
        await ensureClubPostsReady(db);
        const {
          id,
          category,
          title,
          summary,
          publishedDate,
          author,
          featuredImage,
          galleryImages,
          readingTime,
          paragraphs,
          quote,
          highlights,
          eventYear,
          event_year,
          taggedPlayerNames,
          tagged_players,
        } = payload;

        const cleanTitle = String(title || "").trim();
        if (!cleanTitle) {
          return NextResponse.json(
            { error: "Vui lòng nhập tiêu đề bài viết" },
            { status: 400 }
          );
        }

        const CATEGORY_META: Record<
          string,
          { label: string; badgeClass: string }
        > = {
          giaidau: {
            label: "Giải Đấu & Phong Trào",
            badgeClass: "bg-amber-500/20 text-amber-300 border-amber-500/40",
          },
          giaoluu: {
            label: "Giao Lưu Kết Nối",
            badgeClass: "bg-sky-500/20 text-sky-300 border-sky-500/40",
          },
          cauthu: {
            label: "Cầu Thủ Gò Nổi",
            badgeClass: "bg-emerald-500/20 text-emerald-300 border-emerald-500/40",
          },
          taitro: {
            label: "Đồng Hành & Tài Trợ",
            badgeClass: "bg-purple-500/20 text-purple-300 border-purple-500/40",
          },
          anhbia: {
            label: "Ảnh Bìa & Khí Thế",
            badgeClass: "bg-yellow-500/20 text-yellow-300 border-yellow-500/40",
          },
        };

        const catKey =
          typeof category === "string" && CATEGORY_META[category]
            ? category
            : "giaidau";
        const catMeta = CATEGORY_META[catKey];

        // Tự động chuyển đổi ảnh bìa bài viết sang chuẩn WebP trước khi lưu
        const webpFeaturedImage = await ensureWebpDataUrlServer(
          String(
            featuredImage || "/images/hinhanh-webp/anhbia/DSC06734.webp"
          ),
          { maxWidth: 1280, maxHeight: 960, quality: 84 }
        );

        // Tự động chuyển đổi toàn bộ danh sách ảnh gallery sang chuẩn WebP
        const rawGallery = Array.isArray(galleryImages)
          ? galleryImages.map(String).filter(Boolean)
          : [];
        const webpGallery: string[] = [];
        for (const gImg of rawGallery) {
          const converted = await ensureWebpDataUrlServer(gImg, {
            maxWidth: 1280,
            maxHeight: 960,
            quality: 84,
          });
          if (converted) webpGallery.push(converted);
        }

        const postId =
          String(id || "").trim() || `post-${Date.now()}`;
        const slug =
          cleanTitle
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .replace(/đ/g, "d")
            .replace(/Đ/g, "d")
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-|-$/g, "") || postId;

        const cleanParagraphs = Array.isArray(paragraphs)
          ? paragraphs.map((p) => String(p).trim()).filter(Boolean)
          : String(paragraphs || "")
              .split(/\n+/)
              .map((p) => p.trim())
              .filter(Boolean);

        const cleanHighlights = Array.isArray(highlights)
          ? highlights.map((h) => String(h).trim()).filter(Boolean)
          : String(highlights || "")
              .split(/\n+/)
              .map((h) => h.trim())
              .filter(Boolean);

        const suppliedYear = String(eventYear || event_year || "").trim();
        const finalYear = /^\d{4}$/.test(suppliedYear) ? suppliedYear : "";
        const rawTagged = Array.isArray(taggedPlayerNames)
          ? taggedPlayerNames
          : Array.isArray(tagged_players)
          ? tagged_players
          : [];
        const cleanTagged = rawTagged.map(String).map((s) => s.trim()).filter(Boolean);

        await db.run(
          `INSERT INTO club_posts (
            id, category, category_label, category_badge_class,
            title, slug, summary, published_date, author,
            featured_image, gallery_images_json, reading_time,
            paragraphs_json, quote, highlights_json,
            event_year, tagged_players_json
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            category = excluded.category,
            category_label = excluded.category_label,
            category_badge_class = excluded.category_badge_class,
            title = excluded.title,
            slug = excluded.slug,
            summary = excluded.summary,
            published_date = excluded.published_date,
            author = excluded.author,
            featured_image = excluded.featured_image,
            gallery_images_json = excluded.gallery_images_json,
            reading_time = excluded.reading_time,
            paragraphs_json = excluded.paragraphs_json,
            quote = excluded.quote,
            highlights_json = excluded.highlights_json,
            event_year = excluded.event_year,
            tagged_players_json = excluded.tagged_players_json`,
          [
            postId,
            catKey,
            catMeta.label,
            catMeta.badgeClass,
            cleanTitle,
            slug,
            String(summary || cleanParagraphs[0] || "").trim(),
            String(publishedDate || new Date().toISOString().slice(0, 10)),
            String(author || session?.fullName || "Ban Quản Lý FC HĐH Gò Nổi"),
            webpFeaturedImage,
            JSON.stringify(webpGallery),
            String(readingTime || "3 phút đọc"),
            JSON.stringify(
              cleanParagraphs.length > 0
                ? cleanParagraphs
                : [String(summary || cleanTitle)]
            ),
            String(quote || "").trim(),
            JSON.stringify(cleanHighlights),
            finalYear,
            JSON.stringify(cleanTagged),
          ]
        );
        break;
      }

      case "delete_club_post": {
        await ensureClubPostsReady(db);
        const { id } = payload;
        if (!id) {
          return NextResponse.json(
            { error: "Thiếu mã bài viết cần xóa" },
            { status: 400 }
          );
        }
        await db.run("DELETE FROM club_posts WHERE id = ?", [String(id)]);
        break;
      }

      // QUẢN LÝ ĐƠN VỊ TÀI TRỢ & ĐỐI TÁC
      case "upsert_sponsor": {
        await ensureSponsorsReady(db);
        const {
          id,
          name,
          tier,
          logo_url,
          banner_url,
          website_url,
          description,
          start_date,
          end_date,
          display_positions,
          is_active,
          sort_order,
          note,
        } = payload;

        if (!name || !String(name).trim()) {
          return NextResponse.json(
            { error: "Tên đơn vị tài trợ không được để trống" },
            { status: 400 }
          );
        }

        let finalLogo = logo_url || "";
        let finalBanner = banner_url || "";
        if (finalLogo && finalLogo.startsWith("data:image/")) {
          finalLogo = await ensureWebpDataUrlServer(finalLogo, { maxWidth: 600 });
        }
        if (finalBanner && finalBanner.startsWith("data:image/")) {
          finalBanner = await ensureWebpDataUrlServer(finalBanner, { maxWidth: 1600 });
        }

        const positionsJson = JSON.stringify(
          Array.isArray(display_positions)
            ? display_positions
            : ["home_banner", "home_partners"]
        );
        const activeVal = is_active === false || is_active === 0 ? 0 : 1;
        const sortOrderNum = Number(sort_order) || 0;

        if (id) {
          await db.run(
            `UPDATE sponsors
             SET name = ?, tier = ?, logo_url = ?, banner_url = ?, website_url = ?,
                 description = ?, start_date = ?, end_date = ?, display_positions_json = ?,
                 is_active = ?, sort_order = ?, note = ?
             WHERE id = ?`,
            [
              String(name).trim(),
              tier || "partner",
              finalLogo,
              finalBanner,
              website_url || "",
              description || "",
              start_date || "",
              end_date || "",
              positionsJson,
              activeVal,
              sortOrderNum,
              note || "",
              Number(id),
            ]
          );
        } else {
          await db.run(
            `INSERT INTO sponsors (
              name, tier, logo_url, banner_url, website_url, description,
              start_date, end_date, display_positions_json, is_active, sort_order, note
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              String(name).trim(),
              tier || "partner",
              finalLogo,
              finalBanner,
              website_url || "",
              description || "",
              start_date || "",
              end_date || "",
              positionsJson,
              activeVal,
              sortOrderNum,
              note || "",
            ]
          );
        }
        break;
      }

      case "delete_sponsor": {
        await ensureSponsorsReady(db);
        const { id } = payload;
        if (!id) {
          return NextResponse.json(
            { error: "Thiếu ID đơn vị tài trợ cần xóa" },
            { status: 400 }
          );
        }
        await db.run("DELETE FROM sponsors WHERE id = ?", [Number(id)]);
        break;
      }

      case "reset_to_excel": {
        await seedAsyncInitialDataIfNeeded(db, true);
        break;
      }

      default:
        return NextResponse.json(
          { error: `Hành động không hợp lệ: ${action}` },
          { status: 400 }
        );
    }

    if (session && !auditRecordedInTx) {
      await recordAuditLog({
        actorId: session.playerId,
        actorName: session.fullName,
        actorRole: session.accessRole,
        action,
        summary: `Thực hiện thao tác ${action}`,
      });
    }

    // A failed cache purge must never turn a committed write into a retry.
    if (process.env.NODE_ENV === "production") {
      try {
        revalidatePath("/");
      } catch {
        console.warn("Public home refresh deferred to scheduled revalidation");
      }
    }

    const updated = await getFullAppData();
    if (notify && fixtureId) {
      const current = updated.matches.find(m => m.id === fixtureId);
      const notice = scheduleNotice(previous ?? undefined, current);
      if (notice && (current || action === "delete_match")) {
        after(async () => {
          try { await sendSchedule(db, notice); }
          catch { console.warn("Schedule notification delivery unavailable"); }
        });
      }
    }
    const responseData =
      validatedMember &&
      (validatedMember.access_role !== "manager" || session?.accessRole !== "manager")
        ? sanitizeDataForPlayer(updated, validatedMember.id)
        : updated;
    const res = NextResponse.json(responseData, {
      headers: { "Cache-Control": "no-store" },
    });

    // Nếu vừa đổi mật khẩu của chính mình, cấp lại session token mới với vân tay mật khẩu mới từ DB
    if (action === "change_own_password" && session) {
      const updatedPlayer = await db.queryOne<Player>(
        `SELECT ${AUTH_PLAYER_PROFILE_COLUMNS} FROM players WHERE id = ? LIMIT 1`,
        [session.playerId]
      );
      if (updatedPlayer) {
        const token = createSessionToken(updatedPlayer, 24 * 7);
        res.cookies.set({
          name: SESSION_COOKIE_NAME,
          value: token,
          maxAge: 7 * 24 * 3600,
          path: "/",
          httpOnly: true,
          sameSite: "lax",
          secure: process.env.NODE_ENV === "production",
        });
      }
    }

    return res;
  } catch (error) {
    if (error instanceof MediaValidationError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status }
      );
    }
    console.error("POST /api/team error:", error);
    return NextResponse.json(
      { error: "Đã xảy ra lỗi khi lưu dữ liệu" },
      { status: 500 }
    );
  }
}
