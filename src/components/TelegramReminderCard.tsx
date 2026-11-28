"use client";

import { useEffect, useState } from "react";
import { Loader2, Send } from "lucide-react";

type ConnectionStatus = { configured: boolean; linked: boolean; demo: boolean };
const connectionPath = "/api/telegram/connection";

async function readConnection(signal?: AbortSignal): Promise<ConnectionStatus> {
  const response = await fetch(connectionPath, { signal, cache: "no-store" });
  if (!response.ok) throw new Error("Não foi possível consultar o Telegram.");
  return response.json();
}

export function TelegramReminderCard() {
  const [status, setStatus] = useState<ConnectionStatus | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    readConnection(controller.signal).then((connection) => {
      if (!controller.signal.aborted) setStatus(connection);
    }).catch(() => {
      if (!controller.signal.aborted) setFeedback("Não consegui consultar o Telegram. Tente verificar novamente.");
    });
    return () => controller.abort();
  }, []);

  async function act(action: "link" | "check" | "test" | "disconnect") {
    setPending(true);
    setFeedback(null);
    try {
      if (action === "check") {
        const current = await readConnection();
        setStatus(current);
        if (current.linked) {
          setLink(null);
          setFeedback("Telegram vinculado. Você já pode enviar um teste.");
        } else if (link && current.configured) {
          setFeedback("O vínculo ainda está pendente. Abra o bot pelo link e toque em Iniciar. Se o bot não responder, confira a configuração do webhook.");
        }
        return;
      }

      const response = await fetch(action === "test" ? "/api/telegram/test" : connectionPath, {
        method: action === "disconnect" ? "DELETE" : "POST",
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || "Não consegui concluir a ação no Telegram.");

      if (action === "link") {
        const url = new URL(result.url);
        if (url.origin !== "https://t.me") throw new Error("O link do Telegram é inválido.");
        setLink(url.href);
      } else if (action === "disconnect") {
        setLink(null);
        setStatus((current) => current ? { ...current, linked: false } : current);
        setFeedback("Telegram desvinculado. O Push e os outros canais não foram alterados.");
      } else {
        setFeedback("O Telegram aceitou a mensagem de teste. Confira o chat com o bot.");
      }
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : "Não consegui comunicar com o Telegram.");
    } finally {
      setPending(false);
    }
  }

  const buttonClass = "rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-60 dark:border-slate-700 dark:text-slate-200";
  return (
    <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900" aria-label="Lembretes pelo Telegram">
      <div className="flex items-start gap-3">
        <div className="rounded-xl bg-sky-50 p-2.5 text-sky-600 dark:bg-sky-950/60 dark:text-sky-400"><Send className="h-5 w-5" /></div>
        <div>
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">Lembretes pelo Telegram</h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Receba os próximos lembretes de compromissos e tarefas em um chat privado, sem depender do Push do navegador.</p>
        </div>
      </div>

      <div className="mt-3 space-y-2 text-xs text-slate-600 dark:text-slate-300">
        {status?.demo ? (
          <p>Use seu cadastro pessoal. A Conta Demo é compartilhada e não pode ser vinculada.</p>
        ) : status?.configured === false ? (
          <p>Aguardando a configuração do bot no servidor.</p>
        ) : status?.linked ? (
          <>
            <p className="font-semibold text-emerald-700 dark:text-emerald-400">Telegram vinculado</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={pending} className={buttonClass} onClick={() => act("test")}>Enviar teste pelo Telegram</button>
              <button type="button" disabled={pending} className={buttonClass} onClick={() => act("disconnect")}>Desvincular Telegram</button>
            </div>
            <p>Você também pode enviar <code>/stop</code> no bot para desligar os lembretes.</p>
          </>
        ) : status?.configured ? (
          <>
            {link && <p>Abra seu link e toque em <strong>Iniciar</strong> no Telegram. O link é de uso único e vale por 10 minutos. Não o compartilhe.</p>}
            <div className="flex flex-wrap gap-2">
              {link && <a href={link} target="_blank" rel="noopener noreferrer" className="rounded-xl bg-sky-600 px-3 py-2 font-semibold text-white">Abrir bot no Telegram</a>}
              <button type="button" disabled={pending} className={buttonClass} onClick={() => act("link")}>{link ? "Gerar novo link" : "Vincular Telegram"}</button>
              {link && <button type="button" disabled={pending} className={buttonClass} onClick={() => act("check")}>Verificar vínculo</button>}
            </div>
          </>
        ) : feedback ? (
          <button type="button" disabled={pending} className={buttonClass} onClick={() => act("check")}>Verificar novamente</button>
        ) : <p>Verificando configuração…</p>}
        {pending && <Loader2 aria-label="Processando" className="h-4 w-4 animate-spin" />}
        {feedback && <p role="status">{feedback}</p>}
      </div>
    </section>
  );
}
