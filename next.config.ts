import type { NextConfig } from "next";

export const BASELINE_SECURITY_HEADERS = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value:
      "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()",
  },
] as const;

export const CSP_REPORT_ONLY_POLICY = [
  "default-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data: https:",
  "style-src 'self' 'unsafe-inline'",
  "script-src 'self' 'unsafe-inline'",
  "connect-src 'self' https:",
  "worker-src 'self'",
  "manifest-src 'self'",
].join("; ");

export function buildSecurityHeaders(): Array<{ key: string; value: string }> {
  return [
    ...BASELINE_SECURITY_HEADERS,
    {
      key: "Content-Security-Policy-Report-Only",
      value: CSP_REPORT_ONLY_POLICY,
    },
  ];
}

const nextConfig: NextConfig = {
  images: {
    // Fit narrow screens and album tiles without requesting the 640px variant.
    deviceSizes: [400, 480, 640, 750, 828, 1080, 1200, 1920, 2048, 3840],
    imageSizes: [16, 32, 48, 64, 96, 128, 192, 256, 320, 384],
  },
  serverExternalPackages: ["xlsx"],
  outputFileTracingExcludes: {
    "/*": [
      "./data/gonoifc.sqlite",
      // Windows tracing can miss the wildcard for SQLite sidecars.
      "./data/gonoifc.sqlite-wal",
      "./data/gonoifc.sqlite-shm",
      "./data/gonoifc.sqlite-journal",
      "./data/gonoifc.sqlite-*",
      "./Quan_Ly_Thu_Chi_GONOIFC.xlsx",
    ],
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: buildSecurityHeaders(),
      },
    ];
  },
};

export default nextConfig;

