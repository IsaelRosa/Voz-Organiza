import { eq } from "drizzle-orm";
import { db } from "@/db";
import {
  appointments,
  assistantContext,
  conversationTurns,
  notifications,
  shoppingItems,
  shoppingLists,
  tasks,
  users,
} from "@/db/schema";
import { hashPassword } from "@/lib/auth";
import {
  addDaysToYmd,
  getLocalParts,
  zonedPartsToUtcDate,
} from "@/lib/datetime-pt";
import { scheduleAppointmentNotifications } from "@/lib/notifications";

export const DEMO_EMAIL = "maria.demo@vozorganiza.app";

export async function ensureDemoUser() {
  const existing = await db
    .select()
    .from(users)
    .where(eq(users.email, DEMO_EMAIL))
    .limit(1);

  if (existing[0]) {
    return existing[0];
  }

  const passwordHash = await hashPassword("VozDemo2026!");
  const [user] = await db
    .insert(users)
    .values({
      name: "Maria Clara Silva",
      email: DEMO_EMAIL,
      passwordHash,
      timezone: "America/Sao_Paulo",
      themePreference: "light",
      ttsEnabled: true,
      defaultReminderOffsets: [1440, 60, 15],
    })
    .returning();

  const tz = user.timezone;
  const nowParts = getLocalParts(new Date(), tz);
  const today = { year: nowParts.year, month: nowParts.month, day: nowParts.day };
  const tomorrow = addDaysToYmd(today, 1);
  const dayPlus2 = addDaysToYmd(today, 2);
  const dayPlus4 = addDaysToYmd(today, 4);

  // Appointments
  const apptsToCreate = [
    {
      title: "Reunião com a equipe da Kronos",
      description: "Discutir o desenvolvimento do sistema e sprint da semana.",
      startAt: zonedPartsToUtcDate({ ...tomorrow, hour: 10, minute: 0 }, tz),
      durationMinutes: 60,
      location: "Google Meet",
      participants: ["Equipe da Kronos", "Lucas Mendes", "Ana Paula"],
      category: "reuniao",
    },
    {
      title: "Almoço de alinhamento com o pessoal da empresa",
      description: "Planejamento de metas do trimestre.",
      startAt: zonedPartsToUtcDate({ ...today, hour: 12, minute: 30 }, tz),
      durationMinutes: 90,
      location: "Bistrô Central",
      participants: ["Pessoal da empresa"],
      category: "pessoal",
    },
    {
      title: "Consulta odontológica",
      description: "Avaliação semestral de rotina.",
      startAt: zonedPartsToUtcDate({ ...dayPlus2, hour: 15, minute: 0 }, tz),
      durationMinutes: 45,
      location: "Clínica Sorriso — Sala 204",
      participants: ["Dra. Camila Rocha"],
      category: "consulta",
    },
    {
      title: "Reunião sobre gestão de resíduos",
      description: "Projeto de extensão com o pessoal da universidade.",
      startAt: zonedPartsToUtcDate({ ...dayPlus4, hour: 14, minute: 0 }, tz),
      durationMinutes: 60,
      location: "Campus Central — Auditório B",
      participants: ["Pessoal da universidade"],
      category: "reuniao",
    },
  ];

  let firstApptId: number | null = null;
  for (const a of apptsToCreate) {
    const endAt = new Date(a.startAt.getTime() + a.durationMinutes * 60_000);
    const [inserted] = await db
      .insert(appointments)
      .values({
        userId: user.id,
        title: a.title,
        description: a.description,
        startAt: a.startAt,
        endAt,
        durationMinutes: a.durationMinutes,
        location: a.location,
        participants: a.participants,
        category: a.category,
        reminderOffsets: [1440, 60, 15],
        status: "scheduled",
        source: "voice",
      })
      .returning();

    if (!firstApptId) firstApptId = inserted.id;

    await scheduleAppointmentNotifications({
      userId: user.id,
      appointmentId: inserted.id,
      title: inserted.title,
      startAt: inserted.startAt,
      offsetsMinutes: [1440, 60, 15],
    });
  }

  // Shopping lists
  const [superList] = await db
    .insert(shoppingLists)
    .values({
      userId: user.id,
      name: "Supermercado",
      icon: "shopping-cart",
      isDefault: true,
    })
    .returning();

  const [farmaciaList] = await db
    .insert(shoppingLists)
    .values({
      userId: user.id,
      name: "Farmácia",
      icon: "pill",
      isDefault: false,
    })
    .returning();

  await db.insert(shoppingItems).values([
    {
      userId: user.id,
      listId: superList.id,
      name: "Leite",
      normalizedName: "leite",
      quantity: 2,
      unit: "litros",
      category: "Alimentação",
      isPurchased: false,
    },
    {
      userId: user.id,
      listId: superList.id,
      name: "Café",
      normalizedName: "cafe",
      quantity: 1,
      unit: "pacote",
      category: "Alimentação",
      isPurchased: false,
    },
    {
      userId: user.id,
      listId: superList.id,
      name: "Arroz",
      normalizedName: "arroz",
      quantity: 1,
      unit: "pacote",
      category: "Alimentação",
      isPurchased: false,
    },
    {
      userId: user.id,
      listId: superList.id,
      name: "Feijão",
      normalizedName: "feijao",
      quantity: 1,
      unit: "kg",
      category: "Alimentação",
      isPurchased: false,
    },
    {
      userId: user.id,
      listId: superList.id,
      name: "Detergente",
      normalizedName: "detergente",
      quantity: 2,
      unit: "un",
      category: "Limpeza",
      isPurchased: false,
    },
    {
      userId: user.id,
      listId: superList.id,
      name: "Sabão em pó",
      normalizedName: "sabao em po",
      quantity: 1,
      unit: "caixa",
      category: "Limpeza",
      isPurchased: false,
    },
    {
      userId: user.id,
      listId: superList.id,
      name: "Banana",
      normalizedName: "banana",
      quantity: 1,
      unit: "dúzia",
      category: "Hortifruti",
      isPurchased: false,
    },
    {
      userId: user.id,
      listId: superList.id,
      name: "Papel higiênico",
      normalizedName: "papel higienico",
      quantity: 1,
      unit: "pacote",
      category: "Higiene",
      isPurchased: true,
      purchasedAt: new Date(),
    },
    {
      userId: user.id,
      listId: farmaciaList.id,
      name: "Protetor solar",
      normalizedName: "protetor solar",
      quantity: 1,
      unit: "un",
      category: "Higiene",
      isPurchased: false,
    },
  ]);

  // Tasks
  await db.insert(tasks).values([
    {
      userId: user.id,
      title: "Pagar a conta de água",
      category: "pessoal",
      priority: "alta",
      dueAt: zonedPartsToUtcDate({ ...tomorrow, hour: 11, minute: 0 }, tz),
      reminderEnabled: true,
      reminderOffsets: [60, 15],
      status: "pendente",
      source: "voice",
    },
    {
      userId: user.id,
      title: "Enviar o relatório semanal",
      category: "profissional",
      priority: "alta",
      dueAt: zonedPartsToUtcDate({ ...dayPlus2, hour: 17, minute: 0 }, tz),
      reminderEnabled: true,
      reminderOffsets: [60, 15],
      status: "pendente",
      source: "voice",
    },
    {
      userId: user.id,
      title: "Ligar para o Fernando",
      category: "pessoal",
      priority: "media",
      dueAt: zonedPartsToUtcDate({ ...tomorrow, hour: 9, minute: 0 }, tz),
      reminderEnabled: true,
      reminderOffsets: [60, 15],
      status: "pendente",
      source: "voice",
    },
    {
      userId: user.id,
      title: "Revisar orçamento mensal",
      category: "pessoal",
      priority: "baixa",
      dueAt: zonedPartsToUtcDate({ ...today, hour: 18, minute: 0 }, tz),
      reminderEnabled: false,
      status: "concluida",
      completedAt: new Date(),
      source: "manual",
    },
  ]);

  // Conversation history
  await db.insert(conversationTurns).values([
    {
      userId: user.id,
      role: "assistant",
      inputMode: "text",
      content:
        "Olá, Maria! Sou sua secretária virtual pessoal. Você pode pressionar o microfone e falar comigo naturalmente para agendar compromissos, anotar tarefas ou atualizar sua lista de supermercado.",
      intent: "greeting",
      actionSummary: { type: "greeting" },
    },
  ]);

  // One recent delivered in-app notification so notification feed looks rich immediately
  await db.insert(notifications).values({
    userId: user.id,
    entityType: "appointment",
    entityId: firstApptId,
    offsetMinutes: 1440,
    title: "Lembrete de compromisso",
    message:
      "Você tem uma reunião amanhã às 10h: Reunião com a equipe da Kronos.",
    scheduledFor: new Date(),
    sentAt: new Date(),
    channel: "push",
    deliveryStatus: "sent",
    deliveryLog: "Notificação inicial registrada no painel.",
  });

  await db
    .insert(assistantContext)
    .values({
      userId: user.id,
      lastShoppingListId: superList.id,
      lastAppointmentId: firstApptId,
    })
    .onConflictDoNothing();

  return user;
}
