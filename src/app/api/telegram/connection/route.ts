import { getSessionUser } from "@/lib/auth";
import { DEMO_EMAIL } from "@/lib/demo-account";
import { getTelegramConfig } from "@/lib/telegram";
import { disconnectTelegram, getTelegramConnection, requestTelegramLink } from "@/lib/telegram-connections";

function reply(data: object, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

export async function GET() {
  const user = await getSessionUser();
  if (!user) return reply({ error: "Não autenticado." }, 401);
  const config = getTelegramConfig();
  const demo = user.email === DEMO_EMAIL;
  const connection = config && !demo ? await getTelegramConnection(user.id, config.botId) : null;
  return reply({ configured: Boolean(config), linked: Boolean(connection), demo });
}

export async function POST() {
  const user = await getSessionUser();
  if (!user) return reply({ error: "Não autenticado." }, 401);
  if (user.email === DEMO_EMAIL) return reply({ error: "Vincule o Telegram usando sua conta pessoal." }, 403);
  const config = getTelegramConfig();
  if (!config) return reply({ error: "Bot do Telegram não configurado no servidor." }, 503);

  const link = await requestTelegramLink(user.id, config);
  if (!link) return reply({ error: "Desvincule o Telegram atual antes de conectar outro chat." }, 409);
  return reply(link, 201);
}

export async function DELETE() {
  const user = await getSessionUser();
  if (!user) return reply({ error: "Não autenticado." }, 401);
  if (user.email === DEMO_EMAIL) return reply({ error: "A conta demo não pode vincular o Telegram." }, 403);
  await disconnectTelegram(user.id);
  return reply({ ok: true });
}
