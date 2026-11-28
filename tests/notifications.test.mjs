import assert from "node:assert/strict";
import { test } from "node:test";
import { getExternalMessagingStatus, sendExternalMessage } from "../src/lib/messaging.ts";
import { isSupportedPushEndpoint } from "../src/lib/push-endpoint.ts";

const settings = [
  "WHATSAPP_ALLOWED_RECIPIENTS", "WHATSAPP_CLOUD_TOKEN", "WHATSAPP_PHONE_NUMBER_ID",
  "WHATSAPP_TEMPLATE_NAME", "WHATSAPP_TEMPLATE_LANGUAGE", "WHATSAPP_GRAPH_API_VERSION",
  "TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_WHATSAPP_FROM", "TWILIO_WHATSAPP_CONTENT_SID", "TWILIO_SMS_FROM",
];
const recipient = { channel: "whatsapp", accountEmail: "teste@example.invalid", to: "+1 202 555 0123", body: "Lembrete da reunião." };
const allowed = { WHATSAPP_ALLOWED_RECIPIENTS: "teste@example.invalid=+12025550123" };

function configure(t, env) {
  const previous = settings.map((name) => [name, process.env[name]]);
  for (const name of settings) delete process.env[name];
  Object.assign(process.env, env);
  t.after(() => {
    for (const [name, value] of previous) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
}

test("não dispara WhatsApp sem um modelo aprovado configurado e um destinatário autorizado", async (t) => {
  configure(t, { ...allowed, WHATSAPP_CLOUD_TOKEN: "fake", WHATSAPP_PHONE_NUMBER_ID: "1234" });
  const fetch = t.mock.method(globalThis, "fetch", () => { throw new Error("unexpected network call"); });
  assert.equal(getExternalMessagingStatus().whatsappAvailable, false);
  const missing = await sendExternalMessage(recipient);
  assert.equal(missing.accepted, false);
  assert.match(missing.detail, /modelo aprovado/);
  process.env.WHATSAPP_TEMPLATE_NAME = "lembrete_teste";
  assert.equal(getExternalMessagingStatus().whatsappAvailable, true);
  assert.equal((await sendExternalMessage({ ...recipient, accountEmail: "outro@example.invalid" })).accepted, false);
  assert.equal((await sendExternalMessage({ ...recipient, to: "+12025550124" })).accepted, false);
  assert.equal(fetch.mock.callCount(), 0);
});

test("Meta usa o modelo com um parâmetro e não usa mensagem de texto livre", async (t) => {
  configure(t, { ...allowed, WHATSAPP_CLOUD_TOKEN: "fake", WHATSAPP_PHONE_NUMBER_ID: "1234", WHATSAPP_TEMPLATE_NAME: "lembrete_teste" });
  const call = t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(url, "https://graph.facebook.com/v27.0/1234/messages");
    assert.equal(init.method, "POST");
    const data = JSON.parse(init.body);
    assert.equal(data.type, "template");
    assert.equal(data.to, "12025550123");
    assert.equal(data.template.name, "lembrete_teste");
    assert.equal(data.template.language.code, "pt_BR");
    assert.deepEqual(data.template.components[0].parameters, [{ type: "text", text: recipient.body }]);
    assert.ok(!data.text);
    return new Response("{}", { status: 200 });
  });
  assert.equal((await sendExternalMessage(recipient)).accepted, true);
  assert.equal(call.mock.callCount(), 1);
});

test("Twilio usa ContentSid e ContentVariables no WhatsApp, mantendo Body para SMS", async (t) => {
  const contentSid = `HX${"0".repeat(32)}`;
  configure(t, { ...allowed, TWILIO_ACCOUNT_SID: "AC_TEST", TWILIO_AUTH_TOKEN: "fake", TWILIO_WHATSAPP_FROM: "whatsapp:+12025550125", TWILIO_WHATSAPP_CONTENT_SID: contentSid, TWILIO_SMS_FROM: "+12025550125" });
  const call = t.mock.method(globalThis, "fetch", async () => new Response("{}", { status: 201 }));
  assert.equal((await sendExternalMessage(recipient)).accepted, true);
  const form = call.mock.calls[0].arguments[1].body;
  assert.equal(form.get("ContentSid"), contentSid);
  assert.deepEqual(JSON.parse(form.get("ContentVariables")), { "1": recipient.body });
  assert.equal(form.get("To"), "whatsapp:+12025550123");
  assert.ok(!form.has("Body"));
  assert.equal((await sendExternalMessage({ ...recipient, channel: "sms" })).accepted, true);
  const sms = call.mock.calls[1].arguments[1].body;
  assert.equal(sms.get("Body"), recipient.body);
  assert.ok(!sms.has("ContentSid"));
});

test("push usa apenas os serviços HTTPS de navegadores compatíveis", () => {
  assert.ok(isSupportedPushEndpoint("https://web.push.apple.com/test"));
  assert.ok(isSupportedPushEndpoint("https://fcm.googleapis.com/fcm/send/test"));
  assert.ok(!isSupportedPushEndpoint("https://example.invalid/test"));
  assert.ok(!isSupportedPushEndpoint("http://web.push.apple.com/test"));
  assert.ok(!isSupportedPushEndpoint("https://web.push.apple.com:444/test"));
});
