import { NextResponse, type NextRequest } from "next/server";
import { formatOpportunity, runScan } from "@/lib/scan";
import { sendTelegram } from "@/lib/telegram";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Vercel Cron bu adresi `Authorization: Bearer <CRON_SECRET>` ile çağırır.
 * Harici zamanlayıcılar (cron-job.org, GitHub Actions vb.) için ?key=<CRON_SECRET> de kabul edilir.
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (secret) {
    const auth = req.headers.get("authorization");
    const key = req.nextUrl.searchParams.get("key");
    if (auth !== `Bearer ${secret}` && key !== secret) {
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    }
  }

  const result = await runScan();
  let notified = false;
  if (result.profitable.length) {
    const text =
      `USDT/TRY arbitraj fırsatı (eşik binde ${result.config.minProfitBinde}, ${result.config.transferMode})\n\n` +
      result.profitable.slice(0, 5).map(formatOpportunity).join("\n\n");
    notified = await sendTelegram(text);
  }

  return NextResponse.json({
    at: result.at,
    profitable: result.profitable.length,
    notified,
    failed: result.exchanges.filter((e) => !e.ok).map((e) => `${e.exchange}: ${e.error}`),
    top: result.profitable[0] ?? null,
  });
}
