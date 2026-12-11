import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["xlsx"],
  outputFileTracingExcludes: {
    "/*": [
      "./data/gonoifc.sqlite",
      "./data/gonoifc.sqlite-*",
      "./Quan_Ly_Thu_Chi_GONOIFC.xlsx",
    ],
  },
};

export default nextConfig;

