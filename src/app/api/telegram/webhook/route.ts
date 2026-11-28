import { getTelegramConfig, hasValidTelegramSecret, readTelegramCommand, telegramMessage } from "@/lib/telegram";
import { disconnectTelegramChat, redeemTelegramLink } from "@/lib/telegram-connections";

export async function POST(req: Request) {
  const config = getTelegramConfig();
  if (!config) return Response.json({ ok: false }, { status: 503 });
  if (!hasValidTelegramSecret(config.secret, req.headers.get("x-telegram-bot-api-secret-token"))) {
    return Response.json({ ok: false }, { status: 403 });
  }

  const command = readTelegramCommand(await req.json().catch(() => null), config.username);
  if (!command) return Response.json({ ok: true });

  let text: string;
  if (command.action === "stop") {
    await disconnectTelegramChat(config.botId, command.chatId);
    text = "Lembretes desativados neste chat. Você pode vinculá-lo novamente em Notificações no Voz & Organiza.";
  } else if (command.action === "link") {
    const result = await redeemTelegramLink(config.botId, command.chatId, command.code);
    text = result === "linked"
      ? "Telegram vinculado ao Voz & Organiza! Você receberá os próximos lembretes aqui. Para desligar, envie /stop."
      : result === "already-linked"
        ? "Esse chat ou cadastro já está vinculado. Desvincule o vínculo anterior antes de tentar novamente."
        : "O link expirou ou já foi usado. Confira o status em Notificações ou gere um novo link no app.";
  } else {
    text = "Para ativar seus lembretes, entre no Voz & Organiza, abra Notificações e toque em Vincular Telegram.";
  }

  // Telegram can execute this method directly from the webhook response.
  return Response.json({ method: "sendMessage", ...telegramMessage(command.chatId, text) });
}
