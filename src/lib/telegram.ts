import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";

const codePattern = /^[A-Za-z0-9_-]{32}$/;
export const TELEGRAM_LINK_TTL_MS = 10 * 60_000;

export function getTelegramConfig() {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const username = process.env.TELEGRAM_BOT_USERNAME?.trim().replace(/^@/, "");
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  if (!token || !/^\d+:[A-Za-z0-9_-]{16,}$/.test(token) ||
      !username || !/^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(username) ||
      !secret || !/^[A-Za-z0-9_-]{24,256}$/.test(secret)) {
    return null;
  }
  return { token, username, secret, botId: token.split(":", 1)[0] };
}

export type TelegramConfig = NonNullable<ReturnType<typeof getTelegramConfig>>;

export function makeTelegramLink(config: TelegramConfig, now = new Date()) {
  const code = randomBytes(24).toString("base64url");
  return {
    codeHash: hashTelegramCode(code),
    url: `https://t.me/${config.username}?start=${code}`,
    expiresAt: new Date(now.getTime() + TELEGRAM_LINK_TTL_MS),
  };
}

export function hashTelegramCode(code: string) {
  return createHash("sha256").update(code).digest("hex");
}

export function hasValidTelegramSecret(expected: string, offered: string | null) {
  if (!offered) return false;
  const actual = Buffer.from(offered);
  const secret = Buffer.from(expected);
  return actual.length === secret.length && timingSafeEqual(actual, secret);
}

const telegramUpdate = z.object({
  message: z.object({
    chat: z.object({ id: z.number().int().positive(), type: z.literal("private") }),
    from: z.object({ id: z.number().int().positive(), is_bot: z.literal(false) }),
    text: z.string().max(4096),
  }),
});

type TelegramCommand =
  | { action: "help" | "stop"; chatId: string }
  | { action: "link"; chatId: string; code: string };

export function readTelegramCommand(update: unknown, username: string): TelegramCommand | null {
  const parsed = telegramUpdate.safeParse(update);
  if (!parsed.success) return null;
  const { chat, from, text } = parsed.data.message;
  if (!Number.isSafeInteger(chat.id) || chat.id !== from.id) return null;
  const command = /^\/(start|stop)(?:@([A-Za-z0-9_]+))?(?:\s+([A-Za-z0-9_-]+))?$/i.exec(text.trim());
  if (!command || (command[2] && command[2].toLowerCase() !== username.toLowerCase())) return null;

  const chatId = String(chat.id);
  const code = command[3];
  if (command[1].toLowerCase() === "stop") return code ? null : { action: "stop", chatId };
  return code && codePattern.test(code) ? { action: "link", chatId, code } : { action: "help", chatId };
}

export function telegramMessage(chatId: string, message: string) {
  return {
    chat_id: chatId,
    text: message.trim().slice(0, 4096).replace(/[\uD800-\uDBFF]$/, ""),
    link_preview_options: { is_disabled: true },
  };
}

export async function sendTelegramMessage(config: TelegramConfig, chatId: string, message: string) {
  try {
    const response = await fetch(`https://api.telegram.org/bot${config.token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(telegramMessage(chatId, message)),
      redirect: "error",
      signal: AbortSignal.timeout(8_000),
    });
    const data = await response.json().catch(() => null);
    if (response.ok && data?.ok === true) return { accepted: true, detail: "Aceito para envio pelo Telegram." };
    const code = Number.isInteger(data?.error_code) ? data.error_code : response.status;
    return { accepted: false, detail: `Telegram não aceitou o envio (código ${code}).` };
  } catch {
    // The request URL contains the token. Do not log raw provider errors.
    return { accepted: false, detail: "Não consegui confirmar o envio pelo Telegram." };
  }
}
