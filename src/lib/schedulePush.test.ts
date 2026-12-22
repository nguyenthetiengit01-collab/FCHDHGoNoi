import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { describe, expect, it, vi, afterEach } from "vitest";
import { generateVAPIDKeys } from "web-push";
import { scheduleNotice, validDevice, sendSchedule } from "./schedulePush";
import type { AsyncDbTx } from "./db";
import * as webpush from "web-push";

vi.mock("web-push", async (original) => ({
  ...(await original<typeof import("web-push")>()),
  sendNotification: vi.fn(),
}));
const match = {
  id: 7,
  status: "Sắp diễn ra",
  match_date: "2027-01-01",
  kickoff_time: "19:00",
  venue: "Sân A",
  opponent: "FC B",
};
const now = Date.parse("2027-01-01T11:59:59Z");
const device = {
  endpoint: "https://fcm.googleapis.com/fcm/send/qa",
  keys: {
    p256dh: generateVAPIDKeys().publicKey,
    auth: Buffer.alloc(16).toString("base64url"),
  },
};
afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});
describe("schedule push", () => {
  it("uses Vietnam time, emits only fixture changes and excludes internal notes", () => {
    const saved = { ...match, notes: "private" };
    expect(scheduleNotice(undefined, saved, now)?.body).toBe(
      "19:00 • 01/01/2027 • Sân A • Gặp FC B",
    );
    expect(scheduleNotice(undefined, match, now + 1000)).toBeNull();
    expect(scheduleNotice(match, saved, now)).toBeNull();
    expect(
      scheduleNotice(match, { ...match, venue: "Sân B" }, now)?.title,
    ).toContain("thay đổi");
    expect(scheduleNotice(match, undefined, now)?.title).toContain("hủy");
    expect(
      scheduleNotice(match, { ...match, status: "Đã kết thúc" }, now),
    ).toBeNull();
  });
  it("accepts supported push providers only", () => {
    expect(validDevice(device)).toBe(true);
    expect(
      validDevice({ ...device, endpoint: "https://web.push.apple.com/id" }),
    ).toBe(true);
    for (const endpoint of [
      "http://fcm.googleapis.com/x",
      "https://localhost/a",
      "https://fcm.googleapis.com.example.com/x",
      "https://example.com@web.push.apple.com/x",
    ]) {
      expect(validDevice({ ...device, endpoint })).toBe(false);
    }
    expect(validDevice({ ...device, keys: {} })).toBe(false);
  });
  it("skips paused players, removes expired devices, keeps transient errors", async () => {
    vi.stubEnv("SCHEDULE_VAPID", JSON.stringify(generateVAPIDKeys()));
    const rows = ["Đang sinh hoạt", "Tạm nghỉ", "Đang sinh hoạt"].map(
      (status, i) => ({
        status,
        endpoint: device.endpoint + i,
        ...device.keys,
      }),
    );
    const db = { run: vi.fn(), query: vi.fn().mockResolvedValue(rows) };
    vi.mocked(webpush.sendNotification)
      .mockRejectedValueOnce({ statusCode: 410 })
      .mockRejectedValueOnce({ statusCode: 503 });
    await sendSchedule(
      db as unknown as AsyncDbTx,
      scheduleNotice(undefined, match, now)!,
    );
    expect(webpush.sendNotification).toHaveBeenCalledTimes(2);
    expect(db.run).toHaveBeenCalledTimes(2);
    expect(db.run).toHaveBeenCalledWith(expect.stringContaining("DELETE"), [
      rows[0].endpoint,
      rows[0].auth,
    ]);
  });
});

it("the service worker displays a notification and opens the club schedule only", async () => {
  const events = new Map<string, (event: object) => void>();
  const showNotification = vi.fn().mockResolvedValue(undefined);
  const openWindow = vi.fn().mockResolvedValue(undefined);
  runInNewContext(readFileSync("public/sw.js", "utf8"), {
    self: {
      registration: { showNotification },
      clients: { openWindow },
      addEventListener: events.set.bind(events),
    },
  });
  const notice = scheduleNotice(undefined, match, now)!;
  const waitUntil = vi.fn();
  events.get("push")!({ waitUntil, data: { json: () => notice } });
  expect(showNotification).toHaveBeenCalledWith(
    notice.title,
    expect.objectContaining({ body: notice.body, tag: notice.tag }),
  );
  events.get("notificationclick")!({
    waitUntil,
    notification: { close: vi.fn() },
  });
  expect(openWindow).toHaveBeenCalledWith("/?tab=schedule");
});
