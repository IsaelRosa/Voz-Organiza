import { NextResponse } from "next/server";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { tasks } from "@/db/schema";
import { getSessionUser } from "@/lib/auth";
import {
  cancelEntityNotifications,
  scheduleTaskNotifications,
} from "@/lib/notifications";

const updateTaskSchema = z.object({
  title: z.string().trim().min(1).optional(),
  description: z.string().trim().nullable().optional(),
  category: z.enum(["pessoal", "profissional"]).optional(),
  priority: z.enum(["baixa", "media", "alta"]).optional(),
  dueAt: z
    .string()
    .nullable()
    .optional()
    .refine(
      (v) => v === undefined || v === null || !Number.isNaN(Date.parse(v)),
      "Prazo inválido"
    ),
  reminderEnabled: z.boolean().optional(),
  reminderOffsets: z.array(z.number().int().min(0).max(43200)).optional(),
  status: z.enum(["pendente", "concluida"]).optional(),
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
  const taskId = Number(id);
  if (!Number.isInteger(taskId)) {
    return NextResponse.json({ error: "ID inválido" }, { status: 400 });
  }

  const existing = await db
    .select()
    .from(tasks)
    .where(and(eq(tasks.id, taskId), eq(tasks.userId, user.id)))
    .limit(1);

  if (!existing[0]) {
    return NextResponse.json(
      { error: "Tarefa não encontrada" },
      { status: 404 }
    );
  }

  try {
    const body = await req.json();
    const parsed = updateTaskSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Dados inválidos" },
        { status: 400 }
      );
    }

    const prev = existing[0];
    const nextStatus = parsed.data.status ?? prev.status;
    const nextDueAt =
      parsed.data.dueAt === undefined
        ? prev.dueAt
        : parsed.data.dueAt
        ? new Date(parsed.data.dueAt)
        : null;
    const nextReminderEnabled =
      parsed.data.reminderEnabled ?? prev.reminderEnabled;
    const nextOffsets = parsed.data.reminderOffsets ?? prev.reminderOffsets;

    const [updated] = await db
      .update(tasks)
      .set({
        title: parsed.data.title ?? prev.title,
        description:
          parsed.data.description !== undefined
            ? parsed.data.description
            : prev.description,
        category: parsed.data.category ?? prev.category,
        priority: parsed.data.priority ?? prev.priority,
        dueAt: nextDueAt,
        reminderEnabled: nextReminderEnabled,
        reminderOffsets: nextOffsets,
        status: nextStatus,
        completedAt:
          nextStatus === "concluida"
            ? prev.completedAt || new Date()
            : null,
        updatedAt: new Date(),
      })
      .where(and(eq(tasks.id, taskId), eq(tasks.userId, user.id)))
      .returning();

    if (nextStatus === "concluida") {
      await cancelEntityNotifications(user.id, "task", taskId);
    } else {
      await scheduleTaskNotifications({
        userId: user.id,
        taskId: updated.id,
        title: updated.title,
        dueAt: updated.dueAt,
        reminderEnabled: updated.reminderEnabled,
        offsetsMinutes: updated.reminderOffsets,
      });
    }

    return NextResponse.json({ task: updated });
  } catch (err) {
    console.error("Update task error:", err);
    return NextResponse.json(
      { error: "Erro ao atualizar tarefa." },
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
  const taskId = Number(id);
  if (!Number.isInteger(taskId)) {
    return NextResponse.json({ error: "ID inválido" }, { status: 400 });
  }

  const deleted = await db
    .delete(tasks)
    .where(and(eq(tasks.id, taskId), eq(tasks.userId, user.id)))
    .returning();

  if (deleted.length === 0) {
    return NextResponse.json(
      { error: "Tarefa não encontrada" },
      { status: 404 }
    );
  }

  await cancelEntityNotifications(user.id, "task", taskId);
  return NextResponse.json({ ok: true });
}
