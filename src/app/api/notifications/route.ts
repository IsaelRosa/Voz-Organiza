import { NextResponse } from "next/server";
import { z } from "zod";
import { and, desc, eq, asc } from "drizzle-orm";
import { db } from "@/db";
import { notifications, pushSubscriptions } from "@/db/schema";
import { getSessionUser } from "@/lib/auth";
import { processDueNotifications } from "@/lib/notifications";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  }

  // Trigger any due notifications for this user right away
  const newlyDispatched = await processDueNotifications(user.id);

  const sent = await db
    .select()
    .from(notifications)
    .where(
      and(
        eq(notifications.userId, user.id),
        eq(notifications.deliveryStatus, "sent")
      )
    )
    .orderBy(desc(notifications.sentAt), desc(notifications.id))
    .limit(25);

  const scheduled = await db
    .select()
    .from(notifications)
    .where(
      and(
        eq(notifications.userId, user.id),
        eq(notifications.deliveryStatus, "scheduled")
      )
    )
    .orderBy(asc(notifications.scheduledFor))
    .limit(25);

  const subscriptions = await db
    .select({
      id: pushSubscriptions.id,
      userAgent: pushSubscriptions.userAgent,
      createdAt: pushSubscriptions.createdAt,
    })
    .from(pushSubscriptions)
    .where(eq(pushSubscriptions.userId, user.id));

  return NextResponse.json({
    sent,
    scheduled,
    newlyDispatched,
    pushDeviceCount: subscriptions.length,
    subscriptions,
  });
}

const markReadSchema = z.object({
  id: z.number().int().positive().optional(),
  markAllRead: z.boolean().optional(),
});

export async function PATCH(req: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  }

  const body = await req.json();
  const parsed = markReadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Dados inválidos" }, { status: 400 });
  }

  const now = new Date();
  if (parsed.data.markAllRead) {
    await db
      .update(notifications)
      .set({ readAt: now })
      .where(
        and(
          eq(notifications.userId, user.id),
          eq(notifications.deliveryStatus, "sent")
        )
      );
  } else if (parsed.data.id) {
    await db
      .update(notifications)
      .set({ readAt: now })
      .where(
        and(
          eq(notifications.id, parsed.data.id),
          eq(notifications.userId, user.id)
        )
      );
  }

  return NextResponse.json({ ok: true });
}
