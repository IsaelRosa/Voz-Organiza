"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Mic,
  MicOff,
  Send,
  Volume2,
  VolumeX,
  Sparkles,
  Trash2,
  ArrowUpRight,
  Loader2,
  Radio,
} from "lucide-react";
import type { ActiveTab, ConversationTurn } from "@/types/app";

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      0: { transcript: string };
    };
  };
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

interface VoiceOrbAssistantProps {
  userName: string;
  ttsEnabled: boolean;
  onToggleTts: (next: boolean) => void;
  turns: ConversationTurn[];
  onDataMutated: () => Promise<void> | void;
  onNavigateTab: (tab: ActiveTab) => void;
  onTurnsUpdated: (turns: ConversationTurn[]) => void;
}

type OrbState = "idle" | "listening" | "processing" | "speaking";

const QUICK_PROMPTS = [
  "O que tenho para hoje?",
  "Agende uma reunião amanhã às 15 horas",
  "Adicione leite, café e arroz à lista do supermercado",
  "Me lembre de pagar a conta de água amanhã",
  "O que preciso comprar?",
];

export function VoiceOrbAssistant({
  userName,
  ttsEnabled,
  onToggleTts,
  turns,
  onDataMutated,
  onNavigateTab,
  onTurnsUpdated,
}: VoiceOrbAssistantProps) {
  const [orbState, setOrbState] = useState<OrbState>("idle");
  const [inputText, setInputText] = useState("");
  const [liveTranscript, setLiveTranscript] = useState("");
  const [speechSupported, setSpeechSupported] = useState(true);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const transcriptBufferRef = useRef("");
  const chatScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    if (!win.SpeechRecognition && !win.webkitSpeechRecognition) {
      setSpeechSupported(false);
    }
    return () => {
      try {
        recognitionRef.current?.abort();
      } catch {
        // ignore
      }
      if ("speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [turns, orbState]);

  function speakText(text: string) {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = "pt-BR";
      utterance.rate = 1.03;
      utterance.pitch = 1.0;

      const voices = window.speechSynthesis.getVoices();
      const ptVoice =
        voices.find((v) => v.lang.toLowerCase().startsWith("pt-br")) ||
        voices.find((v) => v.lang.toLowerCase().startsWith("pt"));
      if (ptVoice) utterance.voice = ptVoice;

      utterance.onstart = () => setOrbState("speaking");
      utterance.onend = () => setOrbState("idle");
      utterance.onerror = () => setOrbState("idle");
      window.speechSynthesis.speak(utterance);
    } catch {
      setOrbState("idle");
    }
  }

  async function sendCommand(text: string, mode: "voice" | "text") {
    const clean = text.trim();
    if (!clean) return;

    setVoiceError(null);
    setOrbState("processing");
    if (mode === "text") setInputText("");

    try {
      const res = await fetch("/api/assistant/message", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: clean, inputMode: mode }),
      });

      const data = await res.json();
      if (!res.ok) {
        setVoiceError(data.error || "Erro ao processar comando.");
        setOrbState("idle");
        return;
      }

      if (Array.isArray(data.turns)) {
        onTurnsUpdated(data.turns);
      }

      await onDataMutated();

      if (ttsEnabled && data.reply) {
        speakText(data.reply);
      } else {
        setOrbState("idle");
      }
    } catch {
      setVoiceError("Erro de conexão com o assistente.");
      setOrbState("idle");
    }
  }

  async function startListening() {
    setVoiceError(null);
    if (typeof window === "undefined") return;

    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!SpeechRec) {
      setSpeechSupported(false);
      setVoiceError(
        "Seu navegador não suporta reconhecimento de voz nativo. Use o campo de texto abaixo ou o Chrome/Edge/Safari."
      );
      return;
    }

    if (orbState === "listening") {
      try {
        recognitionRef.current?.stop();
      } catch {
        setOrbState("idle");
      }
      return;
    }

    if (!window.isSecureContext) {
      setVoiceError(
        "O microfone exige uma página segura. Use localhost ou HTTPS para falar com o assistente."
      );
      return;
    }

    try {
      const permissionStream = await navigator.mediaDevices?.getUserMedia({
        audio: true,
      });
      if (!permissionStream) {
        setVoiceError("Este navegador não permite acessar o microfone.");
        return;
      }
      permissionStream.getTracks().forEach((track) => track.stop());
    } catch (error) {
      const permissionError = error as DOMException;
      if (permissionError.name === "NotAllowedError") {
        setVoiceError(
          "Permissão de microfone negada. Clique no ícone de cadeado ao lado do endereço e libere o microfone."
        );
      } else if (permissionError.name === "NotFoundError") {
        setVoiceError("Nenhum microfone foi encontrado neste dispositivo.");
      } else if (permissionError.name === "NotReadableError") {
        setVoiceError("O microfone está sendo usado por outro aplicativo. Feche-o e tente novamente.");
      } else {
        setVoiceError("Não foi possível acessar o microfone. Verifique as configurações do dispositivo.");
      }
      setOrbState("idle");
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = "pt-BR";
      rec.continuous = false;
      rec.interimResults = true;
      rec.maxAlternatives = 1;
      transcriptBufferRef.current = "";
      setLiveTranscript("");

      rec.onstart = () => {
        setOrbState("listening");
      };

      rec.onresult = (event: SpeechRecognitionEventLike) => {
        let interim = "";
        let finalStr = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const t = event.results[i][0].transcript;
          if (event.results[i].isFinal) {
            finalStr += t + " ";
          } else {
            interim += t;
          }
        }
        if (finalStr.trim()) {
          transcriptBufferRef.current = (
            transcriptBufferRef.current +
            " " +
            finalStr
          ).trim();
        }
        const preview = (transcriptBufferRef.current + " " + interim).trim();
        setLiveTranscript(preview);
      };

      rec.onerror = (event: { error: string }) => {
        if (event.error === "not-allowed" || event.error === "service-not-allowed") {
          setVoiceError(
            "Permissão de microfone negada. Clique no ícone de cadeado ao lado do endereço e libere o microfone."
          );
        } else if (event.error === "no-speech") {
          setVoiceError("Não ouvi nenhuma fala. Toque no microfone e tente novamente.");
        } else if (event.error === "audio-capture") {
          setVoiceError("Não foi possível acessar o microfone. Verifique se ele está conectado e habilitado.");
        } else if (event.error === "network") {
          setVoiceError("O serviço de voz deste navegador está indisponível no momento. Use o campo de texto ou tente abrir o app no Chrome/Edge.");
        } else if (event.error !== "aborted") {
          setVoiceError(`Não foi possível captar sua voz (${event.error}). Tente novamente.`);
        }
        setOrbState("idle");
        setLiveTranscript("");
      };

      rec.onend = () => {
        const captured = transcriptBufferRef.current.trim();
        setLiveTranscript("");
        if (captured) {
          sendCommand(captured, "voice");
        } else {
          setOrbState((prev) => (prev === "listening" ? "idle" : prev));
        }
      };

      recognitionRef.current = rec;
      rec.start();
    } catch {
      setVoiceError("Erro ao iniciar o microfone.");
      setOrbState("idle");
    }
  }

  async function handleClearConversation() {
    try {
      const res = await fetch("/api/assistant/message", { method: "DELETE" });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.turns)) {
          onTurnsUpdated(data.turns);
        }
      }
    } catch {
      // ignore
    }
  }

  const firstName = userName.split(" ")[0];

  const statusText =
    orbState === "listening"
      ? "Ouvindo você falar..."
      : orbState === "processing"
      ? "Interpretando comando..."
      : orbState === "speaking"
      ? "Respondendo em voz..."
      : `Pronta para ajudar, ${firstName}`;

  const tabButtonLabel = (tab?: ActiveTab) => {
    if (tab === "agenda") return "Abrir Agenda";
    if (tab === "compras") return "Ver Supermercado";
    if (tab === "tarefas") return "Ver Tarefas";
    return null;
  };

  return (
    <section className="relative overflow-hidden rounded-3xl border border-slate-200/90 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
      {/* Top gradient subtle accent bar */}
      <div className="h-1.5 w-full bg-gradient-to-r from-blue-600 via-indigo-500 to-violet-600" />

      <div className="grid gap-6 p-5 sm:p-6 lg:grid-cols-12 lg:gap-8">
        {/* Left: Central Voice Orb Control */}
        <div className="flex flex-col items-center justify-center rounded-2xl bg-slate-50/80 px-4 py-6 text-center dark:bg-slate-950/60 lg:col-span-5">
          {/* Status Pill */}
          <div
            className={`mb-5 inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              orbState === "listening"
                ? "bg-red-50 text-red-600 ring-1 ring-red-200 dark:bg-red-950/60 dark:text-red-300 dark:ring-red-800/60"
                : orbState === "processing"
                ? "bg-violet-50 text-violet-700 ring-1 ring-violet-200 dark:bg-violet-950/60 dark:text-violet-300 dark:ring-violet-800/60"
                : orbState === "speaking"
                ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-800/60"
                : "bg-blue-50 text-blue-700 ring-1 ring-blue-200/80 dark:bg-blue-950/50 dark:text-blue-300 dark:ring-blue-800/60"
            }`}
          >
            <Radio
              className={`h-3.5 w-3.5 ${
                orbState !== "idle" ? "animate-pulse" : ""
              }`}
            />
            {statusText}
          </div>

          {/* Central Microphone Orb */}
          <div className="relative flex h-44 w-44 items-center justify-center">
            {orbState === "listening" && (
              <>
                <span className="animate-orb-ring absolute inset-2 rounded-full border-2 border-blue-500/50 bg-blue-500/10" />
                <span className="animate-orb-ring-delay absolute inset-2 rounded-full border-2 border-violet-500/40 bg-violet-500/10" />
              </>
            )}

            {orbState === "processing" && (
              <span className="absolute inset-3 animate-spin rounded-full border-2 border-transparent border-t-violet-500 border-r-blue-500" />
            )}

            <button
              type="button"
              onClick={startListening}
              aria-label={
                orbState === "listening"
                  ? "Parar gravação de voz"
                  : "Falar com o assistente"
              }
              disabled={orbState === "processing"}
              className={`relative z-10 flex h-32 w-32 flex-col items-center justify-center rounded-full text-white transition-all duration-300 focus:outline-none focus:ring-4 focus:ring-blue-500/30 ${
                orbState === "listening"
                  ? "scale-105 bg-gradient-to-br from-rose-500 via-violet-600 to-blue-600 shadow-2xl shadow-violet-600/40"
                  : orbState === "processing"
                  ? "cursor-wait bg-gradient-to-br from-indigo-600 to-violet-700 opacity-90"
                  : orbState === "speaking"
                  ? "bg-gradient-to-br from-blue-600 to-emerald-500 shadow-xl shadow-blue-500/30"
                  : "animate-orb-breathe bg-gradient-to-br from-blue-600 via-indigo-600 to-violet-600 hover:scale-105 active:scale-95"
              }`}
            >
              {orbState === "processing" ? (
                <Loader2 className="h-10 w-10 animate-spin" />
              ) : orbState === "listening" ? (
                <div className="flex flex-col items-center gap-1.5">
                  <div className="flex h-7 items-center gap-1">
                    <span className="animate-wave-bar h-6 w-1 rounded-full bg-white" />
                    <span
                      className="animate-wave-bar h-7 w-1 rounded-full bg-white"
                      style={{ animationDelay: "0.15s" }}
                    />
                    <span
                      className="animate-wave-bar h-5 w-1 rounded-full bg-white"
                      style={{ animationDelay: "0.3s" }}
                    />
                    <span
                      className="animate-wave-bar h-7 w-1 rounded-full bg-white"
                      style={{ animationDelay: "0.45s" }}
                    />
                    <span
                      className="animate-wave-bar h-5 w-1 rounded-full bg-white"
                      style={{ animationDelay: "0.6s" }}
                    />
                  </div>
                  <span className="text-[11px] font-semibold uppercase tracking-wider">
                    Parar
                  </span>
                </div>
              ) : speechSupported ? (
                <>
                  <Mic className="h-10 w-10" />
                  <span className="mt-1.5 text-[11px] font-semibold tracking-wide opacity-90">
                    Falar agora
                  </span>
                </>
              ) : (
                <>
                  <MicOff className="h-9 w-9 opacity-80" />
                  <span className="mt-1 text-[11px] font-medium">
                    Modo Texto
                  </span>
                </>
              )}
            </button>
          </div>

          {/* Live Transcript or Helpful Caption */}
          <div className="mt-3 min-h-[2.75rem] max-w-xs">
            {liveTranscript ? (
              <p className="rounded-xl bg-white px-3.5 py-2 text-sm font-medium text-slate-800 shadow-sm ring-1 ring-blue-200 dark:bg-slate-900 dark:text-slate-100 dark:ring-blue-900">
                &ldquo;{liveTranscript}&rdquo;
              </p>
            ) : voiceError ? (
              <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                {voiceError}
              </p>
            ) : (
              <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                Toque no microfone e fale naturalmente, como com uma secretária
                pessoal.
              </p>
            )}
          </div>

          {/* Voice TTS Toggle */}
          <div className="mt-4 flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const next = !ttsEnabled;
                if (!next && "speechSynthesis" in window) {
                  window.speechSynthesis.cancel();
                }
                onToggleTts(next);
              }}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                ttsEnabled
                  ? "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800/60 dark:bg-blue-950/50 dark:text-blue-300"
                  : "border-slate-200 bg-white text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400"
              }`}
            >
              {ttsEnabled ? (
                <Volume2 className="h-3.5 w-3.5" />
              ) : (
                <VolumeX className="h-3.5 w-3.5" />
              )}
              {ttsEnabled ? "Resposta em voz ativa" : "Resposta silenciosa"}
            </button>
          </div>
        </div>

        {/* Right: Conversational Thread & Natural Input */}
        <div className="flex flex-col justify-between lg:col-span-7">
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 to-violet-600 text-white">
                <Sparkles className="h-4 w-4" />
              </div>
              <div>
                <h2 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                  Assistente Conversacional
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Histórico persistente com memória de contexto
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleClearConversation}
              title="Reiniciar conversa"
              className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-500 transition hover:bg-slate-100 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Limpar</span>
            </button>
          </div>

          {/* Chat Feed */}
          <div
            ref={chatScrollRef}
            className="h-64 space-y-3 overflow-y-auto rounded-2xl border border-slate-100 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/50 sm:h-72"
          >
            {turns.length === 0 ? (
              <div className="flex h-full items-center justify-center text-center text-xs text-slate-400">
                Envie uma mensagem ou toque no microfone para começar.
              </div>
            ) : (
              turns.map((turn) => {
                const isUser = turn.role === "user";
                const navTab = turn.actionSummary?.navigateTab;
                const navLabel = tabButtonLabel(navTab);

                return (
                  <div
                    key={turn.id}
                    className={`flex ${isUser ? "justify-end" : "justify-start"}`}
                  >
                    <div
                      className={`max-w-[88%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed shadow-sm ${
                        isUser
                          ? "rounded-br-md bg-gradient-to-r from-blue-600 to-indigo-600 text-white"
                          : "rounded-bl-md border border-slate-200/80 bg-white text-slate-800 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100"
                      }`}
                    >
                      <div className="whitespace-pre-line">{turn.content}</div>

                      <div
                        className={`mt-1.5 flex items-center justify-between gap-3 text-[10px] ${
                          isUser
                            ? "text-blue-100"
                            : "text-slate-400 dark:text-slate-500"
                        }`}
                      >
                        <span className="inline-flex items-center gap-1">
                          {isUser && turn.inputMode === "voice" && (
                            <Mic className="h-2.5 w-2.5" />
                          )}
                          {new Date(turn.createdAt).toLocaleTimeString("pt-BR", {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>

                        {!isUser && (
                          <div className="flex items-center gap-2">
                            {navTab && navLabel && (
                              <button
                                type="button"
                                onClick={() => onNavigateTab(navTab)}
                                className="inline-flex items-center gap-0.5 rounded-md bg-blue-50 px-1.5 py-0.5 font-semibold text-blue-600 transition hover:bg-blue-100 dark:bg-blue-950/60 dark:text-blue-400"
                              >
                                {navLabel}
                                <ArrowUpRight className="h-2.5 w-2.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => speakText(turn.content)}
                              title="Ouvir resposta"
                              className="rounded p-0.5 text-slate-400 transition hover:text-blue-600 dark:hover:text-blue-400"
                            >
                              <Volume2 className="h-3 w-3" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Quick Suggestion Chips */}
          <div className="mt-3 flex gap-1.5 overflow-x-auto pb-1">
            {QUICK_PROMPTS.map((prompt) => (
              <button
                key={prompt}
                type="button"
                disabled={orbState === "processing"}
                onClick={() => sendCommand(prompt, "text")}
                className="shrink-0 rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-600 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:border-blue-700 dark:hover:bg-blue-950/50 dark:hover:text-blue-300"
              >
                {prompt}
              </button>
            ))}
          </div>

          {/* Natural Text Command Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendCommand(inputText, "text");
            }}
            className="mt-2.5 flex items-center gap-2"
          >
            <input
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder='Digite naturalmente (ex.: "Agende uma reunião amanhã às 9h")...'
              className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm text-slate-900 outline-none transition focus:border-blue-500 focus:bg-white focus:ring-4 focus:ring-blue-500/10 dark:border-slate-700 dark:bg-slate-800/70 dark:text-white dark:focus:bg-slate-800"
            />
            <button
              type="submit"
              disabled={!inputText.trim() || orbState === "processing"}
              className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 text-white shadow-sm transition hover:brightness-105 disabled:opacity-40"
              aria-label="Enviar comando"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </div>
      </div>
    </section>
  );
}
