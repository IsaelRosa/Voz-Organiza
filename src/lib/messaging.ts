type MessagingChannel = "whatsapp" | "sms";

export interface ExternalMessagingResult {
  channel: MessagingChannel;
  accepted: boolean;
  provider: "twilio" | "meta-whatsapp" | "unconfigured";
  detail: string;
}

function normalizePhone(phone: string): string | null {
  if (!/^[+\d\s().-]+$/.test(phone.trim())) return null;
  const digits = phone.replace(/[^\d+]/g, "");
  const normalized = digits.startsWith("+")
    ? digits
    : /^\d{10,11}$/.test(digits) ? `+55${digits}` : `+${digits}`;
  return /^\+[1-9]\d{7,14}$/.test(normalized) ? normalized : null;
}

function allowedWhatsappRecipients() {
  return (process.env.WHATSAPP_ALLOWED_RECIPIENTS || "").split(",").flatMap((entry) => {
    const [rawEmail = "", rawPhone = ""] = entry.split("=");
    const email = rawEmail.trim().toLowerCase();
    const phone = normalizePhone(rawPhone);
    return email.includes("@") && phone ? [{ email, phone }] : [];
  });
}

function metaWhatsappConfig() {
  const token = process.env.WHATSAPP_CLOUD_TOKEN?.trim();
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  const template = process.env.WHATSAPP_TEMPLATE_NAME?.trim();
  const language = process.env.WHATSAPP_TEMPLATE_LANGUAGE?.trim() || "pt_BR";
  const version = process.env.WHATSAPP_GRAPH_API_VERSION?.trim() || "v27.0";
  if (!token || !phoneId || !/^\d+$/.test(phoneId) || !template ||
      !/^[a-z0-9_]+$/.test(template) || !/^v\d+\.\d+$/.test(version)) return null;
  return { token, phoneId, template, language, version };
}

function twilioCredentials() {
  const sid = process.env.TWILIO_ACCOUNT_SID?.trim();
  const token = process.env.TWILIO_AUTH_TOKEN?.trim();
  return sid && token ? { sid, token } : null;
}

function twilioWhatsappConfig() {
  const credentials = twilioCredentials();
  const from = normalizePhone((process.env.TWILIO_WHATSAPP_FROM || "").trim().replace(/^whatsapp:/i, ""));
  const contentSid = process.env.TWILIO_WHATSAPP_CONTENT_SID?.trim();
  if (!credentials || !from || !contentSid || !/^HX[0-9a-f]{32}$/i.test(contentSid)) return null;
  return { ...credentials, from, contentSid };
}

export function getExternalMessagingStatus() {
  const hasAllowedRecipients = allowedWhatsappRecipients().length > 0;
  const metaWhatsapp = hasAllowedRecipients && Boolean(metaWhatsappConfig());
  const twilioWhatsapp = hasAllowedRecipients && Boolean(twilioWhatsappConfig());
  const twilioSms = Boolean(twilioCredentials() && process.env.TWILIO_SMS_FROM?.trim());
  return {
    whatsappAvailable: metaWhatsapp || twilioWhatsapp,
    smsAvailable: twilioSms,
    providers: { twilioSms, twilioWhatsapp, metaWhatsapp },
  };
}

export async function sendExternalMessage(params: {
  to: string;
  body: string;
} & ({ channel: "sms" } | { channel: "whatsapp"; accountEmail: string })): Promise<ExternalMessagingResult> {
  const { channel } = params;
  const reject = (detail: string): ExternalMessagingResult => ({ channel, accepted: false, provider: "unconfigured", detail });
  const to = normalizePhone(params.to);
  if (!to) return reject("Número inválido; informe o telefone com DDD ou código do país.");

  if (params.channel === "whatsapp") {
    const email = params.accountEmail.trim().toLowerCase();
    if (!allowedWhatsappRecipients().some((recipient) => recipient.email === email && recipient.phone === to)) {
      return reject("WhatsApp não autorizado para este cadastro e número no servidor.");
    }

    // Scheduled messages may be outside the 24-hour service window.
    const text = params.body.replace(/\s+/g, " ").trim();
    const meta = metaWhatsappConfig();
    if (meta) {
      return submitMessage("whatsapp", "meta-whatsapp", `https://graph.facebook.com/${meta.version}/${meta.phoneId}/messages`, {
        headers: { Authorization: `Bearer ${meta.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: to.slice(1),
          type: "template",
          template: {
            name: meta.template,
            language: { code: meta.language },
            components: [{ type: "body", parameters: [{ type: "text", text }] }],
          },
        }),
      });
    }

    const twilio = twilioWhatsappConfig();
    if (!twilio) return reject("WhatsApp aguardando um remetente e um modelo aprovado no servidor.");
    return sendViaTwilio(channel, twilio, new URLSearchParams({
      From: `whatsapp:${twilio.from}`,
      To: `whatsapp:${to}`,
      ContentSid: twilio.contentSid,
      ContentVariables: JSON.stringify({ "1": text }),
    }));
  }

  const credentials = twilioCredentials();
  const from = process.env.TWILIO_SMS_FROM?.trim();
  if (!credentials || !from) return reject("Integração SMS aguardando configuração da Twilio.");
  return sendViaTwilio(channel, credentials, new URLSearchParams({ From: from, To: to, Body: params.body }));
}

function sendViaTwilio(channel: MessagingChannel, credentials: { sid: string; token: string }, form: URLSearchParams) {
  const auth = Buffer.from(`${credentials.sid}:${credentials.token}`).toString("base64");
  return submitMessage(channel, "twilio", `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(credentials.sid)}/Messages.json`, {
    headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: form,
  });
}

async function submitMessage(
  channel: MessagingChannel,
  provider: "twilio" | "meta-whatsapp",
  url: string,
  payload: Pick<RequestInit, "headers" | "body">
): Promise<ExternalMessagingResult> {
  const label = provider === "twilio" ? "Twilio" : "Meta";
  try {
    const response = await fetch(url, {
      ...payload,
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(8_000),
    });
    return {
      channel,
      provider,
      accepted: response.ok,
      // The HTTP response only proves acceptance, not delivery to the device.
      detail: response.ok ? `Aceito para envio via ${label}.` : `${label} recusou o envio (HTTP ${response.status}).`,
    };
  } catch {
    return { channel, provider, accepted: false, detail: `Não foi possível confirmar o envio via ${label}.` };
  }
}
