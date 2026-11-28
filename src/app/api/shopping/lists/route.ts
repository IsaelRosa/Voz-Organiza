import { NextResponse } from "next/server";
import { z } from "zod";
import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { shoppingItems, shoppingLists } from "@/db/schema";
import { ensureUserWorkspace, getSessionUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  }

  await ensureUserWorkspace(user.id);

  const lists = await db
    .select()
    .from(shoppingLists)
    .where(eq(shoppingLists.userId, user.id))
    .orderBy(asc(shoppingLists.id));

  const items = await db
    .select()
    .from(shoppingItems)
    .where(eq(shoppingItems.userId, user.id))
    .orderBy(asc(shoppingItems.isPurchased), asc(shoppingItems.category), asc(shoppingItems.id));

  return NextResponse.json({ lists, items });
}

const createListSchema = z.object({
  name: z.string().trim().min(1, "Informe o nome da lista").max(60),
  icon: z.string().trim().default("shopping-cart"),
});

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const parsed = createListSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Dados inválidos" },
        { status: 400 }
      );
    }

    const [created] = await db
      .insert(shoppingLists)
      .values({
        userId: user.id,
        name: parsed.data.name,
        icon: parsed.data.icon,
        isDefault: false,
      })
      .returning();

    return NextResponse.json({ list: created }, { status: 201 });
  } catch (err) {
    console.error("Create list error:", err);
    return NextResponse.json(
      { error: "Erro ao criar lista de compras." },
      { status: 500 }
    );
  }
}
