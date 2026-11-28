import { and, eq, gt, isNull, lte, ne, or } from "drizzle-orm";
import { db } from "@/db";
import { telegramConnections, telegramLinkCodes } from "@/db/schema";
import { hashTelegramCode, makeTelegramLink, type TelegramConfig } from "@/lib/telegram";

export async function getTelegramConnection(userId: number, botId: string) {
  const [connection] = await db
    .select()
    .from(telegramConnections)
    .where(and(eq(telegramConnections.userId, userId), eq(telegramConnections.botId, botId)))
    .limit(1);
  return connection;
}

export async function requestTelegramLink(userId: number, config: TelegramConfig) {
  if (await getTelegramConnection(userId, config.botId)) return null;
  const { codeHash, url, expiresAt } = makeTelegramLink(config);
  await db.insert(telegramLinkCodes)
    .values({ userId, botId: config.botId, codeHash, expiresAt })
    .onConflictDoUpdate({ target: telegramLinkCodes.userId, set: { botId: config.botId, codeHash, expiresAt } });
  return { url, expiresAt };
}

export function redeemTelegramLink(botId: string, chatId: string, code: string) {
  return db.transaction(async (tx) => {
    // Claim the single-use code atomically; expired/replayed links cannot change a binding.
    const [request] = await tx.delete(telegramLinkCodes)
      .where(and(
        eq(telegramLinkCodes.botId, botId),
        eq(telegramLinkCodes.codeHash, hashTelegramCode(code)),
        gt(telegramLinkCodes.expiresAt, new Date())
      ))
      .returning({ userId: telegramLinkCodes.userId });
    if (!request) return "expired";

    await tx.delete(telegramConnections)
      .where(and(eq(telegramConnections.userId, request.userId), ne(telegramConnections.botId, botId)));
    const [connection] = await tx.insert(telegramConnections)
      .values({ userId: request.userId, botId, chatId })
      .onConflictDoNothing()
      .returning({ userId: telegramConnections.userId });
    return connection ? "linked" : "already-linked";
  });
}

export async function disconnectTelegram(userId: number) {
  await db.transaction(async (tx) => {
    await tx.delete(telegramLinkCodes).where(eq(telegramLinkCodes.userId, userId));
    await tx.delete(telegramConnections).where(eq(telegramConnections.userId, userId));
  });
}

export async function disconnectTelegramChat(botId: string, chatId: string) {
  await db.delete(telegramConnections)
    .where(and(eq(telegramConnections.botId, botId), eq(telegramConnections.chatId, chatId)));
}

export async function claimTelegramTest(userId: number, botId: string) {
  const now = new Date();
  const [connection] = await db.update(telegramConnections)
    .set({ lastTestAt: now })
    .where(and(
      eq(telegramConnections.userId, userId),
      eq(telegramConnections.botId, botId),
      or(isNull(telegramConnections.lastTestAt), lte(telegramConnections.lastTestAt, new Date(now.getTime() - 60_000)))
    ))
    .returning({ chatId: telegramConnections.chatId });
  return connection;
}
