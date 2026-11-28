"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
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
  onNavigateTab: (tab: ActiveTab, shoppingListId?: number) => void;
  onTurnsUpdated: (turns: ConversationTurn[]) => void;
}

type OrbState = "idle" | "starting" | "listening" | "processing" | "speaking" | "recovering";
type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

interface RecordingSession {
  stop: () => void;
  dispose: (abort: boolean) => void;
}

const AUDIO_RELEASE_MS = 300;
const RECORDING_IDLE_MS = 8_000;
const QUICK_PROMPTS = [
  "O que tenho para hoje?",
  "Agende uma reunião amanhã às 15 horas",
  "Coloque leite e pão na lista do supermercado",
  "Tarefa: pagar a conta de água amanhã",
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

  const recognitionRef = useRef<RecordingSession | null>(null);
  const playbackRef = useRef<{ utterance: SpeechSynthesisUtterance; timeout: number } | null>(null);
  const recoveryTimerRef = useRef<number | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const isCapturing = orbState === "starting" || orbState === "listening";
  const isWaiting = orbState === "processing" || orbState === "recovering";
  const isBusy = isCapturing || isWaiting;

  const clearPlayback = useCallback((cancel: boolean) => {
    const playback = playbackRef.current;
    if (!playback) return false;
    playbackRef.current = null;
    window.clearTimeout(playback.timeout);
    playback.utterance.onstart = null;
    playback.utterance.onend = null;
    playback.utterance.onerror = null;
    if (cancel) window.speechSynthesis.cancel();
    return true;
  }, []);

  useEffect(() => {
    return () => {
      const recording = recognitionRef.current;
      recognitionRef.current = null;
      recording?.dispose(true);
      if (recoveryTimerRef.current !== null) {
        window.clearTimeout(recoveryTimerRef.current);
        recoveryTimerRef.current = null;
      }
      clearPlayback(true);
    };
  }, [clearPlayback]);

  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [turns, orbState]);

  function afterAudioRelease(callback = () => setOrbState("idle")) {
    if (recoveryTimerRef.current !== null) window.clearTimeout(recoveryTimerRef.current);
    setOrbState("recovering");
    recoveryTimerRef.current = window.setTimeout(() => {
      recoveryTimerRef.current = null;
      callback();
    }, AUDIO_RELEASE_MS);
  }

  function speakText(text: string) {
    if (recognitionRef.current || recoveryTimerRef.current !== null) return;
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      setOrbState("idle");
      return;
    }
    try {
      clearPlayback(true);
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = "pt-BR";
      utterance.rate = 1.03;
      utterance.pitch = 1.0;

      const voices = window.speechSynthesis.getVoices();
      const ptVoice =
        voices.find((v) => v.lang.toLowerCase().startsWith("pt-br")) ||
        voices.find((v) => v.lang.toLowerCase().startsWith("pt"));
      if (ptVoice) utterance.voice = ptVoice;

      function finishPlayback(cancel: boolean) {
        if (playbackRef.current?.utterance !== utterance) return;
        clearPlayback(cancel);
        afterAudioRelease();
      }

      // Some browsers never start queued speech without another user gesture.
      const playback = { utterance, timeout: window.setTimeout(() => finishPlayback(true), 3_000) };
      playbackRef.current = playback;
      utterance.onstart = () => {
        if (playbackRef.current !== playback) return;
        window.clearTimeout(playback.timeout);
        playback.timeout = window.setTimeout(() => finishPlayback(true), 60_000);
      };
      utterance.onend = utterance.onerror = () => finishPlayback(false);
      setOrbState("speaking");
      window.speechSynthesis.speak(utterance);
    } catch {
      clearPlayback(true);
      setOrbState("idle");
    }
  }

  function keepDraft(text: string) {
    setInputText((current) => [current.trim(), text].filter(Boolean).join(" "));
  }

  async function sendCommand(text: string, mode: "voice" | "text") {
    const clean = text.trim();
    if (!clean || recognitionRef.current || recoveryTimerRef.current !== null || orbState === "processing") return;

    clearPlayback(true);
    setVoiceError(null);
    setOrbState("processing");
    let accepted = false;

    try {
      const res = await fetch("/api/assistant/message", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: clean, inputMode: mode }),
      });

      const data = await res.json();
      if (!res.ok) {
        if (mode === "voice") keepDraft(clean);
        setVoiceError(data.error || "Erro ao processar comando.");
        setOrbState("idle");
        return;
      }

      accepted = true;
      if (mode === "text") {
        setInputText((current) => (current.trim() === clean ? "" : current));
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
      if (!accepted && mode === "voice") keepDraft(clean);
      setVoiceError(
        accepted
          ? "O comando foi recebido, mas não consegui atualizar a tela."
          : "Não consegui enviar o comando. Confira a conexão e o texto antes de tentar de novo."
      );
      setOrbState("idle");
    }
  }

  function startListening() {
    if (typeof window === "undefined" || isWaiting || recoveryTimerRef.current !== null) return;
    if (clearPlayback(true)) {
      // This tap stops the reply; the next one starts the microphone after release.
      afterAudioRelease();
      return;
    }

    const active = recognitionRef.current;
    if (active) {
      active.stop();
      return;
    }

    const win = window as Window & {
      SpeechRecognition?: SpeechRecognitionConstructor;
      webkitSpeechRecognition?: SpeechRecognitionConstructor;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!SpeechRec) {
      setSpeechSupported(false);
      setVoiceError("O navegador não oferece reconhecimento de voz. Você pode ditar pelo microfone do teclado no campo de texto.");
      return;
    }
    if (!window.isSecureContext) {
      setVoiceError("O microfone exige uma página segura. Abra o app pelo link HTTPS.");
      return;
    }

    setVoiceError(null);
    setLiveTranscript("");
    // Start from the tap so the browser can request microphone access itself.
    beginRecording(SpeechRec);
  }

  function beginRecording(SpeechRec: SpeechRecognitionConstructor, retried = false) {
    let rec: SpeechRecognitionLike;
    try {
      rec = new SpeechRec();
    } catch {
      setVoiceError("Não consegui iniciar o microfone. Tente de novo ou use o microfone do teclado.");
      setOrbState("idle");
      return;
    }

    rec.lang = "pt-BR";
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    let finalTranscript = "";
    let hasInterim = false;
    let lastTranscript = "";
    let failure: string | null = null;
    let stopRequested = false;
    let timeout: number | undefined;

    function dispose(abort: boolean) {
      window.clearTimeout(timeout);
      rec.onstart = null;
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      if (abort) {
        try { rec.abort(); } catch { /* The browser already closed recognition. */ }
      }
    }

    function finishRecording(forceClose = false) {
      if (recognitionRef.current !== session) return;
      recognitionRef.current = null;
      dispose(forceClose);
      setLiveTranscript("");

      if (!failure && finalTranscript && !hasInterim) {
        void sendCommand(finalTranscript, "voice");
        return;
      }

      // WebKit can abort a new session while releasing its previous audio input.
      if (!lastTranscript && !retried && !stopRequested &&
          (failure === "aborted" || failure === "audio-capture") && !document.hidden) {
        afterAudioRelease(() => {
          if (document.hidden) setOrbState("idle");
          else beginRecording(SpeechRec, true);
        });
        return;
      }

      if (lastTranscript) {
        keepDraft(lastTranscript);
        setVoiceError(failure
          ? "A gravação foi interrompida. Revise o texto captado e toque em Enviar comando."
          : "Revise o texto captado e toque em Enviar comando.");
      } else if (failure === "not-allowed" && !retried) {
        setVoiceError("Permissão de microfone negada. Libere o microfone nas configurações deste site e tente novamente.");
      } else if (failure === "network" || failure === "service-not-allowed" || failure === "language-not-supported") {
        setVoiceError("O reconhecimento de voz do navegador está indisponível. Você pode ditar pelo microfone do teclado no campo de texto.");
      } else if (!stopRequested && (failure === "aborted" || failure === "audio-capture" || retried)) {
        setVoiceError("O navegador interrompeu o microfone. Toque para tentar novamente ou use o ditado do teclado.");
      } else {
        setVoiceError("Não consegui transcrever sua fala. Fale quando aparecer “Ouvindo” ou use o ditado do teclado.");
      }
      afterAudioRelease();
    }

    function armTimeout(ms: number, reason: string) {
      window.clearTimeout(timeout);
      timeout = window.setTimeout(() => {
        failure ??= reason;
        finishRecording(true);
      }, ms);
    }

    const session: RecordingSession = {
      stop() {
        if (stopRequested) return;
        stopRequested = true;
        armTimeout(1_500, "aborted");
        try {
          rec.stop();
        } catch {
          failure = "aborted";
          finishRecording(true);
        }
      },
      dispose,
    };

    rec.onstart = () => {
      if (recognitionRef.current !== session || stopRequested || failure) return;
      setOrbState("listening");
      armTimeout(RECORDING_IDLE_MS, "no-speech");
    };
    rec.onresult = ({ results }) => {
      if (recognitionRef.current !== session) return;
      const final: string[] = [];
      const interim: string[] = [];
      for (let i = 0; i < results.length; i++) {
        const text = results[i][0].transcript.trim();
        if (text) (results[i].isFinal ? final : interim).push(text);
      }
      finalTranscript = final.join(" ");
      hasInterim = interim.length > 0;
      const preview = [...final, ...interim].join(" ");
      if (preview) lastTranscript = preview;
      setLiveTranscript(lastTranscript);
      if (!stopRequested && !failure) {
        setOrbState("listening");
        armTimeout(finalTranscript && !hasInterim ? 2_000 : RECORDING_IDLE_MS, "no-speech");
      }
    };
    rec.onerror = ({ error }) => {
      if (recognitionRef.current !== session) return;
      failure = error;
      setOrbState("recovering");
      // Wait for the native end event before letting the user or retry reopen audio.
      armTimeout(700, "aborted");
    };
    rec.onend = () => finishRecording();

    recognitionRef.current = session;
    setOrbState("starting");
    armTimeout(12_000, "no-speech");
    try {
      rec.start();
    } catch (error) {
      failure = error instanceof DOMException && error.name === "NotAllowedError" ? "not-allowed" : "aborted";
      finishRecording(true);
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

  const statusText = {
    idle: `Pronta para ajudar, ${firstName}`,
    starting: "Preparando o microfone...",
    listening: "Ouvindo, pode falar...",
    processing: "Interpretando comando...",
    speaking: "Respondendo em voz...",
    recovering: "Liberando o áudio...",
  }[orbState];

  const tabButtonLabel = (tab?: ActiveTab, listId?: number) => {
    if (tab === "agenda") return "Abrir Agenda";
    if (tab === "compras") return listId ? "Abrir lista" : "Ver Supermercado";
    if (tab === "tarefas") return "Ver Tarefas";
    return null;
  };

  return (
    <section className="relative overflow-hidden rounded-3xl border border-slate-200/90 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900">
      {/* Top gradient subtle accent bar */}
      <div className="h-1.5 w-full bg-gradient-to-r from-blue-600 via-indigo-500 to-violet-600" />

      <div className="grid grid-cols-1 gap-6 p-5 sm:p-6 lg:grid-cols-12 lg:gap-8">
        {/* Left: Central Voice Orb Control */}
        <div className="flex min-w-0 flex-col items-center justify-center rounded-2xl bg-slate-50/80 px-4 py-6 text-center dark:bg-slate-950/60 lg:col-span-5">
          {/* Status Pill */}
          <div
            role="status"
            className={`mb-5 inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              isCapturing
                ? "bg-red-50 text-red-600 ring-1 ring-red-200 dark:bg-red-950/60 dark:text-red-300 dark:ring-red-800/60"
                : isWaiting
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

            {(isWaiting || orbState === "starting") && (
              <span className="absolute inset-3 animate-spin rounded-full border-2 border-transparent border-t-violet-500 border-r-blue-500" />
            )}

            <button
              type="button"
              onClick={startListening}
              aria-label={
                isCapturing
                  ? "Parar gravação de voz"
                  : orbState === "speaking"
                  ? "Parar resposta em voz"
                  : "Falar com o assistente"
              }
              disabled={isWaiting}
              className={`relative z-10 flex h-32 w-32 flex-col items-center justify-center rounded-full text-white transition-all duration-300 focus:outline-none focus:ring-4 focus:ring-blue-500/30 ${
                orbState === "listening"
                  ? "scale-105 bg-gradient-to-br from-rose-500 via-violet-600 to-blue-600 shadow-2xl shadow-violet-600/40"
                  : isWaiting || orbState === "starting"
                  ? "cursor-wait bg-gradient-to-br from-indigo-600 to-violet-700 opacity-90"
                  : orbState === "speaking"
                  ? "bg-gradient-to-br from-blue-600 to-emerald-500 shadow-xl shadow-blue-500/30"
                  : "animate-orb-breathe bg-gradient-to-br from-blue-600 via-indigo-600 to-violet-600 hover:scale-105 active:scale-95"
              }`}
            >
              {isWaiting || orbState === "starting" ? (
                <Loader2 className="h-10 w-10 animate-spin" />
              ) : orbState === "speaking" ? (
                <>
                  <VolumeX className="h-9 w-9" />
                  <span className="mt-1.5 text-[11px] font-semibold">Parar resposta</span>
                </>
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
              <div className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                <p role="status">{voiceError}</p>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => inputRef.current?.focus()}
                  className="mt-2 rounded font-semibold underline underline-offset-2 disabled:opacity-50"
                >
                  Ditar pelo teclado
                </button>
              </div>
            ) : (
              <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                {orbState === "speaking"
                  ? "Espere a resposta terminar ou toque em Parar resposta."
                  : "Toque no microfone, espere aparecer “Ouvindo” e fale seu comando."}
              </p>
            )}
          </div>

          {/* Voice TTS Toggle */}
          <div className="mt-4 flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const next = !ttsEnabled;
                if (!next && clearPlayback(true)) afterAudioRelease();
                onToggleTts(next);
              }}
              disabled={orbState === "processing"}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition disabled:opacity-50 ${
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
        <div className="flex min-w-0 flex-col justify-between lg:col-span-7">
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
                const listId = turn.actionSummary?.details?.listId;
                const navListId = navTab === "compras" && typeof listId === "number" ? listId : undefined;
                const navLabel = tabButtonLabel(navTab, navListId);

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
                                onClick={() => onNavigateTab(navTab, navListId)}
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
                              disabled={isBusy}
                              className="rounded p-0.5 text-slate-400 transition hover:text-blue-600 disabled:opacity-50 dark:hover:text-blue-400"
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
                disabled={isBusy}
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
              ref={inputRef}
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              aria-label="Comando para o assistente"
              placeholder='Digite ou dite (ex.: "Agende uma reunião amanhã às 9h")...'
              className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-sm text-slate-900 outline-none transition focus:border-blue-500 focus:bg-white focus:ring-4 focus:ring-blue-500/10 dark:border-slate-700 dark:bg-slate-800/70 dark:text-white dark:focus:bg-slate-800"
            />
            <button
              type="submit"
              disabled={!inputText.trim() || isBusy}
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
