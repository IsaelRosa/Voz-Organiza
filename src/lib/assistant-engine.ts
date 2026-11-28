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
} from "@/lib/datetime-pt";
import {
  cancelEntityNotifications,
  scheduleAppointmentNotifications,
  scheduleTaskNotifications,
} from "@/lib/notifications";
import {
  extractShoppingItemsFromSentence,
  extractTargetListName,
  formatShoppingItemLine,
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
    /(?:para\s+(?:discutir|tratar|falar\s+sobre|alinhar|apresentar|definir)|sobre\s+o\s+assunto|sobre|com\s+o\s+tema|assunto\s*:?)\s+([^.,;!?]+?)(?=\s+(?:na|no|em|às|as|amanhã|amanha|hoje|com\s+a|com\s+o|pelo|via)\b|[.,;!?]|$)/i,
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
    /\bcom\s+((?:a|o|os|as)?\s*(?:equipe|pessoal|time|grupo|dr\.?|dra\.?)?\s*[\p{L}0-9\s.'-]+?)(?=\s+(?:na|no|em|para|sobre|às|as|amanhã|amanha|hoje|coloque|marque|agende)\b|[.,;!?]|$)/iu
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

function isExplicitNewIntentCommand(norm: string): boolean {
  return (
    /\b(agende|agendar|marque|marcar|tenho uma|tenho um|adicione|coloque|inclua|bote|ponha|mostre|quais|o que tenho|o que falta|o que preciso|ja comprei|já comprei|me lembre|lembre-me|lembre me|adicione como tarefa|marque como concluida|cancele|desmarque|exclua|limpe|bom dia|boa tarde|boa noite|ola|olá|oi|ajuda|obrigado|obrigada)\b/.test(
      norm
    ) ||
    /\blista\b/.test(norm) ||
    /\bsupermercado\b/.test(norm)
  );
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

async function resolveShoppingList(userId: number, rawText: string, ctxLastListId: number | null) {
  const allLists = await db
    .select()
    .from(shoppingLists)
    .where(eq(shoppingLists.userId, userId))
    .orderBy(asc(shoppingLists.id));

  const targetName = extractTargetListName(rawText);
  if (targetName) {
    const normTarget = normalizeText(targetName);
    const existing = allLists.find((l) => normalizeText(l.name) === normTarget);
    if (existing) return existing;

    // Create new named list automatically if user specifically named one (e.g. "lista da farmácia")
    const [created] = await db
      .insert(shoppingLists)
      .values({
        userId,
        name: targetName,
        icon: normTarget.includes("farmacia") ? "pill" : "shopping-cart",
        isDefault: false,
      })
      .returning();
    return created;
  }

  if (ctxLastListId) {
    const last = allLists.find((l) => l.id === ctxLastListId);
    if (last) return last;
  }

  const def = allLists.find((l) => l.isDefault) || allLists[0];
  if (def) return def;

  const [created] = await db
    .insert(shoppingLists)
    .values({
      userId,
      name: "Supermercado",
      icon: "shopping-cart",
      isDefault: true,
    })
    .returning();
  return created;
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
    .where(eq(shoppingLists.userId, params.userId));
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

  // =========================================================================
  // 1. CHECK PENDING CONFIRMATION (destructive operations)
  // =========================================================================
  if (ctx.pendingConfirmation) {
    const pending = ctx.pendingConfirmation;
    const isYes =
      /^(sim|s|claro|pode|com certeza|confirmo|confirmar|ok|isso|faca|faça|apague|limpe|cancele|exclua)\b/.test(
        norm
      );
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
    if (!isExplicitNewIntentCommand(norm)) {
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

    // If user explicitly switched to a different command, clear slot and continue normally
    if (isExplicitNewIntentCommand(norm)) {
      await updateContext(params.userId, { pendingSlot: null });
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
      const nowParts = getLocalParts(new Date(), timeZone);
      const extraInfo = extractParticipantsAndTopic(rawText);

      let dateYmd = slot.draft.dateIso
        ? (() => {
            const [y, m, d] = slot.draft.dateIso!.split("-").map(Number);
            return { year: y, month: m, day: d };
          })()
        : dt.dateYmd;

      let timeHm = slot.draft.timeStr
        ? (() => {
            const [h, m] = slot.draft.timeStr!.split(":").map(Number);
            return { hour: h, minute: m };
          })()
        : dt.timeHm;

      if (dt.hasDate && dt.dateYmd) dateYmd = dt.dateYmd;
      if (dt.hasTime && dt.timeHm) timeHm = dt.timeHm;

      // Support bare number answer like "15" or "15 horas" when missing time
      if (!timeHm && slot.missingField === "time") {
        const bareNum = norm.match(/^(\d{1,2})(?::(\d{2}))?$/);
        if (bareNum) {
          const h = Number(bareNum[1]);
          const m = Number(bareNum[2] || 0);
          if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
            timeHm = { hour: h, minute: m };
          }
        }
      }

      if (!dateYmd) {
        dateYmd = { year: nowParts.year, month: nowParts.month, day: nowParts.day };
      }

      if (!timeHm) {
        return finalize(
          "Desculpe, não consegui identificar o horário. Pode me informar em qual horário deseja agendar? Por exemplo: às 15 horas.",
          "slot_retry_time",
          { type: "slot_requested" },
          true
        );
      }

      const startAt = zonedPartsToUtcDate(
        { ...dateYmd, ...timeHm },
        timeZone
      );
      const durationMinutes = dt.durationMinutes || slot.draft.durationMinutes || 60;
      const endAt = new Date(startAt.getTime() + durationMinutes * 60_000);
      const participants =
        extraInfo.participants.length > 0
          ? extraInfo.participants
          : slot.draft.participants || [];
      const topic = extraInfo.topic || slot.draft.description || null;
      const title =
        slot.draft.title && topic
          ? `${slot.draft.title} sobre ${topic}`
          : slot.draft.title || "Reunião";

      const [created] = await db
        .insert(appointments)
        .values({
          userId: params.userId,
          title,
          description: topic ? capitalize(topic) : null,
          startAt,
          endAt,
          durationMinutes,
          location: extraInfo.location || slot.draft.location || null,
          participants,
          category: slot.draft.category || "reuniao",
          reminderOffsets: defaultOffsets,
          status: "scheduled",
          source: params.inputMode,
        })
        .returning();

      await scheduleAppointmentNotifications({
        userId: params.userId,
        appointmentId: created.id,
        title: created.title,
        startAt: created.startAt,
        offsetsMinutes: defaultOffsets,
      });

      const whenStr = formatFriendlyDateTimePt(created.startAt, timeZone);

      if (!topic) {
        await updateContext(params.userId, {
          lastAppointmentId: created.id,
          pendingSlot: {
            type: "update_appointment_topic",
            missingField: "topic",
            draft: {
              appointmentId: created.id,
              title: created.title,
            },
            createdAt: new Date().toISOString(),
          },
        });
        return finalize(
          `${created.title} agendada para ${whenStr}. Deseja adicionar algum assunto?`,
          "appointment_created_ask_topic",
          {
            type: "appointment_created",
            affectedIds: [created.id],
            navigateTab: "agenda",
          },
          true
        );
      }

      await updateContext(params.userId, {
        lastAppointmentId: created.id,
        pendingSlot: null,
      });

      return finalize(
        `${created.title} agendada para ${whenStr}. Lembretes configurados automaticamente!`,
        "appointment_created",
        {
          type: "appointment_created",
          affectedIds: [created.id],
          navigateTab: "agenda",
        },
        true
      );
    }
  }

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
    const list = await resolveShoppingList(
      params.userId,
      rawText,
      ctx.lastShoppingListId
    );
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
    const list = await resolveShoppingList(
      params.userId,
      rawText,
      ctx.lastShoppingListId
    );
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
    const list = await resolveShoppingList(
      params.userId,
      rawText,
      ctx.lastShoppingListId
    );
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

  // =========================================================================
  // 10. ADD SHOPPING ITEMS (Explicit or Context-based like "Coloque também...")
  // =========================================================================
  const hasShoppingVerb =
    /\b(adicione|adiciona|coloque|coloca|inclua|inclui|bote|bota|ponha|poe|põe|acrescente|acrescenta|anote|preciso comprar)\b/.test(
      norm
    );
  const mentionsNonShoppingDomain =
    /\b(tarefa|reuniao|consulta|agenda|compromisso|lembre|lembrete)\b/.test(norm);
  const mentionsShoppingNoun =
    /\b(supermercado|mercado|lista de compras|na lista|a lista|à lista|farmacia)\b/.test(
      norm
    );
  const isImplicitShoppingAdd =
    hasShoppingVerb && !mentionsNonShoppingDomain;

  if ((hasShoppingVerb && mentionsShoppingNoun) || isImplicitShoppingAdd) {
    const list = await resolveShoppingList(
      params.userId,
      rawText,
      ctx.lastShoppingListId
    );
    const parsedItems = extractShoppingItemsFromSentence(rawText);

    if (parsedItems.length === 0) {
      return finalize(
        `Qual produto você gostaria de adicionar à lista "${list.name}"?`,
        "shopping_item_missing",
        { type: "slot_requested", navigateTab: "compras" },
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

    const addedIds: number[] = [];
    const addedLabels: string[] = [];

    for (const parsed of parsedItems) {
      const duplicate = existingPending.find(
        (ex) => ex.normalizedName === parsed.normalizedName
      );

      if (duplicate) {
        const nextQty =
          duplicate.unit === parsed.unit
            ? duplicate.quantity + parsed.quantity
            : duplicate.quantity + parsed.quantity;
        const [updated] = await db
          .update(shoppingItems)
          .set({
            quantity: nextQty,
            unit: parsed.unit !== "un" ? parsed.unit : duplicate.unit,
            updatedAt: new Date(),
          })
          .where(eq(shoppingItems.id, duplicate.id))
          .returning();
        addedIds.push(updated.id);
        addedLabels.push(formatShoppingItemLine(updated));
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
        addedIds.push(created.id);
        addedLabels.push(formatShoppingItemLine(created));
      }
    }

    await updateContext(params.userId, { lastShoppingListId: list.id });

    const replyText =
      addedLabels.length === 1
        ? `${capitalize(addedLabels[0])} adicionado à sua lista "${list.name}".`
        : `Pronto! Os ${addedLabels.length} itens foram adicionados à sua lista "${list.name}": ${addedLabels.join(", ")}.`;

    return finalize(
      replyText,
      "shopping_items_added",
      {
        type: "shopping_items_added",
        affectedIds: addedIds,
        navigateTab: "compras",
        details: { listId: list.id, items: addedLabels },
      },
      true
    );
  }

  // =========================================================================
  // 11. CREATE TASK / REMINDER
  // =========================================================================
  const isTaskIntent =
    /\b(me lembre|lembre-me|lembre me|lembrar de|adicione como tarefa|adicionar tarefa|nova tarefa|criar tarefa|coloque como tarefa|tarefa)\b/.test(
      norm
    );

  if (isTaskIntent) {
    const dt = parsePortugueseDateTime(rawText, timeZone);
    const nowParts = getLocalParts(new Date(), timeZone);

    let title = rawText
      .replace(
        /^(?:por favor\s+)?(?:me\s+lembre\s+de|lembre-me\s+de|lembre\s+me\s+de|lembrar\s+de|adicione\s+como\s+tarefa|adicionar\s+como\s+tarefa|criar\s+tarefa|nova\s+tarefa)\s*/i,
        ""
      )
      .trim();

    // Strip trailing date/time expressions cleanly for a crisp task title
    for (const expr of dt.matchedExpressions) {
      const escaped = expr.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      title = title.replace(new RegExp(`\\s*(?:para|na|no|em|às|as)?\\s*${escaped}`, "ig"), "");
    }
    title = title
      .replace(/(?:^|\s)(?:para\s+)?(?:depois\s+de\s+amanh[ãa]|amanh[ãa]|hoje)(?=\s|$|[.,;!?])/gi, "")
      .replace(/(?:^|\s)(?:de|da|pela|à|a)\s+(?:manh[ãa]|tarde|noite)(?=\s|$|[.,;!?])/gi, "")
      .replace(/(?:^|\s)(?:na|no|em|para)\s+(?:segunda|ter[çc]a|quarta|quinta|sexta|s[áa]bado|domingo)(?:-feira)?(?=\s|$|[.,;!?])/gi, "")
      .replace(/(?:^|\s)(?:[àa]s)\s+\d{1,2}(?:[:h]\d{0,2}|\s*horas?)?(?=\s|$|[.,;!?])/gi, "")
      .replace(/\s+(?:na|no|em|para|às|as)\s*$/i, "")
      .replace(/[.!?]+$/, "")
      .trim();

    if (!title || title.length < 2) {
      title = "Lembrete pessoal";
    }
    title = capitalize(title);

    let dueAt: Date | null = null;
    if (dt.hasDate || dt.hasTime) {
      const ymd = dt.dateYmd || {
        year: nowParts.year,
        month: nowParts.month,
        day: nowParts.day,
      };
      const hm = dt.timeHm || { hour: 9, minute: 0 };
      dueAt = zonedPartsToUtcDate({ ...ymd, ...hm }, timeZone);
    }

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

    await updateContext(params.userId, { lastTaskId: createdTask.id });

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
  const isAppointmentIntent =
    /\b(agende|agendar|marque|marcar|tenho uma|tenho um|coloque na minha agenda|colocar na agenda|registre na agenda|nova reuniao|novo compromisso)\b/.test(
      norm
    ) ||
    (/\b(reuniao|consulta|exame|entrevista|compromisso)\b/.test(norm) &&
      (parsePortugueseDateTime(rawText, timeZone).hasDate ||
        parsePortugueseDateTime(rawText, timeZone).hasTime));

  if (isAppointmentIntent) {
    const dt = parsePortugueseDateTime(rawText, timeZone);
    const info = extractParticipantsAndTopic(rawText);
    const title = buildAppointmentTitle({
      baseNoun: info.baseNoun,
      participants: info.participants,
      topic: info.topic,
    });
    const nowParts = getLocalParts(new Date(), timeZone);

    // Slot-filling: Missing time -> ask user naturally
    if (!dt.hasTime || !dt.timeHm) {
      const targetYmd = dt.dateYmd || {
        year: nowParts.year,
        month: nowParts.month,
        day: nowParts.day,
      };
      const dateIso = `${targetYmd.year}-${String(targetYmd.month).padStart(
        2,
        "0"
      )}-${String(targetYmd.day).padStart(2, "0")}`;

      await updateContext(params.userId, {
        pendingSlot: {
          type: "create_appointment",
          missingField: "time",
          draft: {
            title,
            description: info.topic ? capitalize(info.topic) : null,
            dateIso,
            durationMinutes: dt.durationMinutes || 60,
            location: info.location,
            participants: info.participants,
            category: info.category,
          },
          createdAt: new Date().toISOString(),
        },
      });

      return finalize(
        "Claro! Qual horário você deseja?",
        "appointment_ask_time",
        { type: "slot_requested", navigateTab: "agenda" },
        true
      );
    }

    // Slot-filling: Has time, missing date -> assume today if later, or ask date if vague
    const targetYmd = dt.dateYmd || {
      year: nowParts.year,
      month: nowParts.month,
      day: nowParts.day,
    };
    const startAt = zonedPartsToUtcDate(
      { ...targetYmd, ...dt.timeHm },
      timeZone
    );
    const durationMinutes = dt.durationMinutes || 60;
    const endAt = new Date(startAt.getTime() + durationMinutes * 60_000);

    const [created] = await db
      .insert(appointments)
      .values({
        userId: params.userId,
        title,
        description: info.topic ? capitalize(info.topic) : null,
        startAt,
        endAt,
        durationMinutes,
        location: info.location,
        participants: info.participants,
        category: info.category,
        reminderOffsets: defaultOffsets,
        status: "scheduled",
        source: params.inputMode,
      })
      .returning();

    await scheduleAppointmentNotifications({
      userId: params.userId,
      appointmentId: created.id,
      title: created.title,
      startAt: created.startAt,
      offsetsMinutes: defaultOffsets,
    });

    const whenStr = formatFriendlyDateTimePt(created.startAt, timeZone);

    // If user didn't mention a topic on a meeting, politely ask if they want to specify subject
    if (!info.topic && info.category === "reuniao") {
      await updateContext(params.userId, {
        lastAppointmentId: created.id,
        pendingSlot: {
          type: "update_appointment_topic",
          missingField: "topic",
          draft: {
            appointmentId: created.id,
            title: created.title,
          },
          createdAt: new Date().toISOString(),
        },
      });

      return finalize(
        `Perfeito! Qual será o assunto da reunião?`,
        "appointment_created_ask_topic",
        {
          type: "appointment_created",
          affectedIds: [created.id],
          navigateTab: "agenda",
        },
        true
      );
    }

    await updateContext(params.userId, {
      lastAppointmentId: created.id,
      pendingSlot: null,
    });

    return finalize(
      `${created.title} agendada para ${whenStr}. Lembretes automáticos configurados!`,
      "appointment_created",
      {
        type: "appointment_created",
        affectedIds: [created.id],
        navigateTab: "agenda",
      },
      true
    );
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
