import { NextRequest, NextResponse } from "next/server";
import { requirePlayerSession, verifyCsrfOrigin } from "@/lib/auth";
import { getAsyncDb } from "@/lib/db";
import { classifyPlayerStatus } from "@/lib/teamStatistics";
import { ensureDevices, pushConfig, validDevice } from "@/lib/schedulePush";

function reply(body: object, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

export async function POST(req: NextRequest) {
  if (
    !verifyCsrfOrigin(req) ||
    !req.headers.get("content-type")?.startsWith("application/json")
  )
    return reply({}, 403);
  try {
    const user = await requirePlayerSession(req);
    if (!user.authorized || !user.player) return reply({}, 403);
    const id = user.player.id;
    const raw = await req.text();
    if (raw.length > 4096) return reply({}, 413);
    const { action, device } = JSON.parse(raw);
    if (
      !["check", "enable", "disable"].includes(action) ||
      ((action !== "check" || device) && !validDevice(device))
    )
      return reply({}, 400);
    const db = getAsyncDb();
    const active = classifyPlayerStatus(user.player.status) === "active";
    const config = pushConfig();
    if (action === "check" && !device)
      return reply({ publicKey: active && config?.publicKey, enabled: false });
    await ensureDevices(db);
    const { endpoint, keys } = device;
    const params = [id, endpoint, keys.auth];
    if (action === "disable") {
      await db.run(
        "DELETE FROM schedule_devices WHERE player_id=? AND endpoint=? AND auth=?",
        params,
      );
      return reply({ enabled: false });
    }
    if (action === "check") {
      const found = await db.queryOne(
        "SELECT 1 FROM schedule_devices WHERE player_id=? AND endpoint=? AND auth=?",
        params,
      );
      return reply({
        publicKey: active && config?.publicKey,
        enabled: !!found,
      });
    }
    if (!active || !config) return reply({}, 403);
    const result = await db.run(
      `INSERT INTO schedule_devices(player_id,endpoint,auth,p256dh,registered_at)
      SELECT ?,?,?,?,? WHERE (SELECT COUNT(*) FROM schedule_devices WHERE player_id=? AND endpoint<>?) < 5
      ON CONFLICT(endpoint) DO UPDATE SET player_id=excluded.player_id,auth=excluded.auth,
      p256dh=excluded.p256dh,registered_at=excluded.registered_at`,
      [...params, keys.p256dh, Date.now(), id, endpoint],
    );
    return result.changes ? reply({ enabled: true }) : reply({}, 409);
  } catch (error) {
    return reply({}, error instanceof SyntaxError ? 400 : 503);
  }
}
