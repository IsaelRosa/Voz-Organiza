import { NextResponse } from "next/server";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { shoppingLists } from "@/db/schema";
import { getSessionUser } from "@/lib/auth";

const renameSchema = z.object({
  name: z.string().trim().min(1).max(60),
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
  const listId = Number(id);
  if (!Number.isInteger(listId)) {
    return NextResponse.json({ error: "ID inválido" }, { status: 400 });
  }

  const body = await req.json();
  const parsed = renameSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Nome inválido" }, { status: 400 });
  }

  const [updated] = await db
    .update(shoppingLists)
    .set({ name: parsed.data.name, updatedAt: new Date() })
    .where(and(eq(shoppingLists.id, listId), eq(shoppingLists.userId, user.id)))
    .returning();

  if (!updated) {
    return NextResponse.json({ error: "Lista não encontrada" }, { status: 404 });
  }
  return NextResponse.json({ list: updated });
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
  const listId = Number(id);
  if (!Number.isInteger(listId)) {
    return NextResponse.json({ error: "ID inválido" }, { status: 400 });
  }

  const list = await db
    .select()
    .from(shoppingLists)
    .where(and(eq(shoppingLists.id, listId), eq(shoppingLists.userId, user.id)))
    .limit(1);

  if (!list[0]) {
    return NextResponse.json({ error: "Lista não encontrada" }, { status: 404 });
  }

  if (list[0].isDefault) {
    return NextResponse.json(
      { error: "A lista principal de supermercado não pode ser excluída." },
      { status: 400 }
    );
  }

  await db
    .delete(shoppingLists)
    .where(and(eq(shoppingLists.id, listId), eq(shoppingLists.userId, user.id)));

  return NextResponse.json({ ok: true });
}
