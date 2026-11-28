import { NextResponse } from "next/server";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import {
  createSessionToken,
  ensureUserWorkspace,
  setSessionCookie,
  verifyPassword,
} from "@/lib/auth";
import { ensureDemoUser } from "@/lib/seed";
import { DEMO_EMAIL } from "@/lib/demo-account";
import { requiresSignupCode } from "@/lib/signup-policy";

const loginSchema = z.union([
  z.object({ demo: z.literal(true) }),
  z.object({
    email: z.string().trim().email("E-mail inválido").toLowerCase(),
    password: z.string().min(1, "Informe a senha"),
  }),
]);

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Credenciais inválidas" },
        { status: 400 }
      );
    }

    if (requiresSignupCode() && ("demo" in parsed.data || parsed.data.email === DEMO_EMAIL)) {
      return NextResponse.json({ error: "Conta Demo indisponível neste site." }, { status: 403 });
    }

    if ("demo" in parsed.data) {
      const demoUser = await ensureDemoUser();
      await ensureUserWorkspace(demoUser.id);
      const token = await createSessionToken(demoUser.id, demoUser.email);
      await setSessionCookie(token);

      return NextResponse.json({
        user: {
          id: demoUser.id,
          name: demoUser.name,
          email: demoUser.email,
          timezone: demoUser.timezone,
          themePreference: demoUser.themePreference,
          ttsEnabled: demoUser.ttsEnabled,
          defaultReminderOffsets: demoUser.defaultReminderOffsets,
        },
      });
    }

    const found = await db
      .select()
      .from(users)
      .where(eq(users.email, parsed.data.email))
      .limit(1);

    const user = found[0];
    if (!user) {
      return NextResponse.json(
        { error: "E-mail ou senha incorretos." },
        { status: 401 }
      );
    }

    const ok = await verifyPassword(parsed.data.password, user.passwordHash);
    if (!ok) {
      return NextResponse.json(
        { error: "E-mail ou senha incorretos." },
        { status: 401 }
      );
    }

    await ensureUserWorkspace(user.id);
    const token = await createSessionToken(user.id, user.email);
    await setSessionCookie(token);

    return NextResponse.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        timezone: user.timezone,
        themePreference: user.themePreference,
        ttsEnabled: user.ttsEnabled,
        defaultReminderOffsets: user.defaultReminderOffsets,
      },
    });
  } catch (err) {
    console.error("Login error:", err);
    return NextResponse.json(
      { error: "Erro ao realizar login." },
      { status: 500 }
    );
  }
}
