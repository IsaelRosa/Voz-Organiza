import { NextResponse } from "next/server";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { shoppingItems } from "@/db/schema";
import { getSessionUser } from "@/lib/auth";
import { normalizeText } from "@/lib/datetime-pt";

const updateItemSchema = z.object({
  name: z.string().trim().min(1).optional(),
  quantity: z.number().positive().optional(),
  unit: z.string().trim().min(1).optional(),
  category: z.string().trim().min(1).optional(),
  isPurchased: z.boolean().optional(),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  }

  const { id } = await context.params;
  const itemId = Number(id);
  if (!Number.isInteger(itemId)) {
    return NextResponse.json({ error: "ID inválido" }, { status: 400 });
  }

  const existing = await db
    .select()
    .from(shoppingItems)
    .where(and(eq(shoppingItems.id, itemId), eq(shoppingItems.userId, user.id)))
    .limit(1);

  if (!existing[0]) {
    return NextResponse.json({ error: "Item não encontrado" }, { status: 404 });
  }

  const body = await req.json();
  const parsed = updateItemSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Dados inválidos" }, { status: 400 });
  }

  const prev = existing[0];
  const nextName = parsed.data.name ?? prev.name;
  const nextPurchased = parsed.data.isPurchased ?? prev.isPurchased;

  const [updated] = await db
    .update(shoppingItems)
    .set({
      name: nextName,
      normalizedName: normalizeText(nextName),
      quantity: parsed.data.quantity ?? prev.quantity,
      unit: parsed.data.unit ?? prev.unit,
      category: parsed.data.category ?? prev.category,
      isPurchased: nextPurchased,
      purchasedAt:
        parsed.data.isPurchased === undefined
          ? prev.purchasedAt
          : nextPurchased
          ? new Date()
          : null,
      updatedAt: new Date(),
    })
    .where(and(eq(shoppingItems.id, itemId), eq(shoppingItems.userId, user.id)))
    .returning();

  return NextResponse.json({ item: updated });
}

export async function DELETE(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  }

  const { id } = await context.params;
  const itemId = Number(id);
  if (!Number.isInteger(itemId)) {
    return NextResponse.json({ error: "ID inválido" }, { status: 400 });
  }

  const deleted = await db
    .delete(shoppingItems)
    .where(and(eq(shoppingItems.id, itemId), eq(shoppingItems.userId, user.id)))
    .returning();

  if (deleted.length === 0) {
    return NextResponse.json({ error: "Item não encontrado" }, { status: 404 });
  }

  return NextResponse.json({ ok: true });
}
