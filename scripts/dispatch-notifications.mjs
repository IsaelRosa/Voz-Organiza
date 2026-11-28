const appUrl = process.env.APP_URL?.trim();
const secret = process.env.CRON_SECRET?.trim();

async function dispatch() {
  if (!appUrl || !secret) throw new Error("Configure APP_URL e CRON_SECRET no ambiente do agendador.");
  const endpoint = new URL("/api/cron/notifications", appUrl);
  const local = endpoint.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(endpoint.hostname);
  if ((endpoint.protocol !== "https:" && !local) || endpoint.username || endpoint.password) {
    throw new Error("APP_URL deve ser o endereço HTTPS do app, sem usuário ou senha.");
  }

  const response = await fetch(endpoint, {
    method: "POST",
    headers: { Authorization: `Bearer ${secret}` },
    redirect: "error",
    signal: AbortSignal.timeout(115_000),
  });
  if (!response.ok) throw new Error(`Agendador respondeu HTTP ${response.status}.`);
  const result = await response.json();
  if (result.ok !== true || !Number.isInteger(result.dispatchedCount)) {
    throw new Error("Resposta inválida do agendador.");
  }
  console.log(`Avisos processados: ${result.dispatchedCount}`);
}

try {
  await dispatch();
} catch (error) {
  console.error(error instanceof Error ? error.message : "Falha ao executar o agendador.");
  process.exitCode = 1;
}
