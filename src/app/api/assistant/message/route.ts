import { NextResponse } from "next/server";
import { z } from "zod";
import { asc, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { assistantContext, conversationTurns } from "@/db/schema";
import { getSessionUser } from "@/lib/auth";
import { processAssistantMessage } from "@/lib/assistant-engine";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  }

  const turns = await db
    .select()
    .from(conversationTurns)
    .where(eq(conversationTurns.userId, user.id))
    .orderBy(desc(conversationTurns.id))
    .limit(60);

  const ctx = await db
    .select()
    .from(assistantContext)
    .where(eq(assistantContext.userId, user.id))
    .limit(1);

  return NextResponse.json({
    turns: turns.reverse(),
    context: ctx[0] || null,
  });
}

const postMessageSchema = z.object({
  message: z.string().trim().min(1, "Mensagem vazia").max(1500),
  inputMode: z.enum(["voice", "text"]).default("text"),
});

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const parsed = postMessageSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Mensagem inválida" },
        { status: 400 }
      );
    }

    const result = await processAssistantMessage({
      userId: user.id,
      message: parsed.data.message,
      inputMode: parsed.data.inputMode,
    });

    const turns = await db
      .select()
      .from(conversationTurns)
      .where(eq(conversationTurns.userId, user.id))
      .orderBy(asc(conversationTurns.id))
      .limit(80);

    return NextResponse.json({
      ...result,
      turns,
    });
  } catch (err) {
    console.error("Assistant message error:", err);
    return NextResponse.json(
      { error: "Erro ao processar comando com o assistente." },
      { status: 500 }
    );
  }
}

export async function DELETE() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  }

  await db
    .delete(conversationTurns)
    .where(eq(conversationTurns.userId, user.id));

  await db
    .update(assistantContext)
    .set({
      pendingSlot: null,
      pendingConfirmation: null,
      updatedAt: new Date(),
    })
    .where(eq(assistantContext.userId, user.id));

  const firstName = user.name.split(" ")[0];
  const [welcome] = await db
    .insert(conversationTurns)
    .values({
      userId: user.id,
      role: "assistant",
      inputMode: "text",
      content: `Conversa reiniciada, ${firstName}! Como posso ajudar você agora?`,
      intent: "greeting",
      actionSummary: { type: "greeting" },
    })
    .returning();

  return NextResponse.json({ turns: [welcome] });
}
