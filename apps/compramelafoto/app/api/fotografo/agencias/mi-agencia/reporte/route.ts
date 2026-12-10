import { NextRequest, NextResponse } from "next/server";
import { requireOwnedAgency } from "@/lib/agencies/owner-auth";
import { parseArgentinaDateRange } from "@/lib/agencies/sales-report";
import { loadAgencySalesReport } from "@/lib/agencies/sales-report-query";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Reporte del dueño: fotos subidas y vendidas por fotógrafo, lo que hay que pagarle a cada uno y las ventas. */
export async function GET(req: NextRequest) {
  const a = await requireOwnedAgency();
  if ("res" in a) return a.res;
  const range = parseArgentinaDateRange(req.nextUrl.searchParams.get("desde"), req.nextUrl.searchParams.get("hasta"));
  const { report, sales, albums } = await loadAgencySalesReport(a.agency, range, { withSales: true, salesLimit: 200 });
  return NextResponse.json({ desde: range.desde, hasta: range.hasta, ...report, sales, albums });
}
