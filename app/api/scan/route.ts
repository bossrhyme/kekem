import { NextResponse } from "next/server";
import { runScan } from "@/lib/scan";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const result = await runScan();
  return NextResponse.json(result, { headers: { "cache-control": "no-store" } });
}
