import * as webpush from "web-push";
import type { PushSubscription } from "web-push";
import type { AsyncDbTx } from "@/lib/db";
import {
  classifyPlayerStatus,
  isUpcomingMatch,
  isCancelledMatch,
} from "@/lib/teamStatistics";
import type { MatchRecord } from "@/types/app";

export type Fixture = Pick<
  MatchRecord,
  "id" | "status" | "match_date" | "kickoff_time" | "venue" | "opponent"
>;

export function scheduleNotice(
  before?: Fixture,
  current?: Fixture,
  now = Date.now(),
) {
  const future = (m: Fixture) =>
    isUpcomingMatch(m) &&
    Date.parse(m.match_date + "T" + m.kickoff_time + "+07:00") > now;
  const next = current && future(current);
  const prev = before && future(before);
  if (!next && !(prev && (!current || isCancelledMatch(current)))) return null;
  if (
    next &&
    prev &&
    current.match_date === before.match_date &&
    current.kickoff_time === before.kickoff_time &&
    current.venue === before.venue &&
    current.opponent === before.opponent
  )
    return null;
  const match = next ? current : before;
  if (!match) return null;
  return {
    title: !next
      ? "Đã hủy lịch thi đấu"
      : prev
        ? "Lịch thi đấu đã thay đổi"
        : "Có lịch thi đấu mới",
    body: [
      match.kickoff_time.slice(0, 5),
      match.match_date.split("-").reverse().join("/"),
      match.venue,
      match.opponent ? "Gặp " + match.opponent : "",
    ]
      .filter(Boolean)
      .join(" • ")
      .slice(0, 180),
    tag: "fixture-" + match.id,
  };
}

export function pushConfig() {
  const raw = process.env.SCHEDULE_VAPID;
  if (!raw) return null;
  const { publicKey, privateKey } = JSON.parse(raw);
  if (!publicKey || !privateKey) return null;
  return {
    publicKey: String(publicKey),
    privateKey: String(privateKey),
    subject: "https://fchdhgonoi.vercel.app",
  };
}

export function validDevice(value: unknown): value is PushSubscription {
  const device = value as PushSubscription;
  if (typeof device?.endpoint !== "string" || device.endpoint.length > 2048)
    return false;
  try {
    const url = new URL(device.endpoint);
    const host = url.hostname;
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.port ||
      url.hash ||
      url.pathname === "/" ||
      !(
        host === "fcm.googleapis.com" ||
        host === "web.push.apple.com" ||
        host === "updates.push.services.mozilla.com" ||
        host.endsWith(".notify.windows.com")
      )
    )
      return false;
    const key = device.keys?.p256dh;
    const auth = device.keys?.auth;
    return (
      typeof key === "string" &&
      typeof auth === "string" &&
      /^[\w-]{87}$/.test(key) &&
      Buffer.from(key, "base64url")[0] === 4 &&
      /^[\w-]{22}$/.test(auth)
    );
  } catch {
    return false;
  }
}

export async function ensureDevices(db: AsyncDbTx) {
  await db.run(`CREATE TABLE IF NOT EXISTS schedule_devices (
    endpoint TEXT PRIMARY KEY, player_id INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    p256dh TEXT NOT NULL, auth TEXT NOT NULL, registered_at INTEGER NOT NULL
  )`);
}

export async function sendSchedule(
  db: AsyncDbTx,
  notice: NonNullable<ReturnType<typeof scheduleNotice>>,
) {
  const vapidDetails = pushConfig();
  if (!vapidDetails) return;
  await ensureDevices(db);
  const devices = await db.query<{
    endpoint: string;
    p256dh: string;
    auth: string;
    status: string;
  }>(
    `SELECT d.endpoint,d.p256dh,d.auth,p.status FROM schedule_devices d
     JOIN players p ON p.id=d.player_id WHERE COALESCE(p.must_change_pin,0)=0`,
  );
  let failures = 0;
  for (let i = 0; i < devices.length; i += 12) {
    await Promise.all(
      devices
        .slice(i, i + 12)
        .map(async ({ endpoint, p256dh, auth, status }) => {
          const subscription = { endpoint, keys: { p256dh, auth } };
          if (
            classifyPlayerStatus(status) !== "active" ||
            !validDevice(subscription)
          )
            return;
          try {
            await webpush.sendNotification(
              subscription,
              JSON.stringify(notice),
              {
                vapidDetails,
                TTL: 3600,
                timeout: 6000,
                topic: notice.tag,
              },
            );
          } catch (err) {
            const code = (err as { statusCode?: number }).statusCode;
            if (code === 404 || code === 410) {
              await db.run(
                "DELETE FROM schedule_devices WHERE endpoint=? AND auth=?",
                [endpoint, auth],
              );
            } else failures++;
          }
        }),
    );
  }
  if (failures) console.warn("Schedule push failures", failures);
}
