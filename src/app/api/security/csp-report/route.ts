import { NextRequest, NextResponse } from "next/server";
import { CSP_RESPONSE_HEADERS, handleCspReportPost } from "@/lib/cspReport";

export const dynamic = "force-dynamic";

function methodNotAllowed() {
  return NextResponse.json(
    { error: "Method not allowed" },
    { status: 405, headers: { ...CSP_RESPONSE_HEADERS, Allow: "POST" } }
  );
}

export async function GET() {
  return methodNotAllowed();
}

export async function PUT() {
  return methodNotAllowed();
}

export async function PATCH() {
  return methodNotAllowed();
}

export async function DELETE() {
  return methodNotAllowed();
}

export async function OPTIONS() {
  return methodNotAllowed();
}

export async function POST(req: NextRequest) {
  return handleCspReportPost(req);
}
