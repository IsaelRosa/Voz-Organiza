export interface ExternalMessagingResult {
  channel: "whatsapp" | "sms";
  delivered: boolean;
  provider: "twilio" | "meta-whatsapp" | "unconfigured";
  detail: string;
}

export function getExternalMessagingStatus() {
  const twilioConfigured = Boolean(
    process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN
  );
  const twilioSmsReady = Boolean(twilioConfigured && process.env.TWILIO_SMS_FROM);
  const twilioWhatsappReady = Boolean(
    twilioConfigured && process.env.TWILIO_WHATSAPP_FROM
  );
  const metaWhatsappReady = Boolean(
    process.env.WHATSAPP_CLOUD_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID
  );

  return {
    whatsappAvailable: twilioWhatsappReady || metaWhatsappReady,
    smsAvailable: twilioSmsReady,
    providers: {
      twilioSms: twilioSmsReady,
      twilioWhatsapp: twilioWhatsappReady,
      metaWhatsapp: metaWhatsappReady,
    },
  };
}

function normalizePhone(phone: string): string {
  const digits = phone.replace(/[^\d+]/g, "");
  if (digits.startsWith("+")) return digits;
  // Default Brazil country code if 10 or 11 digits provided
  if (digits.length === 10 || digits.length === 11) {
    return `+55${digits}`;
  }
  return `+${digits}`;
}

export async function sendExternalMessage(params: {
  channel: "whatsapp" | "sms";
  to: string;
  body: string;
}): Promise<ExternalMessagingResult> {
  const to = normalizePhone(params.to);

  if (params.channel === "whatsapp") {
    const metaToken = process.env.WHATSAPP_CLOUD_TOKEN;
    const metaPhoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;

    if (metaToken && metaPhoneId) {
      try {
        const res = await fetch(
          `https://graph.facebook.com/v20.0/${metaPhoneId}/messages`,
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${metaToken}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              messaging_product: "whatsapp",
              to: to.replace("+", ""),
              type: "text",
              text: { body: params.body },
            }),
          }
        );

        if (res.ok) {
          return {
            channel: "whatsapp",
            delivered: true,
            provider: "meta-whatsapp",
            detail: "Enviado via Meta WhatsApp Cloud API",
          };
        }
        const errText = await res.text();
        return {
          channel: "whatsapp",
          delivered: false,
          provider: "meta-whatsapp",
          detail: `Erro Meta API: ${errText.slice(0, 180)}`,
        };
      } catch (err) {
        return {
          channel: "whatsapp",
          delivered: false,
          provider: "meta-whatsapp",
          detail: `Exceção Meta API: ${err instanceof Error ? err.message : "desconhecido"}`,
        };
      }
    }

    const sid = process.env.TWILIO_ACCOUNT_SID;
    const token = process.env.TWILIO_AUTH_TOKEN;
    const waFrom = process.env.TWILIO_WHATSAPP_FROM;

    if (sid && token && waFrom) {
      return sendViaTwilio({
        sid,
        token,
        from: waFrom.startsWith("whatsapp:") ? waFrom : `whatsapp:${waFrom}`,
        to: `whatsapp:${to}`,
        body: params.body,
        channel: "whatsapp",
      });
    }

    return {
      channel: "whatsapp",
      delivered: false,
      provider: "unconfigured",
      detail:
        "Integração WhatsApp aguardando credenciais (TWILIO_WHATSAPP_FROM ou WHATSAPP_CLOUD_TOKEN) no servidor.",
    };
  }

  // SMS
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const smsFrom = process.env.TWILIO_SMS_FROM;

  if (sid && token && smsFrom) {
    return sendViaTwilio({
      sid,
      token,
      from: smsFrom,
      to,
      body: params.body,
      channel: "sms",
    });
  }

  return {
    channel: "sms",
    delivered: false,
    provider: "unconfigured",
    detail:
      "Integração SMS aguardando credenciais (TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN e TWILIO_SMS_FROM) no servidor.",
  };
}

async function sendViaTwilio(params: {
  sid: string;
  token: string;
  from: string;
  to: string;
  body: string;
  channel: "whatsapp" | "sms";
}): Promise<ExternalMessagingResult> {
  try {
    const auth = Buffer.from(`${params.sid}:${params.token}`).toString("base64");
    const form = new URLSearchParams({
      From: params.from,
      To: params.to,
      Body: params.body,
    });
    const res = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${params.sid}/Messages.json`,
      {
        method: "POST",
        headers: {
          Authorization: `Basic ${auth}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: form.toString(),
      }
    );
    if (res.ok) {
      return {
        channel: params.channel,
        delivered: true,
        provider: "twilio",
        detail: `Enviado via Twilio (${params.channel})`,
      };
    }
    const errText = await res.text();
    return {
      channel: params.channel,
      delivered: false,
      provider: "twilio",
      detail: `Erro Twilio: ${errText.slice(0, 180)}`,
    };
  } catch (err) {
    return {
      channel: params.channel,
      delivered: false,
      provider: "twilio",
      detail: `Exceção Twilio: ${err instanceof Error ? err.message : "desconhecido"}`,
    };
  }
}
