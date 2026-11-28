import { NextResponse } from "next/server";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";
import { getSessionUser } from "@/lib/auth";
import { getExternalMessagingStatus } from "@/lib/messaging";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ user: null }, { status: 401 });
  }
  return NextResponse.json({
    user,
    capabilities: {
      aiEnhanced: Boolean(process.env.OPENAI_API_KEY),
      messaging: getExternalMessagingStatus(),
    },
  });
}

const patchProfileSchema = z.object({
  name: z.string().trim().min(2).optional(),
  timezone: z.string().trim().min(3).optional(),
  themePreference: z.enum(["light", "dark"]).optional(),
  ttsEnabled: z.boolean().optional(),
  phoneNumber: z.string().trim().nullable().optional(),
  whatsappOptIn: z.boolean().optional(),
  smsOptIn: z.boolean().optional(),
  defaultReminderOffsets: z
    .array(z.number().int().min(0).max(43200))
    .min(1)
    .max(6)
    .optional(),
});

export async function PATCH(req: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const parsed = patchProfileSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Dados inválidos" },
        { status: 400 }
      );
    }

    const [updated] = await db
      .update(users)
      .set({
        ...parsed.data,
        updatedAt: new Date(),
      })
      .where(eq(users.id, user.id))
      .returning({
        id: users.id,
        name: users.name,
        email: users.email,
        timezone: users.timezone,
        themePreference: users.themePreference,
        ttsEnabled: users.ttsEnabled,
        phoneNumber: users.phoneNumber,
        whatsappOptIn: users.whatsappOptIn,
        smsOptIn: users.smsOptIn,
        defaultReminderOffsets: users.defaultReminderOffsets,
        createdAt: users.createdAt,
      });

    return NextResponse.json({ user: updated });
  } catch (err) {
    console.error("Update profile error:", err);
    return NextResponse.json(
      { error: "Erro ao atualizar preferências." },
      { status: 500 }
    );
  }
}
