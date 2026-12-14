import type { NextConfig } from "next";

const nextConfig: NextConfig = {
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
};

export default nextConfig;

