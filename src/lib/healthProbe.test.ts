import { afterEach, expect, it, vi } from "vitest";
import { pingDatabase } from "@/lib/db";
import { GET } from "../app/api/health/route";

vi.mock("@/lib/db", () => ({ pingDatabase: vi.fn() }));

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

it.each([true, false])("maps database readiness %s to HTTP status", async (ok) => {
  vi.mocked(pingDatabase).mockResolvedValue({ ok, latencyMs: 12 });
  const response = await GET();
  expect(response.status).toBe(ok ? 200 : 503);
  expect(response.headers.get("cache-control")).toContain("no-store");
  expect(await response.json()).toMatchObject({
    status: ok ? "ok" : "degraded", db: ok ? "connected" : "error",
  });
});

it("does not expose database errors", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(pingDatabase).mockRejectedValue(new Error("private-detail"));
  const response = await GET();
  expect(response.status).toBe(503);
  expect(await response.text()).not.toContain("private-detail");
  expect(JSON.stringify(log.mock.calls)).not.toContain("private-detail");
});

it("bounds the wait for a stalled database probe", async () => {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.mocked(pingDatabase).mockReturnValue(new Promise<never>(() => {}));
  const pending = GET();
  await vi.advanceTimersByTimeAsync(5000);
  const response = await pending;
  expect(response.status).toBe(503);
  expect(await response.json()).toMatchObject({ status: "degraded", db: "unreachable" });
});
