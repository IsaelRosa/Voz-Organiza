import { NextResponse } from "next/server";
import { processDueNotifications } from "@/lib/notifications";

export const dynamic = "force-dynamic";

async function handleCron(req: Request) {
  const cronSecret = process.env.CRON_SECRET;
  if (cronSecret) {
    const authHeader = req.headers.get("authorization");
    if (authHeader !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  }

  const dispatched = await processDueNotifications();
  return NextResponse.json({
    ok: true,
    dispatchedCount: dispatched.length,
    processedAt: new Date().toISOString(),
  });
}

export async function GET(req: Request) {
  return handleCron(req);
}

export async function POST(req: Request) {
  return handleCron(req);
}
