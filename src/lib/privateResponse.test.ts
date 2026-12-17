import { expect, it } from "vitest";
import { NextResponse } from "next/server";
import { privateResponse } from "./privateResponse";

it("keeps the existing no-store header intact", () => {
  const response = new Response(null, { headers: { "Cache-Control": "no-store" } });
  expect(privateResponse(response).headers.get("cache-control")).toBe("no-store");
});

it.each([200, 401, 403, 500])("disables storage for HTTP %i and preserves cookies", (status) => {
  const response = NextResponse.json({}, { status, headers: { "Cache-Control": "public" } });
  response.cookies.set("test-cookie", "example", { httpOnly: true });
  const result = privateResponse(response);
  expect(result.status).toBe(status);
  expect(result.headers.get("cache-control")).toBe("private, no-store, max-age=0");
  expect(result.headers.get("set-cookie")).toContain("HttpOnly");
});
