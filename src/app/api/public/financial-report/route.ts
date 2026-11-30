import { NextRequest, NextResponse } from "next/server";
import { getFullAppData } from "@/lib/db";
import { buildPublicFinancialReport } from "@/lib/publicFinancialReport";
import { createCutoverSchemaErrorResponse } from "@/lib/cutoverPreflight";

export async function GET(req: NextRequest) {
  try {
    const year = req.nextUrl.searchParams.get("year");
    const month = req.nextUrl.searchParams.get("month");

    const data = await getFullAppData();
    const report = buildPublicFinancialReport(data, { year, month });

    return NextResponse.json(report, {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate",
      },
    });
  } catch (error) {
    console.error("GET /api/public/financial-report error:", error);
    const schemaRes = createCutoverSchemaErrorResponse(error);
    if (schemaRes) return schemaRes;
    return NextResponse.json(
      { error: "Không thể tải báo cáo tài chính công khai" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
