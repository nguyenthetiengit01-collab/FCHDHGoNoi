import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { extractTrustedClientIp } from "./authRateLimit";

export const CSP_REPORT_MAX_BYTES = 16 * 1024; // 16 KB
export const CSP_REPORT_MAX_ITEMS = 10;
export const CSP_REPORT_RATE_LIMIT_MAX_BUCKETS = 500;
export const CSP_REPORT_RATE_LIMIT_MAX_REQUESTS = 60;
export const CSP_REPORT_RATE_LIMIT_WINDOW_MS = 60_000;

export const CSP_RESPONSE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate",
  "X-Content-Type-Options": "nosniff",
};

const ALLOWED_MEDIA_TYPES = new Set([
  "application/csp-report",
  "application/reports+json",
]);

const SPECIAL_BLOCKED_TOKENS = new Set([
  "inline",
  "eval",
  "data",
  "blob",
  "self",
  "wasm-eval",
  "wasm-unsafe-eval",
  "trusted-types-sink",
  "script",
]);

// Best-effort in-memory per-instance rate limit ONLY (NOT a distributed/global rate limit).
const inMemoryBuckets = new Map<string, { count: number; resetAt: number }>();

export function __resetCspReportRateLimitForTest(): void {
  inMemoryBuckets.clear();
}

export function __getCspReportRateLimitBucketCountForTest(): number {
  return inMemoryBuckets.size;
}

function evictOneBucket(now: number): void {
  // Prefer evicting the oldest expired entry first; otherwise evict the single LRU entry.
  for (const [key, bucket] of inMemoryBuckets.entries()) {
    if (bucket.resetAt <= now) {
      inMemoryBuckets.delete(key);
      return;
    }
  }
  const lruKey = inMemoryBuckets.keys().next().value;
  if (lruKey !== undefined) {
    inMemoryBuckets.delete(lruKey);
  }
}

function checkInMemoryRateLimit(req: NextRequest): boolean {
  const now = Date.now();
  const clientIp = extractTrustedClientIp(req.headers);
  const bucketKey = crypto.createHash("sha256").update(clientIp).digest("hex").slice(0, 16);
  const existing = inMemoryBuckets.get(bucketKey);

  if (existing) {
    // Refresh recency on every access (delete + re-insert moves key to MRU tail)
    inMemoryBuckets.delete(bucketKey);
    if (existing.resetAt <= now) {
      inMemoryBuckets.set(bucketKey, {
        count: 1,
        resetAt: now + CSP_REPORT_RATE_LIMIT_WINDOW_MS,
      });
      return true;
    }
    inMemoryBuckets.set(bucketKey, existing);
    if (existing.count >= CSP_REPORT_RATE_LIMIT_MAX_REQUESTS) {
      return false;
    }
    existing.count += 1;
    return true;
  }

  if (inMemoryBuckets.size >= CSP_REPORT_RATE_LIMIT_MAX_BUCKETS) {
    evictOneBucket(now);
  }

  inMemoryBuckets.set(bucketKey, {
    count: 1,
    resetAt: now + CSP_REPORT_RATE_LIMIT_WINDOW_MS,
  });
  return true;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function normalizeMediaType(contentType: string | null): string {
  if (!contentType) return "";
  return contentType.split(";")[0].trim().toLowerCase();
}

function extractSafeOrigin(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (SPECIAL_BLOCKED_TOKENS.has(lower)) {
    return lower;
  }
  if (lower.startsWith("data:")) return "data";
  if (lower.startsWith("blob:")) return "blob";
  if (lower.startsWith("about:")) return "about";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.origin.slice(0, 128);
    }
    return parsed.protocol.replace(/:$/, "").slice(0, 32) || null;
  } catch {
    return null;
  }
}

function sanitizeDirective(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().toLowerCase().split(/\s+/)[0] || "";
  if (!cleaned || !/^[a-z0-9-]{1,64}$/.test(cleaned)) {
    return null;
  }
  return cleaned;
}

function sanitizeDisposition(raw: unknown): "report" | "enforce" | null {
  if (typeof raw !== "string") return null;
  const lower = raw.trim().toLowerCase();
  if (lower === "report" || lower === "enforce") return lower;
  return null;
}

function sanitizeBoundedInt(raw: unknown, min: number, max: number): number | null {
  if (typeof raw !== "number" || !Number.isSafeInteger(raw)) return null;
  if (raw < min || raw > max) return null;
  return raw;
}

export interface SanitizedCspReport {
  effectiveDirective: string;
  disposition: "report" | "enforce" | null;
  blockedOrigin: string | null;
  documentOrigin: string | null;
  sourceOrigin: string | null;
  statusCode: number | null;
  lineNumber: number | null;
  columnNumber: number | null;
}

function sanitizeSingleReportObject(rawObj: Record<string, unknown>): SanitizedCspReport | null {
  const effectiveDirective =
    sanitizeDirective(rawObj["effectiveDirective"]) ||
    sanitizeDirective(rawObj["effective-directive"]) ||
    sanitizeDirective(rawObj["violatedDirective"]) ||
    sanitizeDirective(rawObj["violated-directive"]);

  if (!effectiveDirective) {
    return null;
  }

  return {
    effectiveDirective,
    disposition: sanitizeDisposition(rawObj["disposition"]),
    blockedOrigin: extractSafeOrigin(
      rawObj["blockedURL"] ?? rawObj["blocked-uri"] ?? rawObj["blockedUri"]
    ),
    documentOrigin: extractSafeOrigin(
      rawObj["documentURL"] ?? rawObj["document-uri"] ?? rawObj["documentUri"]
    ),
    sourceOrigin: extractSafeOrigin(
      rawObj["sourceFile"] ?? rawObj["source-file"]
    ),
    statusCode: sanitizeBoundedInt(
      rawObj["statusCode"] ?? rawObj["status-code"],
      0,
      599
    ),
    lineNumber: sanitizeBoundedInt(
      rawObj["lineNumber"] ?? rawObj["line-number"],
      0,
      10_000_000
    ),
    columnNumber: sanitizeBoundedInt(
      rawObj["columnNumber"] ?? rawObj["column-number"],
      0,
      10_000_000
    ),
  };
}

class PayloadTooLargeError extends Error {}

async function readBoundedBodyText(req: NextRequest, maxBytes: number): Promise<string> {
  const contentLengthHeader = req.headers.get("content-length");
  if (contentLengthHeader !== null) {
    const declared = Number(contentLengthHeader.trim());
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new PayloadTooLargeError("Declared Content-Length exceeds 16 KB limit.");
    }
  }

  if (!req.body) {
    return "";
  }

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new PayloadTooLargeError("Stream payload exceeds 16 KB limit.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: false }).decode(merged);
}

export async function handleCspReportPost(req: NextRequest): Promise<NextResponse> {
  if (!checkInMemoryRateLimit(req)) {
    return NextResponse.json(
      { error: "Too many CSP reports" },
      { status: 429, headers: { ...CSP_RESPONSE_HEADERS, "Retry-After": "60" } }
    );
  }

  const mediaType = normalizeMediaType(req.headers.get("content-type"));
  if (!ALLOWED_MEDIA_TYPES.has(mediaType)) {
    return NextResponse.json(
      { error: "Unsupported Media Type" },
      { status: 415, headers: CSP_RESPONSE_HEADERS }
    );
  }

  let rawText: string;
  try {
    rawText = await readBoundedBodyText(req, CSP_REPORT_MAX_BYTES);
  } catch (err) {
    if (err instanceof PayloadTooLargeError) {
      return NextResponse.json(
        { error: "Payload too large (max 16 KB)" },
        { status: 413, headers: CSP_RESPONSE_HEADERS }
      );
    }
    return NextResponse.json(
      { error: "Invalid request stream" },
      { status: 400, headers: CSP_RESPONSE_HEADERS }
    );
  }

  if (!rawText.trim()) {
    return NextResponse.json(
      { error: "Empty CSP report body" },
      { status: 400, headers: CSP_RESPONSE_HEADERS }
    );
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON payload" },
      { status: 400, headers: CSP_RESPONSE_HEADERS }
    );
  }

  const sanitizedReports: SanitizedCspReport[] = [];

  if (mediaType === "application/csp-report") {
    if (!isPlainObject(parsed) || !isPlainObject(parsed["csp-report"])) {
      return NextResponse.json(
        { error: "Invalid application/csp-report schema" },
        { status: 400, headers: CSP_RESPONSE_HEADERS }
      );
    }
    const clean = sanitizeSingleReportObject(parsed["csp-report"]);
    if (!clean) {
      return NextResponse.json(
        { error: "Missing or invalid CSP directive in report" },
        { status: 400, headers: CSP_RESPONSE_HEADERS }
      );
    }
    sanitizedReports.push(clean);
  } else {
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return NextResponse.json(
        { error: "Invalid application/reports+json schema" },
        { status: 400, headers: CSP_RESPONSE_HEADERS }
      );
    }
    if (parsed.length > CSP_REPORT_MAX_ITEMS) {
      return NextResponse.json(
        { error: `Too many reports in batch (max ${CSP_REPORT_MAX_ITEMS})` },
        { status: 400, headers: CSP_RESPONSE_HEADERS }
      );
    }
    for (const entry of parsed) {
      if (
        !isPlainObject(entry) ||
        entry.type !== "csp-violation" ||
        !isPlainObject(entry.body)
      ) {
        return NextResponse.json(
          { error: "Invalid Reporting API csp-violation entry" },
          { status: 400, headers: CSP_RESPONSE_HEADERS }
        );
      }
      const clean = sanitizeSingleReportObject(entry.body);
      if (!clean) {
        return NextResponse.json(
          { error: "Missing or invalid CSP directive in Reporting API entry" },
          { status: 400, headers: CSP_RESPONSE_HEADERS }
        );
      }
      sanitizedReports.push(clean);
    }
  }

  console.info(
    JSON.stringify({
      event: "csp_violation_report",
      format: mediaType,
      count: sanitizedReports.length,
      reports: sanitizedReports,
    })
  );

  return new NextResponse(null, {
    status: 204,
    headers: CSP_RESPONSE_HEADERS,
  });
}
