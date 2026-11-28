import { NextResponse } from "next/server";
import { getOrCreateVapidKeys } from "@/lib/notifications";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const vapid = await getOrCreateVapidKeys();
    return NextResponse.json({ publicKey: vapid.publicKey });
  } catch (err) {
    console.error("VAPID key error:", err);
    return NextResponse.json(
      { error: "Não foi possível obter a chave pública VAPID." },
      { status: 500 }
    );
  }
}
