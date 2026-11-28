import { NextResponse } from "next/server";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { summarizeDatabaseError } from "@/db/diagnostics";
import { conversationTurns, users } from "@/db/schema";
import {
  createSessionToken,
  ensureUserWorkspace,
  hashPassword,
  setSessionCookie,
} from "@/lib/auth";
import { DEMO_EMAIL } from "@/lib/demo-account";
import { acceptsSignupCode, requiresSignupCode } from "@/lib/signup-policy";

const registerSchema = z.object({
  name: z.string().trim().min(2, "Informe seu nome completo"),
  email: z.string().trim().email("E-mail inválido").toLowerCase(),
  password: z.string().min(6, "A senha deve ter no mínimo 6 caracteres"),
  signupCode: z.string().trim().max(256).optional(),
});

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = registerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Dados inválidos" },
        { status: 400 }
      );
    }

    if (!acceptsSignupCode(parsed.data.signupCode)) {
      return NextResponse.json({ error: "Informe o código de cadastro deste site." }, { status: 403 });
    }
    if (requiresSignupCode() && parsed.data.password.length < 12) {
      return NextResponse.json({ error: "Escolha uma senha com pelo menos 12 caracteres." }, { status: 400 });
    }
    if (parsed.data.email === DEMO_EMAIL) {
      return NextResponse.json({ error: "Escolha outro e-mail para a sua conta pessoal." }, { status: 400 });
    }

    const existing = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, parsed.data.email))
      .limit(1);

    if (existing.length > 0) {
      return NextResponse.json(
        { error: "Já existe uma conta cadastrada com este e-mail." },
        { status: 409 }
      );
    }

    const passwordHash = await hashPassword(parsed.data.password);
    const [created] = await db
      .insert(users)
      .values({
        name: parsed.data.name,
        email: parsed.data.email,
        passwordHash,
      })
      .returning();

    await ensureUserWorkspace(created.id);

    const firstName = created.name.split(" ")[0];
    await db.insert(conversationTurns).values({
      userId: created.id,
      role: "assistant",
      inputMode: "text",
      content: `Olá, ${firstName}! Seja bem-vindo(a) ao Voz & Organiza. Sou sua secretária virtual pessoal. Pressione o botão de microfone e fale naturalmente para agendar compromissos, anotar tarefas ou montar sua lista de supermercado.`,
      intent: "greeting",
      actionSummary: { type: "greeting" },
    });

    const token = await createSessionToken(created.id, created.email);
    await setSessionCookie(token);

    return NextResponse.json(
      {
        user: {
          id: created.id,
          name: created.name,
          email: created.email,
          timezone: created.timezone,
          themePreference: created.themePreference,
          ttsEnabled: created.ttsEnabled,
          defaultReminderOffsets: created.defaultReminderOffsets,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    console.error(`[db:register] ${summarizeDatabaseError(err)}`);
    return NextResponse.json(
      { error: "Erro ao criar conta. Tente novamente." },
      { status: 500 }
    );
  }
}
