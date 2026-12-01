import type { NextConfig } from "next";
import {
  CSP_REPORT_ONLY_DIRECTIVES,
  CSP_REPORT_PATH,
  resolveCspReportingConfig,
} from "./src/lib/cspPolicy";

export { CSP_REPORT_ONLY_DIRECTIVES, CSP_REPORT_PATH, resolveCspReportingConfig };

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

export const NON_ENFORCED_CSP_REPORT_ONLY_SOURCE =
  "/((?!cau-thu/[^/]+/?$|hoat-dong/[^/]+/?$).+)";

export function buildBaselineHeaders(
  env: Record<string, string | undefined> = process.env
): Array<{ key: string; value: string }> {
  const reporting = resolveCspReportingConfig(env);
  const headers: Array<{ key: string; value: string }> = [
    ...BASELINE_SECURITY_HEADERS,
  ];
  if (reporting.reportingEndpointsHeader) {
    headers.push({
      key: "Reporting-Endpoints",
      value: reporting.reportingEndpointsHeader,
    });
  }
  return headers;
}

export function buildSecurityHeaders(
  env: Record<string, string | undefined> = process.env
): Array<{ key: string; value: string }> {
  const reporting = resolveCspReportingConfig(env);
  const headers: Array<{ key: string; value: string }> = [
    ...BASELINE_SECURITY_HEADERS,
    {
      key: "Content-Security-Policy-Report-Only",
      value: reporting.cspReportOnlyValue,
    },
  ];
  if (reporting.reportingEndpointsHeader) {
    headers.push({
      key: "Reporting-Endpoints",
      value: reporting.reportingEndpointsHeader,
    });
  }
  return headers;
}

const nextConfig: NextConfig = {
  serverExternalPackages: ["xlsx"],
  outputFileTracingIncludes: {
    "/": ["./data/**/*"],
    "/api/**/*": ["./data/**/*"],
  },
  async headers() {
    const reporting = resolveCspReportingConfig(process.env);
    return [
      {
        source: "/:path*",
        headers: buildBaselineHeaders(process.env),
      },
      {
        source: NON_ENFORCED_CSP_REPORT_ONLY_SOURCE,
        headers: [
          {
            key: "Content-Security-Policy-Report-Only",
            value: reporting.cspReportOnlyValue,
          },
        ],
      },
    ];
  },
};

export default nextConfig;
