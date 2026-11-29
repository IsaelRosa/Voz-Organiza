import { and, asc, desc, eq, gte, lte } from "drizzle-orm";
import { db } from "@/db";
import {
  appointments,
  assistantContext,
  conversationTurns,
  shoppingItems,
  shoppingLists,
  tasks,
  users,
  type PendingConfirmationState,
  type PendingSlotState,
} from "@/db/schema";
import {
  addDaysToYmd,
  formatFriendlyDatePt,
  formatFriendlyDateTimePt,
  formatTimePt,
  getLocalParts,
  normalizeText,
  parsePortugueseDateTime,
  zonedPartsToUtcDate,
  type ParsedDateTimePt,
} from "@/lib/datetime-pt";
import {
  cancelEntityNotifications,
  scheduleAppointmentNotifications,
  scheduleTaskNotifications,
} from "@/lib/notifications";
import { planAssistantAppointmentOffsets } from "@/lib/reminder-schedule";
import {
  extractShoppingItemsFromSentence,
  extractTargetListName,
  formatShoppingItemLine,
  isShoppingAddCommand,
  parseShoppingAddition,
  type ParsedShoppingItem,
} from "@/lib/shopping-parser";

export interface AssistantActionSummary {
  type:
    | "greeting"
    | "appointment_created"
    | "appointment_updated"
    | "appointment_cancelled"
    | "appointments_listed"
    | "shopping_items_added"
    | "shopping_items_purchased"
    | "shopping_list_shown"
    | "shopping_list_cleared"
    | "task_created"
    | "task_completed"
    | "tasks_listed"
    | "slot_requested"
    | "confirmation_requested"
    | "confirmation_aborted"
    | "help"
    | "fallback";
  affectedIds?: number[];
  navigateTab?: "dashboard" | "agenda" | "compras" | "tarefas";
  details?: Record<string, unknown>;
}

export interface AssistantTurnResponse {
  reply: string;
  intent: string;
  actionSummary: AssistantActionSummary;
  userTurnId: number;
  assistantTurnId: number;
}

function capitalize(str: string): string {
  const s = str.trim();
  if (!s) return s;
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function extractParticipantsAndTopic(rawText: string): {
  participants: string[];
  topic: string | null;
  location: string | null;
  category: "reuniao" | "consulta" | "pessoal" | "geral";
  baseNoun: string;
} {
  const norm = normalizeText(rawText);
  let category: "reuniao" | "consulta" | "pessoal" | "geral" = "geral";
  let baseNoun = "Compromisso";

  if (/\breuniao\b/.test(norm)) {
    category = "reuniao";
    baseNoun = "Reunião";
  } else if (/\bconsulta\b|\bmedico\b|\bdentista\b|\bexame\b/.test(norm)) {
    category = "consulta";
    baseNoun = /\bdentista\b/.test(norm)
      ? "Consulta no dentista"
      : /\bexame\b/.test(norm)
      ? "Exame"
      : "Consulta";
  } else if (/\balmoco\b|\bjantar\b|\bcafe\b|\baniversario\b/.test(norm)) {
    category = "pessoal";
    if (/\balmoco\b/.test(norm)) baseNoun = "Almoço";
    else if (/\bjantar\b/.test(norm)) baseNoun = "Jantar";
    else if (/\baniversario\b/.test(norm)) baseNoun = "Aniversário";
    else baseNoun = "Encontro";
  } else if (/\bentrevista\b/.test(norm)) {
    category = "reuniao";
    baseNoun = "Entrevista";
  } else if (/\bcall\b|\bvideoconferencia\b/.test(norm)) {
    category = "reuniao";
    baseNoun = "Videoconferência";
  }

  // Extract topic ("sobre ...", "para discutir ...", "para tratar de ...", "assunto ...")
  let topic: string | null = null;
  const topicPatterns = [
    /(?:para\s+(?:discutir|tratar|falar\s+sobre|alinhar|apresentar|definir)|sobre\s+o\s+assunto|sobre|com\s+o\s+tema|assunto\s*:?)\s+([^.,;!?]+?)(?=\s+(?:na|no|em|[àa]s|(?:para\s+)?(?:depois\s+de\s+amanh[ãa]|amanh[ãa]|hoje)|com\s+a|com\s+o|pelo|via)(?=\s|[.,;!?]|$)|[.,;!?]|$)/i,
    /(?:sobre|para\s+discutir|para\s+tratar\s+de)\s+([^.,;!?]+)$/i,
  ];
  for (const pat of topicPatterns) {
    const m = rawText.match(pat);
    if (m && m[1]) {
      const candidate = m[1]
        .replace(/^(?:o|a|os|as)\s+/i, "")
        .replace(/\.$/, "")
        .trim();
      if (
        candidate.length >= 3 &&
        !/^(amanhã|amanha|hoje|segunda|terça|quarta|quinta|sexta|sábado|domingo)/i.test(
          candidate
        )
      ) {
        topic = candidate;
        break;
      }
    }
  }

  // Extract participants ("com o pessoal da universidade", "com a equipe da Kronos", "com João e Maria")
  const participants: string[] = [];
  const partMatch = rawText.match(
    /\bcom\s+((?:a|o|os|as)?\s*(?:equipe|pessoal|time|grupo|dr\.?|dra\.?)?\s*[\p{L}0-9\s.'-]+?)(?=\s+(?:na|no|em|para|sobre|[àa]s|depois\s+de\s+amanh[ãa]|amanh[ãa]|hoje|coloque|marque|agende)(?=\s|[.,;!?]|$)|[.,;!?]|$)/iu
  );
  if (partMatch && partMatch[1]) {
    const rawPart = partMatch[1]
      .replace(/^(?:o|a|os|as)\s+/i, "")
      .trim();
    if (rawPart.length >= 2 && !/^\d+/.test(rawPart)) {
      participants.push(capitalize(rawPart));
    }
  }

  // Extract location ("na sala 3", "no escritório", "via Zoom", "pelo Google Meet", "na clínica")
  let location: string | null = null;
  const locMatch = rawText.match(
    /\b(?:na|no|em|via|pelo|pela)\s+(sala\s+[\p{L}0-9-]+|escrit[óo]rio|cl[íi]nica|consult[óo]rio|universidade|faculdade|empresa|zoom|google\s+meet|meet|teams|online|presencial)\b/iu
  );
  if (locMatch && locMatch[1]) {
    location = capitalize(locMatch[1]);
  }

  return { participants, topic, location, category, baseNoun };
}

function buildAppointmentTitle(info: {
  baseNoun: string;
  participants: string[];
  topic: string | null;
}): string {
  if (info.participants.length > 0 && info.topic) {
    return `${info.baseNoun} com ${info.participants[0]} — ${capitalize(info.topic)}`;
  }
  if (info.participants.length > 0) {
    return `${info.baseNoun} com ${info.participants[0]}`;
  }
  if (info.topic) {
    return `${info.baseNoun} sobre ${info.topic}`;
  }
  return info.baseNoun;
}

function getAppointmentDate(dt: ParsedDateTimePt): ParsedDateTimePt["dateYmd"] {
  // A week or month is useful for searches, but not a specific booking date.
  if (dt.rangeType === "week" || dt.rangeType === "next_week" || dt.rangeType === "month") {
    return null;
  }
  return dt.dateYmd;
}

function extractTaskCommand(rawText: string): string | null {
  const command = rawText.replace(
    /^(?:(?:por\s+favor|agora|ent[aã]o|(?:eu\s+)?quero|preciso|pode|poderia)[\s,]+)*/i,
    ""
  );
  const prefix = command.match(
    /^(?:me\s+lembr(?:e|ar)(?:\s+de)?|lembre[-\s]+me(?:\s+de)?|lembrar\s+de|(?:(?:cri(?:ar|e|a)|adicion(?:ar|e|a)|anot(?:ar|e|a)|colo(?:car|ca|que))\s+(?:como\s+)?(?:(?:uma|a)\s+)?)?(?:nova\s+)?tarefa(?:\s+(?:de|para|[eé]|adicionar))?)(?=\s|[,:;.!?-]|$)/i
  );
  return prefix ? command.slice(prefix[0].length).replace(/^[\s,:;.!?-]+/, "") : null;
}

function isExplicitNewIntentCommand(norm: string): boolean {
  // Check the start of a new command, not words inside an answer such as
  // "enviar a lista de compras" when we asked for the name of a task.
  return /^(?:(?:por favor|agora|entao|quero|pode)[\s,]+)*(?:agende|agendar|marque|marcar|tenho uma|tenho um|coloque na (?:minha )?agenda|mostre|quais|o que tenho|o que falta|o que preciso|ja comprei|conclui|cancele|desmarque|exclua|limpe|bom dia|boa tarde|boa noite|ola|oi|ajuda|obrigado|obrigada)\b/.test(norm);
}

async function getOrCreateContext(userId: number, defaultListId: number) {
  const rows = await db
    .select()
    .from(assistantContext)
    .where(eq(assistantContext.userId, userId))
    .limit(1);

  if (rows[0]) return rows[0];

  const [created] = await db
    .insert(assistantContext)
    .values({
      userId,
      lastShoppingListId: defaultListId,
    })
    .returning();
  return created;
}

async function updateContext(
  userId: number,
  patch: Partial<{
    lastShoppingListId: number | null;
    lastAppointmentId: number | null;
    lastTaskId: number | null;
    pendingSlot: PendingSlotState | null;
    pendingConfirmation: PendingConfirmationState | null;
  }>
) {
  await db
    .update(assistantContext)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(assistantContext.userId, userId));
}

type ShoppingListRow = typeof shoppingLists.$inferSelect;

function contextualShoppingList(lists: readonly ShoppingListRow[], lastListId: number | null) {
  return lists.find((list) => list.id === lastListId) || lists.find((list) => list.isDefault) || lists[0];
}

function resolveShoppingList(lists: readonly ShoppingListRow[], rawText: string, lastListId: number | null) {
  const targetName = extractTargetListName(rawText);
  if (!targetName) return contextualShoppingList(lists, lastListId);
  return lists.find((list) => normalizeText(list.name) === normalizeText(targetName));
}

async function maybePolishReplyWithOpenAI(params: {
  userName: string;
  userMessage: string;
  factualReply: string;
}): Promise<string> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return params.factualReply;

  try {
    const res = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || "gpt-4o-mini",
        temperature: 0.3,
        max_tokens: 220,
        messages: [
          {
            role: "system",
            content:
              "Você é a secretária virtual pessoal do aplicativo Voz & Organiza. Seja educada, objetiva, prestativa e natural em português brasileiro. Reescreva ou confirme a resposta factual preservando EXATAMENTE todos os dados, horários, itens e confirmações sem inventar nada.",
          },
          {
            role: "user",
            content: `Usuário (${params.userName}): "${params.userMessage}"\nResposta factual executada no sistema: "${params.factualReply}"`,
          },
        ],
      }),
    });

    if (!res.ok) return params.factualReply;
    const data = await res.json();
    const content = data?.choices?.[0]?.message?.content?.trim();
    return content || params.factualReply;
  } catch {
    return params.factualReply;
  }
}

export async function processAssistantMessage(params: {
  userId: number;
  message: string;
  inputMode: "voice" | "text";
}): Promise<AssistantTurnResponse> {
  const rawText = params.message.trim();
  const norm = normalizeText(rawText);
  const taskCommand = extractTaskCommand(rawText);
  const shoppingShortcut = /^(?:lista\s+(?:de|do|da)\s+)?(?:supermercado|mercado|farmacia)[.!?]*$|^lista\s+de\s+compras[.!?]*$/.test(norm);
  const shoppingRequested = taskCommand === null && (
    shoppingShortcut || (isShoppingAddCommand(rawText) && (
      /\b(lista|supermercado|mercado|farmacia)\b/.test(norm) ||
      !/\b(tarefa|reuniao|consulta|agenda|compromisso|lembre|lembrete)\b/.test(norm)
    ))
  );
  const additionRequested = shoppingRequested || taskCommand !== null;

  // Fetch user profile & ensure workspace
  const userRows = await db
    .select()
    .from(users)
    .where(eq(users.id, params.userId))
    .limit(1);
  const user = userRows[0];
  const timeZone = user?.timezone || "America/Sao_Paulo";
  const firstName = user?.name?.split(" ")[0] || "usuário";
  const defaultOffsets = user?.defaultReminderOffsets || [1440, 60, 15];

  const existingLists = await db
    .select()
    .from(shoppingLists)
    .where(eq(shoppingLists.userId, params.userId))
    .orderBy(asc(shoppingLists.id));
  let defaultListId =
    existingLists.find((l) => l.isDefault)?.id ?? existingLists[0]?.id;
  if (!defaultListId) {
    const [newL] = await db
      .insert(shoppingLists)
      .values({
        userId: params.userId,
        name: "Supermercado",
        icon: "shopping-cart",
        isDefault: true,
      })
      .returning();
    existingLists.push(newL);
    defaultListId = newL.id;
  }

  const ctx = await getOrCreateContext(params.userId, defaultListId);

  // Record user conversation turn
  const [userTurn] = await db
    .insert(conversationTurns)
    .values({
      userId: params.userId,
      role: "user",
      inputMode: params.inputMode,
      content: rawText,
    })
    .returning();

  let reply = "";
  let intent = "fallback";
  let actionSummary: AssistantActionSummary = { type: "fallback" };

  // Helper to finish and persist assistant turn
  const finalize = async (
    factualReply: string,
    resolvedIntent: string,
    summary: AssistantActionSummary,
    skipPolish = false
  ): Promise<AssistantTurnResponse> => {
    const finalReply = skipPolish
      ? factualReply
      : await maybePolishReplyWithOpenAI({
          userName: firstName,
          userMessage: rawText,
          factualReply,
        });

    const [assistantTurn] = await db
      .insert(conversationTurns)
      .values({
        userId: params.userId,
        role: "assistant",
        inputMode: "text",
        content: finalReply,
        intent: resolvedIntent,
        actionSummary: summary as unknown as Record<string, unknown>,
      })
      .returning();

    await db
      .update(conversationTurns)
      .set({ intent: resolvedIntent })
      .where(eq(conversationTurns.id, userTurn.id));

    return {
      reply: finalReply,
      intent: resolvedIntent,
      actionSummary: summary,
      userTurnId: userTurn.id,
      assistantTurnId: assistantTurn.id,
    };
  };

  async function scheduleAppointment(
    draft: PendingSlotState["draft"],
    dateYmd: ParsedDateTimePt["dateYmd"],
    timeHm: ParsedDateTimePt["timeHm"]
  ): Promise<AssistantTurnResponse> {
    if (!dateYmd || !timeHm) {
      await updateContext(params.userId, {
        pendingSlot: {
          type: "create_appointment",
          missingField: timeHm ? "date" : "time",
          draft: {
            ...draft,
            dateIso: dateYmd
              ? [dateYmd.year, dateYmd.month, dateYmd.day].map((n) => String(n).padStart(2, "0")).join("-")
              : undefined,
            timeStr: timeHm
              ? [timeHm.hour, timeHm.minute].map((n) => String(n).padStart(2, "0")).join(":")
              : undefined,
          },
          createdAt: new Date().toISOString(),
        },
      });

      const question = dateYmd
        ? "Qual horário você deseja? Por exemplo, às 15 horas."
        : timeHm
        ? "Para qual dia? Por exemplo, amanhã."
        : "Claro! Para qual dia e horário? Por exemplo, amanhã às 15 horas.";
      const resolvedIntent = dateYmd
        ? "appointment_ask_time"
        : timeHm
        ? "appointment_ask_date"
        : "appointment_ask_date_time";

      return finalize(question, resolvedIntent, { type: "slot_requested", navigateTab: "agenda" }, true);
    }

    const startAt = zonedPartsToUtcDate({ ...dateYmd, ...timeHm }, timeZone);
    const { offsetsMinutes, fallbackAtStart } = planAssistantAppointmentOffsets(startAt, defaultOffsets, new Date());
    const durationMinutes = draft.durationMinutes || 60;
    const [created] = await db
      .insert(appointments)
      .values({
        userId: params.userId,
        title: draft.title || "Compromisso",
        description: draft.description || null,
        startAt,
        endAt: new Date(startAt.getTime() + durationMinutes * 60_000),
        durationMinutes,
        location: draft.location || null,
        participants: draft.participants || [],
        category: draft.category || "geral",
        reminderOffsets: offsetsMinutes,
        status: "scheduled",
        source: params.inputMode,
      })
      .returning();

    const scheduledReminders = await scheduleAppointmentNotifications({
      userId: params.userId,
      appointmentId: created.id,
      title: created.title,
      startAt: created.startAt,
      offsetsMinutes,
    });

    const askTopic = !draft.description && draft.category === "reuniao";
    await updateContext(params.userId, {
      lastAppointmentId: created.id,
      pendingSlot: askTopic
        ? {
            type: "update_appointment_topic",
            missingField: "topic",
            draft: { appointmentId: created.id, title: created.title },
            createdAt: new Date().toISOString(),
          }
        : null,
    });

    const confirmation = `Agendei: ${created.title}, ${formatFriendlyDateTimePt(created.startAt, timeZone)}.`;
    const reminderStatus = scheduledReminders === 0
      ? "Nenhum lembrete foi programado para esse horário."
      : fallbackAtStart
        ? "Os horários de aviso antecipado já passaram. Programei um lembrete na hora do compromisso."
        : scheduledReminders === 1 ? "1 lembrete programado." : `${scheduledReminders} lembretes programados.`;
    return finalize(
      `${confirmation} ${reminderStatus}${askTopic ? " Quer adicionar um assunto?" : ""}`,
      askTopic ? "appointment_created_ask_topic" : "appointment_created",
      { type: "appointment_created", affectedIds: [created.id], navigateTab: "agenda" },
      true
    );
  }

  // =========================================================================
  // 1. CHECK PENDING CONFIRMATION (destructive operations)
  // =========================================================================
  if (ctx.pendingConfirmation) {
    const pending = ctx.pendingConfirmation;
    const isYes = !additionRequested &&
      /^(sim|s|claro|pode|com certeza|confirmo|confirmar|ok|isso|faca|faça|apague|limpe|cancele|exclua)\b/.test(norm);
    const isNo =
      /^(nao|não|n|deixa|cancelar|cancela|manter|mantenha|mudei de ideia|negativo|pare)\b/.test(
        norm
      );

    if (isYes) {
      await updateContext(params.userId, { pendingConfirmation: null });

      if (
        pending.action === "cancel_appointment" ||
        pending.action === "cancel_multiple_appointments"
      ) {
        for (const id of pending.targetIds) {
          await db
            .update(appointments)
            .set({ status: "cancelled", updatedAt: new Date() })
            .where(
              and(
                eq(appointments.id, id),
                eq(appointments.userId, params.userId)
              )
            );
          await cancelEntityNotifications(params.userId, "appointment", id);
        }
        return finalize(
          `Pronto! ${capitalize(pending.description)} foi cancelado e os lembretes foram desativados.`,
          "confirm_cancel_appointment",
          {
            type: "appointment_cancelled",
            affectedIds: pending.targetIds,
            navigateTab: "agenda",
          },
          true
        );
      }

      if (pending.action === "clear_shopping_list" && pending.targetListId) {
        await db
          .delete(shoppingItems)
          .where(
            and(
              eq(shoppingItems.userId, params.userId),
              eq(shoppingItems.listId, pending.targetListId)
            )
          );
        return finalize(
          `Lista "${pending.description}" limpa com sucesso! Todos os itens foram removidos.`,
          "confirm_clear_shopping_list",
          {
            type: "shopping_list_cleared",
            navigateTab: "compras",
          },
          true
        );
      }

      if (pending.action === "delete_shopping_list" && pending.targetListId) {
        await db
          .delete(shoppingLists)
          .where(
            and(
              eq(shoppingLists.id, pending.targetListId),
              eq(shoppingLists.userId, params.userId)
            )
          );
        return finalize(
          `A lista "${pending.description}" foi excluída.`,
          "confirm_delete_shopping_list",
          {
            type: "shopping_list_cleared",
            navigateTab: "compras",
          },
          true
        );
      }
    }

    if (isNo) {
      await updateContext(params.userId, { pendingConfirmation: null });
      return finalize(
        "Tudo bem, não fiz nenhuma alteração. Tudo foi mantido como estava.",
        "abort_confirmation",
        { type: "confirmation_aborted" },
        true
      );
    }

    // If user typed something unrelated, remind or let new explicit command proceed
    if (!additionRequested && !isExplicitNewIntentCommand(norm)) {
      return finalize(
        `Ainda estou aguardando sua confirmação para ${pending.description}. Deseja continuar? Responda "sim" ou "não".`,
        "awaiting_confirmation",
        { type: "confirmation_requested" },
        true
      );
    } else {
      await updateContext(params.userId, { pendingConfirmation: null });
    }
  }

  // =========================================================================
  // 2. CHECK PENDING SLOT-FILLING (multi-turn natural dialogue)
  // =========================================================================
  if (ctx.pendingSlot) {
    const slot = ctx.pendingSlot;

    const awaitingAddition = slot.type === "create_task" || slot.type === "add_shopping_items";
    if (awaitingAddition && /^(?:nao(?: quero(?: adicionar)?| precisa)?|cancelar|cancela|deixa(?: pra la| para la)?)[.!?]*$/.test(norm)) {
      await updateContext(params.userId, { pendingSlot: null });
      return finalize("Tudo bem, não adicionei nada.", "addition_cancelled", { type: "confirmation_aborted" }, true);
    }

    // A new command takes precedence over an answer to the previous question.
    if (additionRequested || isExplicitNewIntentCommand(norm)) {
      await updateContext(params.userId, { pendingSlot: null });
    } else if (slot.type === "create_task") {
      return createTask(rawText, slot.draft.dueAtIso);
    } else if (slot.type === "add_shopping_items") {
      return handleShoppingAddition(rawText, slot.draft.shoppingListId ?? null);
    } else if (slot.type === "update_appointment_topic" && slot.draft.appointmentId) {
      const declinesTopic =
        /^(nao|não|nao precisa|não precisa|so isso|só isso|nada|tudo certo|sem assunto|pode deixar|ok|obrigado|obrigada)\b/.test(
          norm
        );

      if (declinesTopic) {
        await updateContext(params.userId, { pendingSlot: null });
        return finalize(
          "Perfeito! Seu compromisso está confirmado e os lembretes automáticos já foram programados.",
          "appointment_topic_skipped",
          {
            type: "appointment_updated",
            affectedIds: [slot.draft.appointmentId],
            navigateTab: "agenda",
          },
          true
        );
      }

      const topicClean = rawText
        .replace(/^(?:o assunto\s+(?:e|é|sera|será)\s+|sobre\s+|para\s+discutir\s+)/i, "")
        .replace(/\.$/, "")
        .trim();

      if (topicClean.length >= 2) {
        const existingAppt = await db
          .select()
          .from(appointments)
          .where(
            and(
              eq(appointments.id, slot.draft.appointmentId),
              eq(appointments.userId, params.userId)
            )
          )
          .limit(1);

        if (existingAppt[0]) {
          const prev = existingAppt[0];
          const updatedTitle =
            prev.title.toLowerCase().includes("sobre")
              ? prev.title
              : `${prev.title.split(" com ")[0]} sobre ${topicClean.toLowerCase()}`;

          const [updated] = await db
            .update(appointments)
            .set({
              title: updatedTitle,
              description: capitalize(topicClean),
              updatedAt: new Date(),
            })
            .where(eq(appointments.id, prev.id))
            .returning();

          await scheduleAppointmentNotifications({
            userId: params.userId,
            appointmentId: updated.id,
            title: updated.title,
            startAt: updated.startAt,
            offsetsMinutes: updated.reminderOffsets,
          });

          await updateContext(params.userId, {
            pendingSlot: null,
            lastAppointmentId: updated.id,
          });

          const whenStr = formatFriendlyDateTimePt(updated.startAt, timeZone);
          return finalize(
            `${updated.title} agendada para ${whenStr}.`,
            "appointment_topic_updated",
            {
              type: "appointment_updated",
              affectedIds: [updated.id],
              navigateTab: "agenda",
            },
            true
          );
        }
      }
      await updateContext(params.userId, { pendingSlot: null });
    } else if (slot.type === "create_appointment") {
      const dt = parsePortugueseDateTime(rawText, timeZone);
      let dateYmd = getAppointmentDate(dt);
      let timeHm = dt.timeHm;

      if (!dateYmd && slot.draft.dateIso) {
        const [year, month, day] = slot.draft.dateIso.split("-").map(Number);
        dateYmd = { year, month, day };
      }
      if (!timeHm && slot.draft.timeStr) {
        const [hour, minute] = slot.draft.timeStr.split(":").map(Number);
        timeHm = { hour, minute };
      }

      // Speech transcripts may add punctuation to a standalone answer such as "15.".
      if (!timeHm && slot.missingField === "time") {
        const bareHour = norm.match(/^(\d{1,2})[.!?]*$/);
        if (bareHour && Number(bareHour[1]) <= 23) {
          timeHm = { hour: Number(bareHour[1]), minute: 0 };
        }
      }

      const extra = extractParticipantsAndTopic(rawText);
      const participants = extra.participants.length ? extra.participants : slot.draft.participants || [];
      const topic = extra.topic || slot.draft.description || null;
      const title = extra.topic || extra.participants.length
        ? buildAppointmentTitle({
            baseNoun: slot.draft.title?.split(/ com | sobre | — /)[0] || "Compromisso",
            participants,
            topic,
          })
        : slot.draft.title;

      return scheduleAppointment({
        ...slot.draft,
        title,
        description: topic ? capitalize(topic) : null,
        durationMinutes: dt.durationMinutes || slot.draft.durationMinutes,
        location: extra.location || slot.draft.location,
        participants,
      }, dateYmd, timeHm);
    }
  }

  if (taskCommand !== null) return createTask(taskCommand);
  if (shoppingRequested) return handleShoppingAddition(rawText);

  // =========================================================================
  // 3. GREETINGS & COURTESY
  // =========================================================================
  if (
    /^(bom dia|boa tarde|boa noite|ola|olá|oi|e ai|e aí|tudo bem|como vai|obrigado|obrigada|valeu)[!?. ]*$/i.test(
      norm
    )
  ) {
    const nowParts = getLocalParts(new Date(), timeZone);
    const timeGreeting =
      nowParts.hour < 12
        ? "Bom dia"
        : nowParts.hour < 18
        ? "Boa tarde"
        : "Boa noite";

    if (/^(obrigad|valeu)/.test(norm)) {
      return finalize(
        `Por nada, ${firstName}! Estou sempre à disposição para organizar sua rotina.`,
        "courtesy",
        { type: "greeting" },
        true
      );
    }

    if (/^(bom dia|boa tarde|boa noite)/.test(norm)) {
      const greetingWord = norm.startsWith("bom dia")
        ? "Bom dia"
        : norm.startsWith("boa tarde")
        ? "Boa tarde"
        : "Boa noite";
      return finalize(
        `${greetingWord}, ${firstName}! Como posso ajudar você hoje?`,
        "greeting",
        { type: "greeting" },
        true
      );
    }

    return finalize(
      `${timeGreeting}, ${firstName}! Como posso ajudar com sua agenda, tarefas ou lista de compras?`,
      "greeting",
      { type: "greeting" },
      true
    );
  }

  if (/\b(o que voce faz|como funciona|ajuda|comandos)\b/.test(norm)) {
    return finalize(
      `Sou sua secretária virtual pessoal! Você pode falar naturalmente comigo para: agendar ou consultar compromissos ("Agende uma reunião amanhã às 9h"), gerenciar sua lista de compras ("Adicione leite, café e arroz"), ou criar tarefas e lembretes ("Me lembre de pagar a conta de água amanhã").`,
      "help",
      { type: "help" },
      true
    );
  }

  // =========================================================================
  // 4. DESTRUCTIVE ACTIONS (WITH CONFIRMATION)
  // =========================================================================
  if (
    /\b(cancele|cancelar|desmarque|desmarcar|exclua|excluir|apague|apagar|remova|remover)\b/.test(
      norm
    ) &&
    /\b(reuniao|consulta|compromisso|agenda|agendamento|evento)\b/.test(norm)
  ) {
    const dt = parsePortugueseDateTime(rawText, timeZone);
    const now = new Date();
    const upcoming = await db
      .select()
      .from(appointments)
      .where(
        and(
          eq(appointments.userId, params.userId),
          eq(appointments.status, "scheduled"),
          gte(appointments.startAt, new Date(now.getTime() - 2 * 3600_000))
        )
      )
      .orderBy(asc(appointments.startAt));

    let candidates = upcoming;
    if (dt.hasDate && dt.dateYmd) {
      candidates = candidates.filter((a) => {
        const p = getLocalParts(a.startAt, timeZone);
        return (
          p.year === dt.dateYmd!.year &&
          p.month === dt.dateYmd!.month &&
          p.day === dt.dateYmd!.day
        );
      });
    }
    if (dt.hasTime && dt.timeHm) {
      candidates = candidates.filter((a) => {
        const p = getLocalParts(a.startAt, timeZone);
        return p.hour === dt.timeHm!.hour;
      });
    }

    if (candidates.length === 0) {
      return finalize(
        "Não encontrei nenhum compromisso ativo com essas características para cancelar.",
        "cancel_appointment_not_found",
        { type: "appointments_listed", navigateTab: "agenda" },
        true
      );
    }

    const target = candidates[0];
    const whenStr = formatFriendlyDateTimePt(target.startAt, timeZone);
    const desc = `o compromisso "${target.title}" (${whenStr})`;

    await updateContext(params.userId, {
      pendingConfirmation: {
        action: "cancel_appointment",
        description: desc,
        targetIds: [target.id],
        createdAt: new Date().toISOString(),
      },
    });

    return finalize(
      `Você tem certeza que deseja cancelar ${desc}? Responda "sim" para confirmar ou "não" para manter.`,
      "confirm_cancel_appointment_request",
      { type: "confirmation_requested", navigateTab: "agenda" },
      true
    );
  }

  if (
    /\b(limpe|limpar|zere|zerar|apague tudo|apagar tudo|esvazie|esvaziar)\b/.test(
      norm
    ) &&
    /\b(lista|supermercado|compras|itens)\b/.test(norm)
  ) {
    const list = resolveShoppingList(existingLists, rawText, ctx.lastShoppingListId);
    if (!list) return shoppingListNotFound();
    await updateContext(params.userId, {
      pendingConfirmation: {
        action: "clear_shopping_list",
        description: list.name,
        targetIds: [],
        targetListId: list.id,
        createdAt: new Date().toISOString(),
      },
    });

    return finalize(
      `Tem certeza que deseja limpar todos os itens da lista "${list.name}"? Responda "sim" para confirmar ou "não" para cancelar.`,
      "confirm_clear_list_request",
      { type: "confirmation_requested", navigateTab: "compras" },
      true
    );
  }

  // =========================================================================
  // 5. MARK SHOPPING ITEMS AS PURCHASED ("Já comprei o leite e o café")
  // =========================================================================
  if (
    /\b(ja comprei|já comprei|comprei|peguei|marque como comprad|riscar|risque)\b/.test(
      norm
    )
  ) {
    const list = resolveShoppingList(existingLists, rawText, ctx.lastShoppingListId);
    if (!list) return shoppingListNotFound();
    const pendingItems = await db
      .select()
      .from(shoppingItems)
      .where(
        and(
          eq(shoppingItems.userId, params.userId),
          eq(shoppingItems.listId, list.id),
          eq(shoppingItems.isPurchased, false)
        )
      );

    const cleanedPhrase = rawText
      .replace(
        /^(?:eu\s+)?(?:ja\s+|já\s+)?(?:comprei|peguei|marque\s+como\s+comprado[s]?|marque\s+como\s+comprada[s]?|risque)\s+/i,
        ""
      )
      .replace(/\s+(?:na|da)\s+lista.*$/i, "")
      .trim();

    const parsedTargets = extractShoppingItemsFromSentence(cleanedPhrase);
    const matchedIds: number[] = [];
    const matchedNames: string[] = [];

    for (const target of parsedTargets) {
      const match = pendingItems.find(
        (item) =>
          item.normalizedName.includes(target.normalizedName) ||
          target.normalizedName.includes(item.normalizedName)
      );
      if (match && !matchedIds.includes(match.id)) {
        matchedIds.push(match.id);
        matchedNames.push(match.name);
      }
    }

    if (matchedIds.length === 0) {
      // Fallback: check if any pending item name appears directly inside raw norm
      for (const item of pendingItems) {
        if (norm.includes(item.normalizedName)) {
          matchedIds.push(item.id);
          matchedNames.push(item.name);
        }
      }
    }

    if (matchedIds.length === 0) {
      return finalize(
        `Não encontrei esses itens pendentes na sua lista "${list.name}". Quer verificar o que ainda falta comprar?`,
        "shopping_mark_not_found",
        { type: "shopping_list_shown", navigateTab: "compras" },
        true
      );
    }

    const now = new Date();
    for (const id of matchedIds) {
      await db
        .update(shoppingItems)
        .set({ isPurchased: true, purchasedAt: now, updatedAt: now })
        .where(eq(shoppingItems.id, id));
    }

    await updateContext(params.userId, { lastShoppingListId: list.id });

    const remaining = await db
      .select()
      .from(shoppingItems)
      .where(
        and(
          eq(shoppingItems.userId, params.userId),
          eq(shoppingItems.listId, list.id),
          eq(shoppingItems.isPurchased, false)
        )
      );

    const itemListStr = matchedNames.join(", ");
    const remainingNote =
      remaining.length === 0
        ? ` Sua lista "${list.name}" foi toda concluída!`
        : ` Ainda faltam ${remaining.length} ${
            remaining.length === 1 ? "item" : "itens"
          } na lista.`;

    return finalize(
      `Perfeito! Marquei como comprado: ${itemListStr}.${remainingNote}`,
      "shopping_items_purchased",
      {
        type: "shopping_items_purchased",
        affectedIds: matchedIds,
        navigateTab: "compras",
      },
      true
    );
  }

  // =========================================================================
  // 6. QUERY SHOPPING LIST ("Mostre tudo que preciso comprar", "O que falta comprar?")
  // =========================================================================
  if (
    (/\b(mostre|mostrar|ver|veja|quais|qual|o que|tem|falta)\b/.test(norm) &&
      /\b(comprar|supermercado|mercado|lista de compras|minha lista)\b/.test(
        norm
      )) ||
    /\b(o que preciso comprar|o que falta comprar)\b/.test(norm)
  ) {
    const list = resolveShoppingList(existingLists, rawText, ctx.lastShoppingListId);
    if (!list) return shoppingListNotFound();
    const items = await db
      .select()
      .from(shoppingItems)
      .where(
        and(
          eq(shoppingItems.userId, params.userId),
          eq(shoppingItems.listId, list.id),
          eq(shoppingItems.isPurchased, false)
        )
      )
      .orderBy(asc(shoppingItems.category), asc(shoppingItems.id));

    await updateContext(params.userId, { lastShoppingListId: list.id });

    if (items.length === 0) {
      return finalize(
        `Sua lista "${list.name}" está vazia no momento. Se quiser, basta me dizer o que deseja adicionar!`,
        "shopping_list_empty",
        { type: "shopping_list_shown", navigateTab: "compras" },
        true
      );
    }

    const grouped = new Map<string, string[]>();
    for (const item of items) {
      const cat = item.category || "Outros";
      const arr = grouped.get(cat) || [];
      arr.push(formatShoppingItemLine(item));
      grouped.set(cat, arr);
    }

    const lines: string[] = [`Lista de ${list.name} (${items.length} pendentes):`];
    for (const [cat, catItems] of grouped.entries()) {
      lines.push(`• ${cat}: ${catItems.join(", ")}`);
    }

    return finalize(
      lines.join("\n"),
      "shopping_list_shown",
      {
        type: "shopping_list_shown",
        navigateTab: "compras",
        details: { listId: list.id, count: items.length },
      },
      true
    );
  }

  // =========================================================================
  // 7. COMPLETE TASK ("Marque como concluída a tarefa de enviar o relatório")
  // =========================================================================
  if (
    /\b(marque como concluida|marcar como concluida|conclui|concluir|terminei|finalizei|ja fiz|já fiz|completei)\b/.test(
      norm
    ) ||
    (/\b(ja paguei|já paguei)\b/.test(norm) && /\b(conta|tarefa)\b/.test(norm))
  ) {
    const pendingTasks = await db
      .select()
      .from(tasks)
      .where(
        and(
          eq(tasks.userId, params.userId),
          eq(tasks.status, "pendente")
        )
      );

    const cleanSearch = normalizeText(
      rawText
        .replace(
          /^(?:marque\s+como\s+conclu[íi]da|conclua|conclui|terminei|finalizei|completei|j[áa]\s+fiz|j[áa]\s+paguei)\s+(?:a\s+tarefa\s+(?:de\s+)?)?/i,
          ""
        )
        .trim()
    );

    const searchWords = cleanSearch
      .split(/\s+/)
      .filter((w) => w.length >= 3 && !["para", "com", "sobre", "tarefa"].includes(w));

    let bestTask = pendingTasks.find((t) =>
      normalizeText(t.title).includes(cleanSearch)
    );
    if (!bestTask && searchWords.length > 0) {
      let bestScore = 0;
      for (const t of pendingTasks) {
        const tNorm = normalizeText(t.title);
        const score = searchWords.filter((w) => tNorm.includes(w)).length;
        if (score > bestScore) {
          bestScore = score;
          bestTask = t;
        }
      }
    }

    if (!bestTask) {
      return finalize(
        "Não encontrei nenhuma tarefa pendente correspondente para marcar como concluída.",
        "task_complete_not_found",
        { type: "tasks_listed", navigateTab: "tarefas" },
        true
      );
    }

    const now = new Date();
    await db
      .update(tasks)
      .set({
        status: "concluida",
        completedAt: now,
        updatedAt: now,
      })
      .where(eq(tasks.id, bestTask.id));

    await cancelEntityNotifications(params.userId, "task", bestTask.id);

    return finalize(
      `Excelente! Marquei a tarefa "${bestTask.title}" como concluída.`,
      "task_completed",
      {
        type: "task_completed",
        affectedIds: [bestTask.id],
        navigateTab: "tarefas",
      },
      true
    );
  }

  // =========================================================================
  // 8. QUERY APPOINTMENTS ("O que tenho agendado para amanhã?", "Quais são meus compromissos desta semana?")
  // =========================================================================
  if (
    /\b(o que tenho|quais sao|quais são|meus compromissos|minha agenda|me mostre|mostrar|tenho algum compromisso|tenho alguma reuniao|o que esta agendado|o que está agendado)\b/.test(
      norm
    ) &&
    !/\b(comprar|supermercado|lista|tarefa|tarefas)\b/.test(norm)
  ) {
    const dt = parsePortugueseDateTime(rawText, timeZone);
    const now = new Date();
    const nowParts = getLocalParts(now, timeZone);

    let rangeStart: Date;
    let rangeEnd: Date;
    let periodLabel = "hoje";

    if (dt.rangeType === "week") {
      const startYmd = addDaysToYmd(nowParts, -nowParts.weekday);
      const endYmd = addDaysToYmd(
        nowParts,
        Math.max(7 - nowParts.weekday, 7)
      );
      rangeStart = zonedPartsToUtcDate({ ...startYmd, hour: 0, minute: 0 }, timeZone);
      rangeEnd = zonedPartsToUtcDate({ ...endYmd, hour: 0, minute: 0 }, timeZone);
      periodLabel = "esta semana";
    } else if (dt.rangeType === "next_week") {
      const startYmd = addDaysToYmd(nowParts, 7 - nowParts.weekday);
      const endYmd = addDaysToYmd(startYmd, 7);
      rangeStart = zonedPartsToUtcDate({ ...startYmd, hour: 0, minute: 0 }, timeZone);
      rangeEnd = zonedPartsToUtcDate({ ...endYmd, hour: 0, minute: 0 }, timeZone);
      periodLabel = "a próxima semana";
    } else if (dt.rangeType === "month") {
      const startYmd = { year: nowParts.year, month: nowParts.month, day: 1 };
      const nextMonth =
        nowParts.month === 12
          ? { year: nowParts.year + 1, month: 1, day: 1 }
          : { year: nowParts.year, month: nowParts.month + 1, day: 1 };
      rangeStart = zonedPartsToUtcDate({ ...startYmd, hour: 0, minute: 0 }, timeZone);
      rangeEnd = zonedPartsToUtcDate({ ...nextMonth, hour: 0, minute: 0 }, timeZone);
      periodLabel = "este mês";
    } else if (dt.hasDate && dt.dateYmd) {
      rangeStart = zonedPartsToUtcDate(
        { ...dt.dateYmd, hour: 0, minute: 0 },
        timeZone
      );
      const nextDay = addDaysToYmd(dt.dateYmd, 1);
      rangeEnd = zonedPartsToUtcDate({ ...nextDay, hour: 0, minute: 0 }, timeZone);
      periodLabel = formatFriendlyDatePt(rangeStart, timeZone);
    } else {
      const todayYmd = { year: nowParts.year, month: nowParts.month, day: nowParts.day };
      const tomorrowYmd = addDaysToYmd(todayYmd, 1);
      rangeStart = zonedPartsToUtcDate({ ...todayYmd, hour: 0, minute: 0 }, timeZone);
      rangeEnd = zonedPartsToUtcDate({ ...tomorrowYmd, hour: 0, minute: 0 }, timeZone);
      periodLabel = "hoje";
    }

    const found = await db
      .select()
      .from(appointments)
      .where(
        and(
          eq(appointments.userId, params.userId),
          eq(appointments.status, "scheduled"),
          gte(appointments.startAt, rangeStart),
          lte(appointments.startAt, rangeEnd)
        )
      )
      .orderBy(asc(appointments.startAt));

    if (found.length === 0) {
      return finalize(
        `Você não tem nenhum compromisso agendado para ${periodLabel}.`,
        "appointments_listed_empty",
        { type: "appointments_listed", navigateTab: "agenda" },
        true
      );
    }

    const countWord =
      found.length === 1
        ? "1 compromisso"
        : `${found.length} compromissos`;
    const itemsText = found
      .map((a) => {
        const timeStr = formatTimePt(a.startAt, timeZone);
        const dayStr =
          dt.rangeType === "week" ||
          dt.rangeType === "next_week" ||
          dt.rangeType === "month"
            ? `${formatFriendlyDatePt(a.startAt, timeZone)} às ${timeStr}`
            : `às ${timeStr}`;
        return `${a.title} (${dayStr})`;
      })
      .join("; ");

    return finalize(
      `Para ${periodLabel}, você tem ${countWord}: ${itemsText}.`,
      "appointments_listed",
      {
        type: "appointments_listed",
        affectedIds: found.map((a) => a.id),
        navigateTab: "agenda",
      },
      true
    );
  }

  // =========================================================================
  // 9. QUERY TASKS ("Quais são minhas tarefas?", "O que falta fazer?")
  // =========================================================================
  if (
    /\b(quais|mostre|minhas|o que tenho)\b/.test(norm) &&
    /\b(tarefas?|lembretes?|afazeres|pendentes)\b/.test(norm)
  ) {
    const pending = await db
      .select()
      .from(tasks)
      .where(
        and(eq(tasks.userId, params.userId), eq(tasks.status, "pendente"))
      )
      .orderBy(asc(tasks.dueAt), desc(tasks.id));

    if (pending.length === 0) {
      return finalize(
        "Você não tem nenhuma tarefa pendente no momento. Parabéns pela organização!",
        "tasks_listed_empty",
        { type: "tasks_listed", navigateTab: "tarefas" },
        true
      );
    }

    const listStr = pending
      .slice(0, 8)
      .map((t) =>
        t.dueAt
          ? `${t.title} (${formatFriendlyDateTimePt(t.dueAt, timeZone)})`
          : t.title
      )
      .join("; ");

    return finalize(
      `Você tem ${pending.length} ${
        pending.length === 1 ? "tarefa pendente" : "tarefas pendentes"
      }: ${listStr}.`,
      "tasks_listed",
      {
        type: "tasks_listed",
        affectedIds: pending.map((t) => t.id),
        navigateTab: "tarefas",
      },
      true
    );
  }

  function shoppingListNotFound() {
    return finalize(
      "Não encontrei uma lista com esse nome. Diga o nome de uma lista existente ou use Nova Lista na aba Supermercado.",
      "shopping_list_not_found",
      { type: "fallback", navigateTab: "compras" },
      true
    );
  }

  async function handleShoppingAddition(message: string, pendingListId?: number | null) {
    const parsed = parseShoppingAddition(message, existingLists);
    const list = parsed.hasNamedList
      ? parsed.list
      : pendingListId !== undefined
        ? existingLists.find((entry) => entry.id === pendingListId)
        : contextualShoppingList(existingLists, ctx.lastShoppingListId);
    if (!list) {
      if (ctx.pendingSlot?.type === "add_shopping_items") {
        await updateContext(params.userId, { pendingSlot: null });
      }
      return shoppingListNotFound();
    }
    return addShoppingItems(list, parsed.items);
  }

  async function addShoppingItems(list: ShoppingListRow, parsedItems: ParsedShoppingItem[]) {
    if (parsedItems.length === 0) {
      await updateContext(params.userId, {
        lastShoppingListId: list.id,
        pendingSlot: {
          type: "add_shopping_items",
          missingField: "items",
          draft: { shoppingListId: list.id },
          createdAt: new Date().toISOString(),
        },
      });
      return finalize(
        `O que você quer adicionar à lista "${list.name}"? Por exemplo: dois litros de leite e pão.`,
        "shopping_item_missing",
        { type: "slot_requested", navigateTab: "compras", details: { listId: list.id } },
        true
      );
    }

    const existingPending = await db
      .select()
      .from(shoppingItems)
      .where(
        and(
          eq(shoppingItems.userId, params.userId),
          eq(shoppingItems.listId, list.id),
          eq(shoppingItems.isPurchased, false)
        )
      );

    const addedItems = new Map<number, string>();

    for (const parsed of parsedItems) {
      const duplicate = existingPending.find(
        (ex) => ex.normalizedName === parsed.normalizedName
      );

      if (duplicate) {
        const [updated] = await db
          .update(shoppingItems)
          .set({
            quantity: duplicate.quantity + parsed.quantity,
            unit: parsed.unit !== "un" ? parsed.unit : duplicate.unit,
            updatedAt: new Date(),
          })
          .where(eq(shoppingItems.id, duplicate.id))
          .returning();
        Object.assign(duplicate, updated);
        addedItems.set(updated.id, formatShoppingItemLine(updated));
      } else {
        const [created] = await db
          .insert(shoppingItems)
          .values({
            userId: params.userId,
            listId: list.id,
            name: parsed.name,
            normalizedName: parsed.normalizedName,
            quantity: parsed.quantity,
            unit: parsed.unit,
            category: parsed.category,
            isPurchased: false,
          })
          .returning();
        existingPending.push(created);
        addedItems.set(created.id, formatShoppingItemLine(created));
      }
    }

    await updateContext(params.userId, { lastShoppingListId: list.id, pendingSlot: null });

    const addedLabels = [...addedItems.values()];
    const replyText = `Adicionei à lista "${list.name}": ${addedLabels.join(", ")}.`;

    return finalize(
      replyText,
      "shopping_items_added",
      {
        type: "shopping_items_added",
        affectedIds: [...addedItems.keys()],
        navigateTab: "compras",
        details: { listId: list.id, items: addedLabels },
      },
      true
    );
  }

  async function createTask(body: string, draftDueAtIso?: string) {
    const dt = parsePortugueseDateTime(body, timeZone);
    let dueAt = draftDueAtIso ? new Date(draftDueAtIso) : null;
    if (dt.dateYmd || dt.timeHm) {
      const base = getLocalParts(dueAt || new Date(), timeZone);
      const ymd = dt.dateYmd || { year: base.year, month: base.month, day: base.day };
      const hm = dt.timeHm || (dueAt ? { hour: base.hour, minute: base.minute } : { hour: 9, minute: 0 });
      dueAt = zonedPartsToUtcDate({ ...ymd, ...hm }, timeZone);
    }

    // Parsed date/time expressions are accentless; remove them without changing
    // the original spelling of the task (e.g. "Relatório" and "às quinze horas").
    let title = body.normalize("NFD");
    for (const expr of dt.matchedExpressions) {
      const escaped = expr.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const withAccents = escaped.replace(/[a-z]/g, "$&\\p{M}*");
      title = title.replace(new RegExp(`(?:^|\\s+)(?:(?:para|na|no|em)\\s+)?${withAccents}(?=\\s|[.,;!?]|$)`, "giu"), "");
    }
    title = title.normalize("NFC")
      .replace(/(?:^|\s)(?:de|da|pela|à|a)\s+(?:manh[ãa]|tarde|noite)(?=\s|$|[.,;!?])/gi, "")
      .replace(/^[\s,:;.!?-]+|[\s,:;.!?-]+$/g, "")
      .replace(/\s+(?:na|no|em|para|às|as)\s*$/i, "")
      .trim();

    if (title.length < 2 || /^(?:(?:a|uma|nova)\s+)?tarefa$|^(?:adicionar|sim|ok|isso|claro|pode ser)$/.test(normalizeText(title))) {
      await updateContext(params.userId, {
        pendingSlot: {
          type: "create_task",
          missingField: "title",
          draft: { dueAtIso: dueAt?.toISOString() },
          createdAt: new Date().toISOString(),
        },
      });
      return finalize(
        "Qual tarefa você quer adicionar? Por exemplo: enviar o relatório amanhã.",
        "task_title_missing",
        { type: "slot_requested", navigateTab: "tarefas" },
        true
      );
    }
    title = capitalize(title);

    const taskCategory: "pessoal" | "profissional" =
      /\b(relatorio|relatório|trabalho|empresa|projeto|cliente|email|e-mail|reuniao|sistema|chefe|escritorio)\b/.test(
        norm
      )
        ? "profissional"
        : "pessoal";

    const priority: "alta" | "media" | "baixa" =
      /\b(urgente|importante|pagar|conta|boleto|prazo|hoje)\b/.test(norm)
        ? "alta"
        : "media";

    const [createdTask] = await db
      .insert(tasks)
      .values({
        userId: params.userId,
        title,
        category: taskCategory,
        priority,
        dueAt,
        reminderEnabled: Boolean(dueAt),
        reminderOffsets: [60, 15],
        status: "pendente",
        source: params.inputMode,
      })
      .returning();

    if (dueAt) {
      await scheduleTaskNotifications({
        userId: params.userId,
        taskId: createdTask.id,
        title: createdTask.title,
        dueAt,
        reminderEnabled: true,
        offsetsMinutes: [60, 15],
      });
    }

    await updateContext(params.userId, { lastTaskId: createdTask.id, pendingSlot: null });

    const whenLabel = dueAt
      ? ` para ${formatFriendlyDateTimePt(dueAt, timeZone)}`
      : "";
    return finalize(
      `Anotado! Criei a tarefa "${createdTask.title}"${whenLabel} na categoria ${taskCategory}.`,
      "task_created",
      {
        type: "task_created",
        affectedIds: [createdTask.id],
        navigateTab: "tarefas",
      },
      true
    );
  }

  // =========================================================================
  // 12. CREATE APPOINTMENT / MEETING / CONSULTATION
  // =========================================================================
  const isAppointmentRequest =
    /\b(agende|agendar|marque|marcar|tenho uma|tenho um|coloque na minha agenda|colocar na agenda|registre na agenda|nova reuniao|novo compromisso)\b/.test(
      norm
    );

  if (isAppointmentRequest || /\b(reuniao|consulta|exame|entrevista|compromisso)\b/.test(norm)) {
    const dt = parsePortugueseDateTime(rawText, timeZone);
    if (isAppointmentRequest || dt.hasDate || dt.hasTime) {
      const info = extractParticipantsAndTopic(rawText);
      return scheduleAppointment({
        title: buildAppointmentTitle(info),
        description: info.topic ? capitalize(info.topic) : null,
        durationMinutes: dt.durationMinutes || 60,
        location: info.location,
        participants: info.participants,
        category: info.category,
      }, getAppointmentDate(dt), dt.timeHm);
    }
  }

  // =========================================================================
  // 13. CONTEXTUAL FOLLOW-UP OR HELPFUL FALLBACK
  // =========================================================================
  reply =
    "Entendi sua mensagem, mas não tenho certeza se você quer agendar um compromisso, criar uma tarefa ou adicionar itens à sua lista de compras. Pode me dizer de outra forma? Por exemplo: \"Agende uma reunião amanhã às 10h\" ou \"Adicione café na lista do supermercado\".";
  intent = "fallback";
  actionSummary = { type: "fallback" };

  return finalize(reply, intent, actionSummary, true);
}
