import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { buildStrictEnforceCsp, generateCspNonce } from "@/lib/cspPolicy";

export function middleware(request: NextRequest) {
  const nonce = generateCspNonce();
  const cspHeaderValue = buildStrictEnforceCsp(nonce, process.env);

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", cspHeaderValue);

  const response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });

  // Enforce strict nonce CSP on matched routes; do not expose nonce in a separate response header.
  response.headers.set("Content-Security-Policy", cspHeaderValue);
  return response;
}

export const config = {
  matcher: ["/", "/cau-thu/:id", "/hoat-dong/:id"],
};
