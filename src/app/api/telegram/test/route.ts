import { getSessionUser } from "@/lib/auth";
import { DEMO_EMAIL } from "@/lib/demo-account";
import { getTelegramConfig, sendTelegramMessage } from "@/lib/telegram";
import { claimTelegramTest, getTelegramConnection } from "@/lib/telegram-connections";

export async function POST() {
  const user = await getSessionUser();
  if (!user) return Response.json({ error: "Não autenticado." }, { status: 401 });
  if (user.email === DEMO_EMAIL) return Response.json({ error: "Use sua conta pessoal para testar." }, { status: 403 });
  const config = getTelegramConfig();
  if (!config) return Response.json({ error: "Bot do Telegram não configurado." }, { status: 503 });

  const connection = await claimTelegramTest(user.id, config.botId);
  if (!connection) {
    if (!await getTelegramConnection(user.id, config.botId)) {
      return Response.json({ error: "Vincule seu chat antes de enviar um teste." }, { status: 409 });
    }
    return Response.json({ error: "Aguarde um minuto para enviar outro teste." }, { status: 429 });
  }

  const result = await sendTelegramMessage(config, connection.chatId, "🔔 Teste do Voz & Organiza. Este é um aviso de teste, não um compromisso agendado.");
  return result.accepted
    ? Response.json({ ok: true })
    : Response.json({ error: result.detail }, { status: 502 });
}
