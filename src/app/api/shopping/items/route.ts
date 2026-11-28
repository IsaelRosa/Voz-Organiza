import { NextResponse } from "next/server";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { shoppingItems, shoppingLists } from "@/db/schema";
import { getSessionUser } from "@/lib/auth";
import { normalizeText } from "@/lib/datetime-pt";
import {
  categorizeShoppingItem,
  parseSingleShoppingChunk,
} from "@/lib/shopping-parser";

const addItemSchema = z.object({
  listId: z.number().int().positive(),
  name: z.string().trim().min(1, "Informe o nome do produto"),
  quantity: z.number().positive().optional(),
  unit: z.string().trim().optional(),
  category: z.string().trim().optional(),
});

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const parsed = addItemSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Dados inválidos" },
        { status: 400 }
      );
    }

    const listCheck = await db
      .select()
      .from(shoppingLists)
      .where(
        and(
          eq(shoppingLists.id, parsed.data.listId),
          eq(shoppingLists.userId, user.id)
        )
      )
      .limit(1);

    if (!listCheck[0]) {
      return NextResponse.json({ error: "Lista não encontrada" }, { status: 404 });
    }

    const parsedChunk = parseSingleShoppingChunk(parsed.data.name);
    const finalName = parsedChunk?.name || parsed.data.name;
    const normalizedName = normalizeText(finalName);
    const quantity = parsed.data.quantity ?? parsedChunk?.quantity ?? 1;
    const unit = parsed.data.unit || parsedChunk?.unit || "un";
    const category =
      parsed.data.category ||
      parsedChunk?.category ||
      categorizeShoppingItem(finalName);

    // Deduplicate pending item in same list
    const existingPending = await db
      .select()
      .from(shoppingItems)
      .where(
        and(
          eq(shoppingItems.userId, user.id),
          eq(shoppingItems.listId, parsed.data.listId),
          eq(shoppingItems.normalizedName, normalizedName),
          eq(shoppingItems.isPurchased, false)
        )
      )
      .limit(1);

    if (existingPending[0]) {
      const [updated] = await db
        .update(shoppingItems)
        .set({
          quantity: existingPending[0].quantity + quantity,
          unit: unit !== "un" ? unit : existingPending[0].unit,
          updatedAt: new Date(),
        })
        .where(eq(shoppingItems.id, existingPending[0].id))
        .returning();
      return NextResponse.json({ item: updated, merged: true });
    }

    const [created] = await db
      .insert(shoppingItems)
      .values({
        userId: user.id,
        listId: parsed.data.listId,
        name: finalName,
        normalizedName,
        quantity,
        unit,
        category,
        isPurchased: false,
      })
      .returning();

    return NextResponse.json({ item: created, merged: false }, { status: 201 });
  } catch (err) {
    console.error("Add shopping item error:", err);
    return NextResponse.json(
      { error: "Erro ao adicionar produto." },
      { status: 500 }
    );
  }
}

export async function DELETE(req: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const listId = Number(searchParams.get("listId"));
  const mode = searchParams.get("mode") || "purchased"; // 'purchased' | 'all'

  if (!Number.isInteger(listId)) {
    return NextResponse.json({ error: "listId inválido" }, { status: 400 });
  }

  if (mode === "all") {
    await db
      .delete(shoppingItems)
      .where(
        and(eq(shoppingItems.userId, user.id), eq(shoppingItems.listId, listId))
      );
  } else {
    await db
      .delete(shoppingItems)
      .where(
        and(
          eq(shoppingItems.userId, user.id),
          eq(shoppingItems.listId, listId),
          eq(shoppingItems.isPurchased, true)
        )
      );
  }

  return NextResponse.json({ ok: true });
}
