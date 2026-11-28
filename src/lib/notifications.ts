import {
  generateVAPIDKeys,
  setVapidDetails,
  sendNotification as sendWebPushNotification,
} from "web-push";
import { and, asc, eq, lte, isNull } from "drizzle-orm";
import { db } from "@/db";
import {
  appSettings,
  notifications,
  pushSubscriptions,
  users,
} from "@/db/schema";
import { sendExternalMessage } from "@/lib/messaging";
import { isSupportedPushEndpoint } from "@/lib/push-endpoint";
import { getTelegramConfig, sendTelegramMessage } from "@/lib/telegram";
import { getTelegramConnection } from "@/lib/telegram-connections";

let cachedVapid: { publicKey: string; privateKey: string } | null = null;

export async function getOrCreateVapidKeys(): Promise<{
  publicKey: string;
  privateKey: string;
}> {
  if (
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY &&
    process.env.VAPID_PRIVATE_KEY
  ) {
    return {
      publicKey: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY,
      privateKey: process.env.VAPID_PRIVATE_KEY,
    };
  }

  if (cachedVapid) return cachedVapid;

  const [pubRow, privRow] = await Promise.all([
    db
      .select()
      .from(appSettings)
      .where(eq(appSettings.key, "vapid_public_key"))
      .limit(1),
    db
      .select()
      .from(appSettings)
      .where(eq(appSettings.key, "vapid_private_key"))
      .limit(1),
  ]);

  if (pubRow[0]?.value && privRow[0]?.value) {
    cachedVapid = {
      publicKey: pubRow[0].value,
      privateKey: privRow[0].value,
    };
    return cachedVapid;
  }

  const generated = generateVAPIDKeys();
  await db
    .insert(appSettings)
    .values([
      { key: "vapid_public_key", value: generated.publicKey },
      { key: "vapid_private_key", value: generated.privateKey },
    ])
    .onConflictDoNothing();

  const [finalPub, finalPriv] = await Promise.all([
    db
      .select()
      .from(appSettings)
      .where(eq(appSettings.key, "vapid_public_key"))
      .limit(1),
    db
      .select()
      .from(appSettings)
      .where(eq(appSettings.key, "vapid_private_key"))
      .limit(1),
  ]);

  cachedVapid = {
    publicKey: finalPub[0]?.value || generated.publicKey,
    privateKey: finalPriv[0]?.value || generated.privateKey,
  };
  return cachedVapid;
}

export function formatOffsetLeadLabel(offsetMinutes: number): string {
  if (offsetMinutes >= 1440) {
    const days = Math.round(offsetMinutes / 1440);
    return days === 1 ? "amanhã" : `daqui a ${days} dias`;
  }
  if (offsetMinutes >= 60) {
    const hours = Math.round(offsetMinutes / 60);
    return hours === 1 ? "daqui a 1 hora" : `daqui a ${hours} horas`;
  }
  if (offsetMinutes > 0) {
    return `daqui a ${offsetMinutes} minutos`;
  }
  return "agora";
}

export function buildAppointmentReminderText(
  title: string,
  offsetMinutes: number
): { notifTitle: string; notifMessage: string } {
  const lead = formatOffsetLeadLabel(offsetMinutes);
  const notifTitle =
    offsetMinutes <= 15
      ? "Compromisso prestes a começar"
      : "Lembrete de compromisso";
  const notifMessage =
    offsetMinutes >= 1440
      ? `Você tem um compromisso ${lead}: ${title}.`
      : `Você tem um compromisso ${lead}: ${title}.`;
  return { notifTitle, notifMessage };
}

export async function scheduleAppointmentNotifications(params: {
  userId: number;
  appointmentId: number;
  title: string;
  startAt: Date;
  offsetsMinutes: number[];
}) {
  // Remove pending unsent scheduled notifications for this appointment first
  await db
    .delete(notifications)
    .where(
      and(
        eq(notifications.userId, params.userId),
        eq(notifications.entityType, "appointment"),
        eq(notifications.entityId, params.appointmentId),
        eq(notifications.deliveryStatus, "scheduled")
      )
    );

  const now = new Date();
  const uniqueOffsets = Array.from(
    new Set(params.offsetsMinutes.filter((n) => Number.isFinite(n) && n >= 0))
  ).sort((a, b) => b - a);

  const rows = uniqueOffsets
    .map((offset) => {
      const scheduledFor = new Date(
        params.startAt.getTime() - offset * 60 * 1000
      );
      if (scheduledFor.getTime() <= now.getTime() - 60_000) {
        return null;
      }
      const { notifTitle, notifMessage } = buildAppointmentReminderText(
        params.title,
        offset
      );
      return {
        userId: params.userId,
        entityType: "appointment",
        entityId: params.appointmentId,
        offsetMinutes: offset,
        title: notifTitle,
        message: notifMessage,
        scheduledFor,
        channel: "push",
        deliveryStatus: "scheduled",
      };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);

  if (rows.length > 0) {
    await db.insert(notifications).values(rows);
  }
}

export async function cancelEntityNotifications(
  userId: number,
  entityType: "appointment" | "task",
  entityId: number
) {
  await db
    .update(notifications)
    .set({ deliveryStatus: "cancelled" })
    .where(
      and(
        eq(notifications.userId, userId),
        eq(notifications.entityType, entityType),
        eq(notifications.entityId, entityId),
        eq(notifications.deliveryStatus, "scheduled")
      )
    );
}

export async function scheduleTaskNotifications(params: {
  userId: number;
  taskId: number;
  title: string;
  dueAt: Date | null;
  reminderEnabled: boolean;
  offsetsMinutes: number[];
}) {
  await db
    .delete(notifications)
    .where(
      and(
        eq(notifications.userId, params.userId),
        eq(notifications.entityType, "task"),
        eq(notifications.entityId, params.taskId),
        eq(notifications.deliveryStatus, "scheduled")
      )
    );

  if (!params.reminderEnabled || !params.dueAt) return;

  const now = new Date();
  const uniqueOffsets = Array.from(
    new Set(params.offsetsMinutes.filter((n) => Number.isFinite(n) && n >= 0))
  ).sort((a, b) => b - a);

  const rows = uniqueOffsets
    .map((offset) => {
      const scheduledFor = new Date(
        params.dueAt!.getTime() - offset * 60 * 1000
      );
      if (scheduledFor.getTime() <= now.getTime() - 60_000) {
        return null;
      }
      const lead = formatOffsetLeadLabel(offset);
      return {
        userId: params.userId,
        entityType: "task",
        entityId: params.taskId,
        offsetMinutes: offset,
        title: "Lembrete de tarefa",
        message: `Lembrete (${lead}): ${params.title}.`,
        scheduledFor,
        channel: "push",
        deliveryStatus: "scheduled",
      };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null);

  if (rows.length > 0) {
    await db.insert(notifications).values(rows);
  }
}

async function dispatchWebPushToUser(
  userId: number,
  payload: { title: string; body: string; url?: string; tag?: string }
) {
  const subs = await db
    .select()
    .from(pushSubscriptions)
    .where(eq(pushSubscriptions.userId, userId));

  if (subs.length === 0) {
    return { sentCount: 0, logs: "Sem dispositivos Push inscritos." };
  }

  const vapid = await getOrCreateVapidKeys();
  const contactEmail =
    process.env.VAPID_SUBJECT || "mailto:suporte@vozorganiza.app";
  setVapidDetails(contactEmail, vapid.publicKey, vapid.privateKey);

  let sentCount = 0;
  const logLines: string[] = [];

  for (const sub of subs) {
    if (!isSupportedPushEndpoint(sub.endpoint)) {
      logLines.push("Inscrição Push não suportada. Reative o Push no dispositivo.");
      continue;
    }
    try {
      await sendWebPushNotification(
        {
          endpoint: sub.endpoint,
          keys: {
            p256dh: sub.p256dh,
            auth: sub.auth,
          },
        },
        JSON.stringify({
          title: payload.title,
          body: payload.body,
          url: payload.url || "/",
          tag: payload.tag || "voz-organiza-reminder",
          icon: "/icons/icon-192.png",
        }),
        { timeout: 8_000 }
      );
      sentCount++;
    } catch (err: unknown) {
      const statusCode =
        typeof err === "object" && err !== null && "statusCode" in err
          ? Number((err as { statusCode?: number }).statusCode)
          : 0;
      if (statusCode === 404 || statusCode === 410) {
        await db
          .delete(pushSubscriptions)
          .where(eq(pushSubscriptions.id, sub.id));
        logLines.push(`Inscrição expirada (${sub.id}) removida.`);
      } else {
        logLines.push(statusCode ? `Falha Push (HTTP ${statusCode}).` : "Falha ao confirmar envio Push.");
      }
    }
  }

  return {
    sentCount,
    logs: [`Push aceito pelo serviço para ${sentCount} dispositivo(s).`, ...logLines].join(" | "),
  };
}

export async function processDueNotifications(filterUserId?: number) {
  const now = new Date();
  const telegram = getTelegramConfig();
  const dueRows = await db
    .select()
    .from(notifications)
    .where(
      filterUserId
        ? and(
            eq(notifications.userId, filterUserId),
            eq(notifications.deliveryStatus, "scheduled"),
            lte(notifications.scheduledFor, now),
            isNull(notifications.sentAt)
          )
        : and(
            eq(notifications.deliveryStatus, "scheduled"),
            lte(notifications.scheduledFor, now),
            isNull(notifications.sentAt)
          )
    )
    .orderBy(asc(notifications.scheduledFor), asc(notifications.id))
    .limit(10);

  const dispatched: typeof dueRows = [];

  for (const due of dueRows) {
    // Publish to the inbox and claim the external attempt before any network requests.
    // A cron run and the app polling at the same time must not send the same reminder twice.
    const [notif] = await db
      .update(notifications)
      .set({
        sentAt: now,
        deliveryStatus: "sent",
        deliveryLog: "Registrado no app; tentativa de envio externo em processamento.",
      })
      .where(and(eq(notifications.id, due.id), eq(notifications.deliveryStatus, "scheduled"), isNull(notifications.sentAt)))
      .returning();
    if (!notif) continue;

    const extLogs: string[] = [];
    try {
      const pushRes = await dispatchWebPushToUser(notif.userId, {
        title: notif.title,
        body: notif.message,
        url: notif.entityType === "appointment" ? "/?tab=agenda" : "/?tab=tarefas",
        tag: `notif-${notif.id}`,
      });
      extLogs.push(pushRes.logs);
    } catch {
      extLogs.push("Push: não foi possível iniciar a entrega.");
    }

    const [user] = await db
      .select({
        email: users.email,
        phoneNumber: users.phoneNumber,
        whatsappOptIn: users.whatsappOptIn,
        smsOptIn: users.smsOptIn,
      })
      .from(users)
      .where(eq(users.id, notif.userId))
      .limit(1);

    if (user?.phoneNumber && user.whatsappOptIn) {
      const waRes = await sendExternalMessage({
        channel: "whatsapp",
        accountEmail: user.email,
        to: user.phoneNumber,
        body: notif.message,
      });
      extLogs.push(`WhatsApp: ${waRes.detail}`);
    }

    if (user?.phoneNumber && user.smsOptIn) {
      const smsRes = await sendExternalMessage({
        channel: "sms",
        to: user.phoneNumber,
        body: `Voz & Organiza: ${notif.message}`,
      });
      extLogs.push(`SMS: ${smsRes.detail}`);
    }

    if (telegram) {
      try {
        const connection = await getTelegramConnection(notif.userId, telegram.botId);
        // Linking authorizes future reminders, not a backlog from before the link.
        if (connection && connection.linkedAt.getTime() <= notif.scheduledFor.getTime()) {
          const result = await sendTelegramMessage(telegram, connection.chatId, `🔔 Voz & Organiza\n\n${notif.message}`);
          extLogs.push(`Telegram: ${result.detail}`);
        }
      } catch {
        extLogs.push("Telegram: não foi possível consultar o vínculo.");
      }
    }

    const [updated] = await db
      .update(notifications)
      .set({ deliveryLog: extLogs.join(" | ") })
      .where(eq(notifications.id, notif.id))
      .returning();

    if (updated) dispatched.push(updated);
  }

  return dispatched;
}

export async function sendTestNotification(userId: number) {
  const now = new Date();
  const message =
    "Você tem uma reunião daqui a 15 minutos: Teste do Sistema Inteligente de Notificações.";

  const pushRes = await dispatchWebPushToUser(userId, {
    title: "Voz & Organiza — Teste de Notificação",
    body: message,
    url: "/",
    tag: `test-${Date.now()}`,
  });

  const [created] = await db
    .insert(notifications)
    .values({
      userId,
      entityType: "system",
      offsetMinutes: 0,
      title: "Teste de Notificação Push",
      message,
      scheduledFor: now,
      sentAt: now,
      channel: "push",
      deliveryStatus: "sent",
      deliveryLog: pushRes.logs,
    })
    .returning();

  return { notification: created, pushResult: pushRes };
}
