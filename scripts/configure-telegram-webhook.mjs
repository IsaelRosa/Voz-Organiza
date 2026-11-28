import { getTelegramConfig } from "../src/lib/telegram.ts";

async function configure() {
  const config = getTelegramConfig();
  if (!config || !process.env.APP_URL) {
    throw new Error("Configure APP_URL, TELEGRAM_BOT_TOKEN, TELEGRAM_BOT_USERNAME e TELEGRAM_WEBHOOK_SECRET.");
  }
  const webhook = new URL("/api/telegram/webhook", process.env.APP_URL);
  if (webhook.protocol !== "https:" || webhook.username || webhook.password) {
    throw new Error("APP_URL deve ser o endereço HTTPS definitivo do app, sem credenciais.");
  }

  async function call(method, payload = {}) {
    let response;
    try {
      response = await fetch(`https://api.telegram.org/bot${config.token}/${method}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        redirect: "error",
        signal: AbortSignal.timeout(12_000),
      });
    } catch {
      throw new Error(`Não consegui comunicar com a API do Telegram (${method}).`);
    }
    const data = await response.json().catch(() => null);
    if (!response.ok || data?.ok !== true) throw new Error(`Telegram recusou ${method} (HTTP ${response.status}).`);
    return data.result;
  }

  const probe = await fetch(webhook, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(12_000),
  }).catch(() => null);
  if (probe?.status !== 403 || (await probe.json().catch(() => null))?.ok !== false) {
    throw new Error("O webhook não respondeu como esperado. Publique o app com o bot configurado e permita o acesso do Telegram à rota, sem login HTTP.");
  }

  // An empty update validates the hosted secret without linking or notifying anyone.
  const authenticatedProbe = await fetch(webhook, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Telegram-Bot-Api-Secret-Token": config.secret,
    },
    body: "{}",
    redirect: "error",
    signal: AbortSignal.timeout(12_000),
  }).catch(() => null);
  if (authenticatedProbe?.status === 403) {
    throw new Error("O TELEGRAM_WEBHOOK_SECRET do arquivo não corresponde ao da Hostinger. Confira o valor nos dois lugares e reimplante se editar no painel.");
  }
  if (!authenticatedProbe?.ok || (await authenticatedProbe.json().catch(() => null))?.ok !== true) {
    throw new Error("O webhook não aceitou o teste autenticado. Confira os logs de execução da Hostinger.");
  }

  const bot = await call("getMe");
  if (!bot?.is_bot || String(bot.id) !== config.botId || bot.username?.toLowerCase() !== config.username.toLowerCase()) {
    throw new Error("O token não corresponde ao nome de usuário do bot configurado.");
  }
  const previous = await call("getWebhookInfo");
  if (previous?.url && previous.url !== webhook.href) {
    throw new Error("Este bot já tem outro webhook. Use um bot exclusivo ou remova o webhook antigo antes de continuar.");
  }
  await call("setWebhook", { url: webhook.href, secret_token: config.secret, allowed_updates: ["message"] });
  console.log(`Webhook registrado para @${config.username}. Agora vincule a sua conta em Notificações.`);
}

try {
  await configure();
} catch (error) {
  console.error(error instanceof Error ? error.message : "Falha ao configurar o webhook do Telegram.");
  process.exitCode = 1;
}
