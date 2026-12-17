import { NextRequest, NextResponse } from "next/server";
import { requireManagerSession } from "@/lib/auth";
import { getAsyncDb } from "@/lib/db";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store", Vary: "Cookie" };

export async function GET(req: NextRequest) {
  try {
    const auth = await requireManagerSession(req);
    if (!auth.authorized) {
      return NextResponse.json({ error: auth.error }, { status: auth.status, headers });
    }

    // A cleared flag alone is not evidence that this member changed their PIN.
    const rows = await getAsyncDb().query<{
      id: number; state: string; changed_at: string | null;
    }>(`WITH changes AS (
      SELECT actor_id, actor_name, MAX(created_at) AS changed_at
      FROM audit_logs WHERE action = 'change_own_password'
      GROUP BY actor_id, actor_name
    )
    SELECT p.id,
      CASE WHEN p.status = 'inactive' THEN 'inactive'
           WHEN p.pin_code IS NULL OR p.pin_code NOT LIKE 'scrypt$%' THEN 'review'
           WHEN p.must_change_pin = 1 THEN 'pending'
           WHEN p.must_change_pin IS NULL OR p.must_change_pin <> 0 THEN 'review'
           WHEN c.changed_at IS NOT NULL THEN 'changed'
           ELSE 'clear' END AS state,
      CASE WHEN p.must_change_pin = 0 AND p.status <> 'inactive'
           AND p.pin_code LIKE 'scrypt$%' THEN strftime('%Y-%m-%dT%H:%M:%SZ', c.changed_at) END AS changed_at
    FROM players p LEFT JOIN changes c
      ON c.actor_id = p.id AND c.actor_name = p.full_name`);
    return NextResponse.json({
      members: rows.map(({ id, state, changed_at }) => ({
        id, state, changedAt: changed_at,
      })),
    }, { headers });
  } catch {
    return NextResponse.json({ error: "Không tải được trạng thái PIN." }, { status: 500, headers });
  }
}
