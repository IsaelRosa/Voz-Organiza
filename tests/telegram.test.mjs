import assert from "node:assert/strict";
import { test } from "node:test";
import {
  TELEGRAM_LINK_TTL_MS,
  hashTelegramCode,
  hasValidTelegramSecret,
  makeTelegramLink,
  readTelegramCommand,
  sendTelegramMessage,
} from "../src/lib/telegram.ts";

const config = { token: "123456:this_is_not_a_real_bot_token", botId: "123456", username: "OrganizaTestBot", secret: "fake_private_webhook_secret" };
const chatId = 9000000000001;
const update = (text, type = "private") => ({
  message: { text, chat: { id: chatId, type }, from: { id: chatId, is_bot: false } },
});

test("o link privado inclui um código único para o bot com validade de 10 minutos", () => {
  const now = new Date("2026-11-28T12:00:00Z");
  const link = makeTelegramLink(config, now);
  const url = new URL(link.url);
  const code = url.searchParams.get("start");
  assert.equal(url.origin, "https://t.me");
  assert.equal(url.pathname, `/${config.username}`);
  assert.match(code, /^[A-Za-z0-9_-]{32}$/);
  assert.equal(link.codeHash, hashTelegramCode(code));
  assert.notEqual(link.codeHash, code);
  assert.equal(link.expiresAt.getTime() - now.getTime(), TELEGRAM_LINK_TTL_MS);
  assert.notEqual(makeTelegramLink(config, now).url, link.url);
});

test("só comandos em chat privado do próprio remetente aceitam o vínculo", () => {
  const code = "a".repeat(32);
  assert.deepEqual(readTelegramCommand(update(`/start ${code}`), config.username), { action: "link", chatId: String(chatId), code });
  assert.deepEqual(readTelegramCommand(update("/stop"), config.username), { action: "stop", chatId: String(chatId) });
  assert.deepEqual(readTelegramCommand(update("/start"), config.username), { action: "help", chatId: String(chatId) });
  assert.equal(readTelegramCommand(update(`/start ${code}`, "supergroup"), config.username), null);
  assert.equal(readTelegramCommand(update(`/start@OtherBot ${code}`), config.username), null);
  const different = update(`/start ${code}`);
  different.message.from.id++;
  assert.equal(readTelegramCommand(different, config.username), null);
  assert.ok(hasValidTelegramSecret(config.secret, config.secret));
  assert.ok(!hasValidTelegramSecret(config.secret, null));
  assert.ok(!hasValidTelegramSecret(config.secret, "fake_private_webhook_secrex"));
});

test("envia pelo Bot API como texto simples e não divulga erros com o token", async (t) => {
  const requested = t.mock.method(globalThis, "fetch", async () => new Response('{"ok":true}'));
  assert.equal((await sendTelegramMessage(config, String(chatId), "🔔 Reunião <teste> *dia*.")).accepted, true);
  const [url, request] = requested.mock.calls[0].arguments;
  assert.equal(new URL(url).origin, "https://api.telegram.org");
  const data = JSON.parse(request.body);
  assert.equal(data.chat_id, String(chatId));
  assert.equal(data.text, "🔔 Reunião <teste> *dia*.");
  assert.equal(Object.hasOwn(data, "parse_mode"), false);
  requested.mock.mockImplementation(async () => { throw new Error(`Falha em ${config.token}`); });
  const failed = await sendTelegramMessage(config, String(chatId), "Teste");
  assert.equal(failed.accepted, false);
  assert.ok(!failed.detail.includes(config.token));
});
