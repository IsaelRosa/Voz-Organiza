import { NextResponse } from "next/server";
import { z } from "zod";
import { and, asc, eq, gte, ilike, lte, or } from "drizzle-orm";
import { db } from "@/db";
import { appointments } from "@/db/schema";
import { getSessionUser } from "@/lib/auth";
import { scheduleAppointmentNotifications } from "@/lib/notifications";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const from = searchParams.get("from");
  const to = searchParams.get("to");
  const q = searchParams.get("q")?.trim();
  const status = searchParams.get("status");

  const conditions = [eq(appointments.userId, user.id)];

  if (from) {
    const d = new Date(from);
    if (!Number.isNaN(d.getTime())) conditions.push(gte(appointments.startAt, d));
  }
  if (to) {
    const d = new Date(to);
    if (!Number.isNaN(d.getTime())) conditions.push(lte(appointments.startAt, d));
  }
  if (status && ["scheduled", "cancelled", "completed"].includes(status)) {
    conditions.push(eq(appointments.status, status));
  }
  if (q) {
    const pattern = `%${q}%`;
    const searchCond = or(
      ilike(appointments.title, pattern),
      ilike(appointments.description, pattern),
      ilike(appointments.location, pattern)
    );
    if (searchCond) conditions.push(searchCond);
  }

  const items = await db
    .select()
    .from(appointments)
    .where(and(...conditions))
    .orderBy(asc(appointments.startAt));

  return NextResponse.json({ appointments: items });
}

const createAppointmentSchema = z.object({
  title: z.string().trim().min(1, "Informe o título do compromisso"),
  description: z.string().trim().nullable().optional(),
  startAt: z.string().refine((v) => !Number.isNaN(Date.parse(v)), "Data/horário inválido"),
  durationMinutes: z.number().int().min(5).max(1440).default(60),
  location: z.string().trim().nullable().optional(),
  participants: z.array(z.string().trim().min(1)).default([]),
  category: z.enum(["reuniao", "consulta", "pessoal", "geral"]).default("geral"),
  reminderOffsets: z.array(z.number().int().min(0).max(43200)).optional(),
});

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const parsed = createAppointmentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Dados inválidos" },
        { status: 400 }
      );
    }

    const startAt = new Date(parsed.data.startAt);
    const endAt = new Date(
      startAt.getTime() + parsed.data.durationMinutes * 60_000
    );
    const offsets =
      parsed.data.reminderOffsets || user.defaultReminderOffsets || [1440, 60, 15];

    const [created] = await db
      .insert(appointments)
      .values({
        userId: user.id,
        title: parsed.data.title,
        description: parsed.data.description || null,
        startAt,
        endAt,
        durationMinutes: parsed.data.durationMinutes,
        location: parsed.data.location || null,
        participants: parsed.data.participants,
        category: parsed.data.category,
        reminderOffsets: offsets,
        status: "scheduled",
        source: "manual",
      })
      .returning();

    await scheduleAppointmentNotifications({
      userId: user.id,
      appointmentId: created.id,
      title: created.title,
      startAt: created.startAt,
      offsetsMinutes: offsets,
    });

    return NextResponse.json({ appointment: created }, { status: 201 });
  } catch (err) {
    console.error("Create appointment error:", err);
    return NextResponse.json(
      { error: "Erro ao criar compromisso." },
      { status: 500 }
    );
  }
}
