export const CSP_REPORT_PATH = "/api/security/csp-report";

export const NEXT_15_5_29_STYLE_ATTR_HASHES = [
  "'sha256-/3kWSXHts8LrwfemLzY9W0tOv5I4eLIhrf0pT8cU0WI='", // next-route-announcer container
  "'sha256-2v0wUgRiMnQqfAAERz6WCRNJ9EZeUWOvHSCDVMftC6Q='", // #__next-route-announcer__
  "'sha256-ZDrxqUOB4m/L0JWL/+gS52g1CRH0l/qwMhjTw5Z/Fsc='", // next/image fill
  "'sha256-zlqnbDt84zf1iSefLU/ImC54isoprH/MRiVZGskwexk='", // next/image sized
] as const;

export const CSP_SHARED_DIRECTIVES = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "img-src 'self' data: blob: https://img.vietqr.io https://*.public.blob.vercel-storage.com https://*.blob.vercel-storage.com",
  "font-src 'self'",
  "connect-src 'self' https://*.public.blob.vercel-storage.com https://*.blob.vercel-storage.com",
  "frame-src https://www.facebook.com",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
] as const;

export const CSP_REPORT_ONLY_DIRECTIVES = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: blob: https://img.vietqr.io https://*.public.blob.vercel-storage.com https://*.blob.vercel-storage.com",
  "font-src 'self'",
  "connect-src 'self' https://*.public.blob.vercel-storage.com https://*.blob.vercel-storage.com",
  "frame-src https://www.facebook.com",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
] as const;

function sanitizeCanonicalHttpsHost(rawHost: string | undefined): string | null {
  if (typeof rawHost !== "string") return null;
  const trimmed = rawHost.trim().replace(/^https?:\/\//i, "").replace(/\/+$/, "");
  if (!trimmed || /[\s/?#@]/.test(trimmed)) return null;
  const lower = trimmed.toLowerCase();
  if (
    lower === "localhost" ||
    lower.startsWith("localhost:") ||
    lower === "127.0.0.1" ||
    lower.startsWith("127.0.0.1:")
  ) {
    return null;
  }
  try {
    const parsed = new URL(`https://${lower}`);
    return parsed.hostname ? parsed.host : null;
  } catch {
    return null;
  }
}

/**
 * Resolves environment-accurate canonical HTTPS reporting endpoint.
 * Never fabricates a hostname and never routes Preview reports to Production.
 * Falls back to same-origin `report-uri` only when no canonical HTTPS host is available.
 */
export function resolveCspReportingConfig(
  env: Record<string, string | undefined> = process.env
): {
  canonicalEndpoint: string | null;
  reportingEndpointsHeader: string | null;
  reportingDirectives: string[];
  cspReportOnlyValue: string;
} {
  let candidateHost: string | null = null;
  const explicitOrigin = env.CSP_REPORT_CANONICAL_ORIGIN?.trim();
  if (explicitOrigin) {
    candidateHost = sanitizeCanonicalHttpsHost(explicitOrigin);
  } else if (env.VERCEL_ENV === "production" && env.VERCEL_PROJECT_PRODUCTION_URL) {
    candidateHost = sanitizeCanonicalHttpsHost(env.VERCEL_PROJECT_PRODUCTION_URL);
  } else if (env.VERCEL_ENV === "preview" && env.VERCEL_BRANCH_URL) {
    candidateHost = sanitizeCanonicalHttpsHost(env.VERCEL_BRANCH_URL);
  } else if (env.VERCEL_URL) {
    candidateHost = sanitizeCanonicalHttpsHost(env.VERCEL_URL);
  }

  const canonicalEndpoint = candidateHost
    ? `https://${candidateHost}${CSP_REPORT_PATH}`
    : null;
  const reportingEndpointsHeader = canonicalEndpoint
    ? `csp="${canonicalEndpoint}"`
    : null;

  const reportingDirectives = canonicalEndpoint
    ? [`report-to csp`, `report-uri ${CSP_REPORT_PATH}`]
    : [`report-uri ${CSP_REPORT_PATH}`];

  return {
    canonicalEndpoint,
    reportingEndpointsHeader,
    reportingDirectives,
    cspReportOnlyValue: [...CSP_REPORT_ONLY_DIRECTIVES, ...reportingDirectives].join(
      "; "
    ),
  };
}

/**
 * Generates a fresh 128-bit cryptographically random base64 nonce per request.
 */
export function generateCspNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/**
 * Builds the strict enforced Content-Security-Policy header for dynamic nonce routes.
 */
export function buildStrictEnforceCsp(
  nonce: string,
  env: Record<string, string | undefined> = process.env
): string {
  const reporting = resolveCspReportingConfig(env);
  const directives = [
    ...CSP_SHARED_DIRECTIVES.slice(0, 5),
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'`,
    `style-src 'self' 'nonce-${nonce}'`,
    `style-src-attr 'unsafe-hashes' ${NEXT_15_5_29_STYLE_ATTR_HASHES.join(" ")}`,
    ...CSP_SHARED_DIRECTIVES.slice(5),
    ...reporting.reportingDirectives,
  ];
  return directives.join("; ");
}
