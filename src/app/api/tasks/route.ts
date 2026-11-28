import { NextResponse } from "next/server";
import { z } from "zod";
import { and, asc, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { tasks } from "@/db/schema";
import { getSessionUser } from "@/lib/auth";
import { scheduleTaskNotifications } from "@/lib/notifications";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const status = searchParams.get("status");
  const category = searchParams.get("category");

  const conditions = [eq(tasks.userId, user.id)];
  if (status === "pendente" || status === "concluida") {
    conditions.push(eq(tasks.status, status));
  }
  if (category === "pessoal" || category === "profissional") {
    conditions.push(eq(tasks.category, category));
  }

  const rows = await db
    .select()
    .from(tasks)
    .where(and(...conditions))
    .orderBy(asc(tasks.status), asc(tasks.dueAt), desc(tasks.id));

  return NextResponse.json({ tasks: rows });
}

const createTaskSchema = z.object({
  title: z.string().trim().min(1, "Informe o título da tarefa"),
  description: z.string().trim().nullable().optional(),
  category: z.enum(["pessoal", "profissional"]).default("pessoal"),
  priority: z.enum(["baixa", "media", "alta"]).default("media"),
  dueAt: z
    .string()
    .nullable()
    .optional()
    .refine(
      (v) => !v || !Number.isNaN(Date.parse(v)),
      "Prazo inválido"
    ),
  reminderEnabled: z.boolean().default(true),
  reminderOffsets: z.array(z.number().int().min(0).max(43200)).default([60, 15]),
});

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  }

  try {
    const body = await req.json();
    const parsed = createTaskSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Dados inválidos" },
        { status: 400 }
      );
    }

    const dueAt = parsed.data.dueAt ? new Date(parsed.data.dueAt) : null;

    const [created] = await db
      .insert(tasks)
      .values({
        userId: user.id,
        title: parsed.data.title,
        description: parsed.data.description || null,
        category: parsed.data.category,
        priority: parsed.data.priority,
        dueAt,
        reminderEnabled: parsed.data.reminderEnabled,
        reminderOffsets: parsed.data.reminderOffsets,
        status: "pendente",
        source: "manual",
      })
      .returning();

    if (dueAt && parsed.data.reminderEnabled) {
      await scheduleTaskNotifications({
        userId: user.id,
        taskId: created.id,
        title: created.title,
        dueAt,
        reminderEnabled: true,
        offsetsMinutes: created.reminderOffsets,
      });
    }

    return NextResponse.json({ task: created }, { status: 201 });
  } catch (err) {
    console.error("Create task error:", err);
    return NextResponse.json(
      { error: "Erro ao criar tarefa." },
      { status: 500 }
    );
  }
}
