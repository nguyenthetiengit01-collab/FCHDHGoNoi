import { NextResponse } from "next/server";
import { pingDatabase } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const dbStatus = await Promise.race([
      pingDatabase(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("Health check timeout")), 5000);
      }),
    ]).finally(() => clearTimeout(timer));
    return NextResponse.json(
      {
        status: dbStatus.ok ? "ok" : "degraded",
        db: dbStatus.ok ? "connected" : "error",
        latencyMs: dbStatus.latencyMs,
        timestamp: new Date().toISOString(),
      },
      {
        status: dbStatus.ok ? 200 : 503,
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate",
        },
      }
    );
  } catch {
    console.error("GET /api/health: database unavailable");
    return NextResponse.json(
      {
        status: "degraded",
        db: "unreachable",
        timestamp: new Date().toISOString(),
      },
      {
        status: 503,
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate",
        },
      }
    );
  }
}
