"use client";

import React, { useEffect, useState, useSyncExternalStore } from "react";
import {
  BellRing,
  Smartphone,
  MessageSquare,
  Download,
  Moon,
  Sun,
  Volume2,
  CheckCircle2,
  Send,
  ShieldCheck,
  Clock,
  Info,
  Loader2,
} from "lucide-react";
import { TelegramReminderCard } from "@/components/TelegramReminderCard";
import type {
  AppUser,
  NotificationItem,
  ServerCapabilities,
} from "@/types/app";

interface SettingsNotificationsModuleProps {
  user: AppUser;
  capabilities: ServerCapabilities | null;
  sentNotifications: NotificationItem[];
  scheduledNotifications: NotificationItem[];
  pushDeviceCount: number;
  canInstallPwa: boolean;
  onInstallPwa: () => void;
  onProfileUpdated: () => Promise<void>;
  onRefreshNotifications: () => Promise<void>;
}

const REMINDER_OPTIONS = [
  { minutes: 1440, label: "1 dia antes" },
  { minutes: 120, label: "2 horas antes" },
  { minutes: 60, label: "1 hora antes" },
  { minutes: 30, label: "30 minutos antes" },
  { minutes: 15, label: "15 minutos antes" },
  { minutes: 0, label: "No horário exato" },
];

function urlBase64ToUint8Array(base64String: string) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

type PushStatus = NotificationPermission | "checking" | "install-required" | "insecure" | "unsupported";

function readPushStatus(): PushStatus {
  if (typeof window === "undefined") return "checking";
  if (!window.isSecureContext) return "insecure";
  const appleMobile = /iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const standalone = (navigator as Navigator & { standalone?: boolean }).standalone ||
    window.matchMedia("(display-mode: standalone)").matches;
  if (appleMobile && !standalone) return "install-required";
  if (!("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) {
    return "unsupported";
  }
  return Notification.permission;
}

function subscribePushStatus(listener: () => void) {
  window.addEventListener("focus", listener);
  document.addEventListener("visibilitychange", listener);
  const mode = window.matchMedia("(display-mode: standalone)");
  mode.addEventListener("change", listener);
  return () => {
    window.removeEventListener("focus", listener);
    document.removeEventListener("visibilitychange", listener);
    mode.removeEventListener("change", listener);
  };
}

function initialPushStatus(): PushStatus {
  return "checking";
}

export function SettingsNotificationsModule({
  user,
  capabilities,
  sentNotifications,
  scheduledNotifications,
  pushDeviceCount,
  canInstallPwa,
  onInstallPwa,
  onProfileUpdated,
  onRefreshNotifications,
}: SettingsNotificationsModuleProps) {
  const [name, setName] = useState(user.name);
  const [phoneNumber, setPhoneNumber] = useState(user.phoneNumber || "");
  const [whatsappOptIn, setWhatsappOptIn] = useState(user.whatsappOptIn);
  const [smsOptIn, setSmsOptIn] = useState(user.smsOptIn);
  const [offsets, setOffsets] = useState<number[]>(
    user.defaultReminderOffsets || [1440, 60, 15]
  );
  const [theme, setTheme] = useState<"light" | "dark">(user.themePreference);
  const [ttsEnabled, setTtsEnabled] = useState(user.ttsEnabled);

  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);

  const permStatus = useSyncExternalStore(subscribePushStatus, readPushStatus, initialPushStatus);
  const [pushSetup, setPushSetup] = useState<{
    registration: ServiceWorkerRegistration;
    publicKey: Uint8Array<ArrayBuffer>;
    subscription: PushSubscription | null;
  } | null>(null);
  const [pushFeedback, setPushFeedback] = useState<string | null>(null);
  const [pushBusy, setPushBusy] = useState(false);
  const [testBusy, setTestBusy] = useState(false);
  const canConfigurePush = permStatus === "default" || permStatus === "granted";

  useEffect(() => {
    if (!canConfigurePush) return;
    const controller = new AbortController();
    async function prepare() {
      try {
        const [registration, keyRes] = await Promise.all([
          navigator.serviceWorker.register("/sw.js").then(() => navigator.serviceWorker.ready),
          fetch("/api/push/vapid-key", { signal: controller.signal }),
        ]);
        const keyData = await keyRes.json();
        if (!keyRes.ok || typeof keyData.publicKey !== "string") throw new Error("Push key unavailable");
        const subscription = await registration.pushManager.getSubscription();
        if (!controller.signal.aborted) {
          setPushSetup({ registration, publicKey: urlBase64ToUint8Array(keyData.publicKey), subscription });
        }
      } catch {
        if (!controller.signal.aborted) {
          setPushFeedback("Não foi possível preparar o Push. Reabra o aplicativo e tente novamente.");
        }
      }
    }
    void prepare();
    return () => controller.abort();
  }, [canConfigurePush]);

  async function handleEnablePush() {
    if (!canConfigurePush || !pushSetup) return;
    setPushFeedback(null);
    setPushBusy(true);
    try {
      // Safari needs the subscription request to start directly from the user's tap.
      const sub = pushSetup.subscription ?? await pushSetup.registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: pushSetup.publicKey,
      });
      setPushSetup({ ...pushSetup, subscription: sub });
      const subJson = sub.toJSON();
      const saveRes = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          endpoint: subJson.endpoint,
          keys: subJson.keys,
        }),
      });

      if (!saveRes.ok) {
        setPushFeedback("Falha ao registrar dispositivo no servidor.");
        return;
      }

      setPushFeedback("Push ativado neste dispositivo. Envie uma notificação de teste para conferir.");
      await onRefreshNotifications();
    } catch {
      setPushFeedback(readPushStatus() === "denied"
        ? "Permissão negada. Autorize as notificações do Voz & Organiza nos ajustes do aparelho."
        : "Não foi possível ativar o Push. Verifique a permissão de notificações e tente novamente.");
    } finally {
      setPushBusy(false);
    }
  }

  async function handleSendTestNotification() {
    setTestBusy(true);
    setPushFeedback(null);
    try {
      const res = await fetch("/api/notifications/test", { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        setPushFeedback("Não foi possível enviar o teste de Push.");
        return;
      }
      setPushFeedback(data.pushResult?.sentCount > 0
        ? "O serviço Push aceitou o teste. Confira a central de notificações do aparelho."
        : `O teste só ficou no histórico do app. ${data.pushResult?.logs || "Ative o Push neste dispositivo."}`);
      await onRefreshNotifications();
    } catch {
      setPushFeedback("Não consegui comunicar com o servidor para testar o Push.");
    } finally {
      setTestBusy(false);
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSaveMessage(null);
    try {
      const res = await fetch("/api/auth/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          phoneNumber: phoneNumber.trim() || null,
          whatsappOptIn,
          smsOptIn,
          defaultReminderOffsets: offsets.length > 0 ? offsets : [60, 15],
          themePreference: theme,
          ttsEnabled,
        }),
      });
      if (res.ok) {
        setSaveMessage("Preferências salvas no banco de dados!");
        await onProfileUpdated();
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white sm:text-2xl">
          Notificações, PWA e Configurações
        </h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Gerencie avisos Push no celular, lembretes personalizados, tema e
          integrações externas.
        </p>
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Left: Web Push + PWA + Preferences Form */}
        <div className="space-y-5 lg:col-span-7">
          {/* Web Push Card */}
          <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400">
                  <BellRing className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                    Notificações Push no Celular e Navegador
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Os avisos do sino ficam no app. Para receber alertas com o aplicativo fechado, ative o Push neste aparelho.
                  </p>
                </div>
              </div>
              <span
                className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                  permStatus === "granted" && pushDeviceCount > 0
                    ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300"
                    : "bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300"
                }`}
              >
                {permStatus === "install-required"
                  ? "Instalação necessária"
                  : permStatus === "denied"
                  ? "Bloqueado"
                  : permStatus === "granted" && pushDeviceCount > 0
                  ? `${pushDeviceCount} inscrição(ões) na conta`
                  : "Ativação pendente"}
              </span>
            </div>

            {permStatus === "install-required" ? (
              <p className="mt-3 rounded-xl bg-blue-50 p-3 text-xs text-blue-800 dark:bg-blue-950/50 dark:text-blue-300">
                No iPhone ou iPad, use iOS/iPadOS 16.4 ou posterior. No Safari, toque em <strong>Compartilhar → Adicionar à Tela de Início</strong>. Depois, abra pelo ícone e volte aqui para ativar o Push.
              </p>
            ) : permStatus === "denied" ? (
              <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">Autorize as notificações do aplicativo nos ajustes do aparelho.</p>
            ) : permStatus === "insecure" || permStatus === "unsupported" ? (
              <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">O Push precisa de um endereço HTTPS e de um navegador compatível.</p>
            ) : null}

            <div className="mt-4 flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={handleEnablePush}
                disabled={pushBusy || !canConfigurePush || !pushSetup}
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:brightness-105 disabled:opacity-60"
              >
                {pushBusy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Smartphone className="h-4 w-4" />
                )}
                Ativar Push neste Dispositivo
              </button>

              <button
                type="button"
                onClick={handleSendTestNotification}
                disabled={testBusy || permStatus !== "granted" || pushDeviceCount === 0}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                {testBusy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4 text-blue-600" />
                )}
                Enviar Notificação de Teste
              </button>
            </div>

            {pushFeedback && (
              <div className="mt-3 rounded-xl border border-blue-200 bg-blue-50/70 px-3.5 py-2.5 text-xs text-blue-800 dark:border-blue-800/60 dark:bg-blue-950/40 dark:text-blue-300">
                {pushFeedback}
              </div>
            )}
          </div>

          <TelegramReminderCard />

          {/* Preferences Form */}
          <form
            onSubmit={handleSaveSettings}
            className="space-y-5 rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
          >
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Preferências Pessoais e Horários de Aviso
            </h3>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Seu nome
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Aparência e Voz
                </label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setTheme(theme === "light" ? "dark" : "light")}
                    className="flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    {theme === "light" ? (
                      <>
                        <Sun className="h-4 w-4 text-amber-500" /> Tema Claro
                      </>
                    ) : (
                      <>
                        <Moon className="h-4 w-4 text-violet-400" /> Tema Escuro
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setTtsEnabled(!ttsEnabled)}
                    className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl border px-3 py-2.5 text-xs font-semibold ${
                      ttsEnabled
                        ? "border-blue-300 bg-blue-50 text-blue-700 dark:border-blue-700 dark:bg-blue-950/40 dark:text-blue-300"
                        : "border-slate-200 bg-slate-50 text-slate-500 dark:border-slate-700 dark:bg-slate-800"
                    }`}
                  >
                    <Volume2 className="h-4 w-4" />
                    {ttsEnabled ? "Voz Ligada" : "Voz Mudo"}
                  </button>
                </div>
              </div>
            </div>

            <div>
              <label className="mb-2 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                Antecedência padrão dos lembretes de compromissos
              </label>
              <div className="flex flex-wrap gap-2">
                {REMINDER_OPTIONS.map((opt) => {
                  const active = offsets.includes(opt.minutes);
                  return (
                    <button
                      key={opt.minutes}
                      type="button"
                      onClick={() =>
                        setOffsets((prev) =>
                          active
                            ? prev.filter((m) => m !== opt.minutes)
                            : [...prev, opt.minutes]
                        )
                      }
                      className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                        active
                          ? "border-blue-500 bg-blue-50 text-blue-700 dark:border-blue-600 dark:bg-blue-950/60 dark:text-blue-300"
                          : "border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400"
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Optional WhatsApp / SMS */}
            <div className="rounded-2xl border border-slate-200/80 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-950/40">
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <MessageSquare className="h-4 w-4 text-emerald-600" />
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                    Integração WhatsApp & SMS (Opcional)
                  </h4>
                </div>
                <span className="rounded-full bg-slate-200/70 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  {capabilities?.messaging.whatsappAvailable
                    ? "WhatsApp configurado"
                    : "WhatsApp não configurado"}
                </span>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Celular com DDD (ex.: +5511999998888)
                  </label>
                  <input
                    type="tel"
                    value={phoneNumber}
                    onChange={(e) => setPhoneNumber(e.target.value)}
                    placeholder="+55 11 99999-8888"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  />
                </div>
                <div className="flex flex-col justify-end gap-2">
                  <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={whatsappOptIn}
                      onChange={(e) => setWhatsappOptIn(e.target.checked)}
                      className="rounded border-slate-300 text-blue-600"
                    />
                    Autorizo lembretes do Voz & Organiza neste número pelo WhatsApp
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={smsOptIn}
                      onChange={(e) => setSmsOptIn(e.target.checked)}
                      className="rounded border-slate-300 text-blue-600"
                    />
                    Receber lembretes via SMS
                  </label>
                </div>
              </div>

              <div className="mt-3 flex items-start gap-2 rounded-xl bg-white/80 p-2.5 text-[11px] text-slate-500 dark:bg-slate-900/70 dark:text-slate-400">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-500" />
                <span>
                  Marcar as opções só salva a sua preferência. O WhatsApp precisa de um remetente e modelo aprovados no servidor; o SMS tem configuração separada. O teste acima verifica apenas o Push.
                </span>
              </div>
            </div>

            {saveMessage && (
              <div className="flex items-center gap-2 rounded-xl bg-emerald-50 px-3.5 py-2 text-xs font-medium text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                <CheckCircle2 className="h-4 w-4" />
                {saveMessage}
              </div>
            )}

            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:brightness-105 disabled:opacity-60"
            >
              {saving ? "Salvando..." : "Salvar Configurações"}
            </button>
          </form>

          {/* PWA Installation Box */}
          <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-50 text-violet-600 dark:bg-violet-950/60 dark:text-violet-400">
                  <Download className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                    Instalar como Aplicativo (PWA)
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Adicione o Voz & Organiza na tela inicial do seu Android,
                    iPhone ou computador.
                  </p>
                </div>
              </div>
              {canInstallPwa && (
                <button
                  type="button"
                  onClick={onInstallPwa}
                  className="shrink-0 rounded-xl bg-violet-600 px-4 py-2 text-xs font-semibold text-white hover:bg-violet-700"
                >
                  Instalar Agora
                </button>
              )}
            </div>
            <div className="mt-3 grid gap-2 text-xs text-slate-500 dark:text-slate-400 sm:grid-cols-2">
              <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/50">
                <strong className="text-slate-700 dark:text-slate-200">
                  Android / Chrome / Edge:
                </strong>{" "}
                Toque no menu do navegador (⋮) e selecione{" "}
                <em>&ldquo;Instalar aplicativo&rdquo;</em>.
              </div>
              <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/50">
                <strong className="text-slate-700 dark:text-slate-200">
                  iPhone / iPad (Safari):
                </strong>{" "}
                Toque em <em>Compartilhar</em> e depois em{" "}
                <em>&ldquo;Adicionar à Tela de Início&rdquo;</em>. Abra pelo ícone criado para ativar o Push.
              </div>
            </div>
          </div>
        </div>

        {/* Right: Upcoming Scheduled Reminders & Delivered History */}
        <div className="space-y-5 lg:col-span-5">
          <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
                Próximos Avisos Programados ({scheduledNotifications.length})
              </h3>
              <ShieldCheck className="h-4 w-4 text-blue-500" />
            </div>

            {scheduledNotifications.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-400">
                Nenhum lembrete futuro na fila no momento.
              </p>
            ) : (
              <div className="max-h-72 space-y-2.5 overflow-y-auto pr-1">
                {scheduledNotifications.map((n) => (
                  <div
                    key={n.id}
                    className="rounded-xl border border-slate-100 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/40"
                  >
                    <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                      {n.message}
                    </p>
                    <div className="mt-1.5 flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                      <Clock className="h-3 w-3 text-blue-500" />
                      Programado para{" "}
                      {new Date(n.scheduledFor).toLocaleString("pt-BR", {
                        day: "2-digit",
                        month: "2-digit",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <h3 className="mb-3 font-display text-sm font-bold text-slate-900 dark:text-white">
              Histórico de Avisos no App ({sentNotifications.length})
            </h3>
            {sentNotifications.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-400">
                Nenhum aviso registrado ainda.
              </p>
            ) : (
              <div className="max-h-72 space-y-2.5 overflow-y-auto pr-1">
                {sentNotifications.map((n) => (
                  <div
                    key={n.id}
                    className="rounded-xl border border-slate-100 bg-white p-3 shadow-2xs dark:border-slate-800 dark:bg-slate-950/50"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-blue-600 dark:text-blue-400">
                        {n.title}
                      </span>
                      <span className="text-[10px] text-slate-400">
                        {n.sentAt
                          ? new Date(n.sentAt).toLocaleString("pt-BR", {
                              day: "2-digit",
                              month: "2-digit",
                              hour: "2-digit",
                              minute: "2-digit",
                            })
                          : ""}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-700 dark:text-slate-200">
                      {n.message}
                    </p>
                    {n.deliveryLog && (
                      <p className="mt-1 text-[10px] text-slate-400">
                        {n.deliveryLog}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
