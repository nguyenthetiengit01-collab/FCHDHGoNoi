import crypto from "node:crypto";

export const ANALYTICS_RATE_LIMIT_BASE_PREFIX = "fcgn:rl:ae";
export const AUTH_ACCOUNT_RATE_LIMIT_BASE_PREFIX = "fcgn:auth:acct";
export const AUTH_PAIR_RATE_LIMIT_BASE_PREFIX = "fcgn:auth:pair";
export const AUTH_IP_RATE_LIMIT_BASE_PREFIX = "fcgn:auth:ip";

export interface RateLimitNamespaceInfo {
  environment: "production" | "preview" | "local";
  branchHash: string | null;
  namespaceSuffix: string;
  cacheKey: string;
}

/**
 * Resolves a deterministic Upstash Redis key namespace using only
 * `VERCEL_ENV` and `VERCEL_GIT_COMMIT_REF`.
 *
 * - Production preserves existing prefixes verbatim (`namespaceSuffix === ""`).
 * - Preview appends `:pv:<12-char-sha256-of-branch>` so branches never share counters.
 */
export function resolveRateLimitNamespace(
  env: Record<string, string | undefined> = process.env
): RateLimitNamespaceInfo {
  const vercelEnv = (env.VERCEL_ENV || "").trim().toLowerCase();

  if (vercelEnv === "production") {
    return {
      environment: "production",
      branchHash: null,
      namespaceSuffix: "",
      cacheKey: "production",
    };
  }

  if (vercelEnv === "preview") {
    const rawBranchRef = (env.VERCEL_GIT_COMMIT_REF || "").trim() || "preview";
    const branchHash = crypto
      .createHash("sha256")
      .update(rawBranchRef)
      .digest("hex")
      .slice(0, 12);
    return {
      environment: "preview",
      branchHash,
      namespaceSuffix: `:pv:${branchHash}`,
      cacheKey: `preview:${branchHash}`,
    };
  }

  return {
    environment: "local",
    branchHash: null,
    namespaceSuffix: "",
    cacheKey: "local",
  };
}

export function buildRateLimitPrefix(
  basePrefix: string,
  env: Record<string, string | undefined> = process.env
): string {
  const { namespaceSuffix } = resolveRateLimitNamespace(env);
  return `${basePrefix}${namespaceSuffix}`;
}

export function getRateLimitNamespaceCacheKey(
  env: Record<string, string | undefined> = process.env
): string {
  return resolveRateLimitNamespace(env).cacheKey;
}
