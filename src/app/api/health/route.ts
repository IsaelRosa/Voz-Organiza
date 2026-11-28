import { db } from "@/db";
import { summarizeDatabaseError } from "@/db/diagnostics";
import { sql } from "drizzle-orm";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await db.execute(sql`select 1`);
    return Response.json({ ok: true });
  } catch (err) {
    console.error(`[db:health] ${summarizeDatabaseError(err)}`);
    return Response.json({ ok: false }, { status: 500 });
  }
}
