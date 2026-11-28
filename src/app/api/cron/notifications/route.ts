import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { processDueNotifications } from "@/lib/notifications";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const cronSecret = process.env.CRON_SECRET?.trim();
  if (!cronSecret) {
    return NextResponse.json({ error: "Agendador não configurado." }, { status: 503 });
  }
  const expected = Buffer.from(`Bearer ${cronSecret}`);
  const provided = Buffer.from(req.headers.get("authorization") || "");
  if (expected.length !== provided.length || !timingSafeEqual(expected, provided)) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }

  const dispatched = await processDueNotifications();
  return NextResponse.json({
    ok: true,
    dispatchedCount: dispatched.length,
    processedAt: new Date().toISOString(),
  });
}
