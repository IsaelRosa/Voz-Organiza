import { NextResponse } from "next/server";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { appointments } from "@/db/schema";
import { getSessionUser } from "@/lib/auth";
import {
  cancelEntityNotifications,
  scheduleAppointmentNotifications,
} from "@/lib/notifications";

const updateAppointmentSchema = z.object({
  title: z.string().trim().min(1).optional(),
  description: z.string().trim().nullable().optional(),
  startAt: z
    .string()
    .refine((v) => !Number.isNaN(Date.parse(v)), "Data/horário inválido")
    .optional(),
  durationMinutes: z.number().int().min(5).max(1440).optional(),
  location: z.string().trim().nullable().optional(),
  participants: z.array(z.string().trim().min(1)).optional(),
  category: z.enum(["reuniao", "consulta", "pessoal", "geral"]).optional(),
  reminderOffsets: z.array(z.number().int().min(0).max(43200)).optional(),
  status: z.enum(["scheduled", "cancelled", "completed"]).optional(),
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
  const apptId = Number(id);
  if (!Number.isInteger(apptId)) {
    return NextResponse.json({ error: "ID inválido" }, { status: 400 });
  }

  const existing = await db
    .select()
    .from(appointments)
    .where(and(eq(appointments.id, apptId), eq(appointments.userId, user.id)))
    .limit(1);

  if (!existing[0]) {
    return NextResponse.json(
      { error: "Compromisso não encontrado" },
      { status: 404 }
    );
  }

  try {
    const body = await req.json();
    const parsed = updateAppointmentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Dados inválidos" },
        { status: 400 }
      );
    }

    const prev = existing[0];
    const startAt = parsed.data.startAt
      ? new Date(parsed.data.startAt)
      : prev.startAt;
    const durationMinutes =
      parsed.data.durationMinutes ?? prev.durationMinutes;
    const endAt = new Date(startAt.getTime() + durationMinutes * 60_000);
    const status = parsed.data.status ?? prev.status;
    const offsets = parsed.data.reminderOffsets ?? prev.reminderOffsets;

    const [updated] = await db
      .update(appointments)
      .set({
        title: parsed.data.title ?? prev.title,
        description:
          parsed.data.description !== undefined
            ? parsed.data.description
            : prev.description,
        startAt,
        endAt,
        durationMinutes,
        location:
          parsed.data.location !== undefined
            ? parsed.data.location
            : prev.location,
        participants: parsed.data.participants ?? prev.participants,
        category: parsed.data.category ?? prev.category,
        reminderOffsets: offsets,
        status,
        updatedAt: new Date(),
      })
      .where(and(eq(appointments.id, apptId), eq(appointments.userId, user.id)))
      .returning();

    if (status === "cancelled" || status === "completed") {
      await cancelEntityNotifications(user.id, "appointment", apptId);
    } else {
      await scheduleAppointmentNotifications({
        userId: user.id,
        appointmentId: updated.id,
        title: updated.title,
        startAt: updated.startAt,
        offsetsMinutes: updated.reminderOffsets,
      });
    }

    return NextResponse.json({ appointment: updated });
  } catch (err) {
    console.error("Update appointment error:", err);
    return NextResponse.json(
      { error: "Erro ao atualizar compromisso." },
      { status: 500 }
    );
  }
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
  const apptId = Number(id);
  if (!Number.isInteger(apptId)) {
    return NextResponse.json({ error: "ID inválido" }, { status: 400 });
  }

  const deleted = await db
    .delete(appointments)
    .where(and(eq(appointments.id, apptId), eq(appointments.userId, user.id)))
    .returning();

  if (deleted.length === 0) {
    return NextResponse.json(
      { error: "Compromisso não encontrado" },
      { status: 404 }
    );
  }

  await cancelEntityNotifications(user.id, "appointment", apptId);
  return NextResponse.json({ ok: true });
}
