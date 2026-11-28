"use client";

import React, { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  Home,
  Calendar,
  ShoppingCart,
  CheckSquare,
  Settings,
  Bell,
  Sun,
  Moon,
  LogOut,
  Download,
  Mic,
  Clock,
  MapPin,
  Check,
  ChevronRight,
  Sparkles,
  X,
} from "lucide-react";
import type {
  ActiveTab,
  AppointmentItem,
  AppUser,
  ConversationTurn,
  NotificationItem,
  ServerCapabilities,
  ShoppingItem,
  ShoppingList,
  TaskItem,
} from "@/types/app";
import { VoiceOrbAssistant } from "@/components/VoiceOrbAssistant";
import { AgendaModule } from "@/components/AgendaModule";
import { ShoppingModule } from "@/components/ShoppingModule";
import { TasksModule } from "@/components/TasksModule";
import { SettingsNotificationsModule } from "@/components/SettingsNotificationsModule";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

interface DashboardWorkspaceProps {
  initialUser: AppUser;
  initialCapabilities: ServerCapabilities | null;
  onLoggedOut: () => void;
}

const CLOCK_INTERVAL_MS = 20_000;

function subscribeToClock(onTick: () => void) {
  const timer = window.setInterval(onTick, CLOCK_INTERVAL_MS);
  return () => window.clearInterval(timer);
}

function getClockSnapshot() {
  return Math.floor(Date.now() / CLOCK_INTERVAL_MS) * CLOCK_INTERVAL_MS;
}

function getServerClockSnapshot() {
  // Read the local clock only after hydration: the server may use a different timezone.
  return null;
}

export function DashboardWorkspace({
  initialUser,
  initialCapabilities,
  onLoggedOut,
}: DashboardWorkspaceProps) {
  const [user, setUser] = useState<AppUser>(initialUser);
  const [capabilities, setCapabilities] = useState<ServerCapabilities | null>(
    initialCapabilities
  );
  const [activeTab, setActiveTab] = useState<ActiveTab>("inicio");
  const [assistantListId, setAssistantListId] = useState<number>();

  const now = useSyncExternalStore<number | null>(subscribeToClock, getClockSnapshot, getServerClockSnapshot);

  // Domain state
  const [appointments, setAppointments] = useState<AppointmentItem[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [shoppingLists, setShoppingLists] = useState<ShoppingList[]>([]);
  const [shoppingItems, setShoppingItems] = useState<ShoppingItem[]>([]);
  const [turns, setTurns] = useState<ConversationTurn[]>([]);
  const [sentNotifications, setSentNotifications] = useState<NotificationItem[]>(
    []
  );
  const [scheduledNotifications, setScheduledNotifications] = useState<
    NotificationItem[]
  >([]);
  const [pushDeviceCount, setPushDeviceCount] = useState(0);

  // Bell popover & Toast notification
  const [bellOpen, setBellOpen] = useState(false);
  const [toastNotif, setToastNotif] = useState<NotificationItem | null>(null);

  // PWA install
  const [installPrompt, setInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);

  // Sync theme on html element
  useEffect(() => {
    const root = document.documentElement;
    if (user.themePreference === "dark") {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
  }, [user.themePreference]);

  // Register Service Worker & listen for PWA install prompt
  useEffect(() => {
    if (typeof window === "undefined") return;
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }

    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", handleBeforeInstall);
    return () =>
      window.removeEventListener("beforeinstallprompt", handleBeforeInstall);
  }, []);

  // Read initial tab query param (?tab=agenda etc.)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const tab = params.get("tab");
    if (
      tab === "inicio" ||
      tab === "agenda" ||
      tab === "compras" ||
      tab === "tarefas" ||
      tab === "config"
    ) {
      setActiveTab(tab);
    }
  }, []);

  const refreshProfile = useCallback(async () => {
    const res = await fetch("/api/auth/me");
    if (res.ok) {
      const data = await res.json();
      if (data.user) setUser(data.user);
      if (data.capabilities) setCapabilities(data.capabilities);
    }
  }, []);

  const refreshNotifications = useCallback(async () => {
    const res = await fetch("/api/notifications");
    if (!res.ok) return;
    const data = await res.json();
    setSentNotifications(data.sent || []);
    setScheduledNotifications(data.scheduled || []);
    setPushDeviceCount(data.pushDeviceCount || 0);

    if (
      Array.isArray(data.newlyDispatched) &&
      data.newlyDispatched.length > 0
    ) {
      const newest = data.newlyDispatched[0] as NotificationItem;
      setToastNotif(newest);
    }
  }, []);

  const refreshAllData = useCallback(async () => {
    const [apptRes, taskRes, shopRes, convRes] = await Promise.all([
      fetch("/api/appointments"),
      fetch("/api/tasks"),
      fetch("/api/shopping/lists"),
      fetch("/api/assistant/message"),
    ]);

    if (apptRes.ok) {
      const d = await apptRes.json();
      setAppointments(d.appointments || []);
    }
    if (taskRes.ok) {
      const d = await taskRes.json();
      setTasks(d.tasks || []);
    }
    if (shopRes.ok) {
      const d = await shopRes.json();
      setShoppingLists(d.lists || []);
      setShoppingItems(d.items || []);
    }
    if (convRes.ok) {
      const d = await convRes.json();
      setTurns(d.turns || []);
    }
    await refreshNotifications();
  }, [refreshNotifications]);

  useEffect(() => {
    refreshAllData();
  }, [refreshAllData]);

  // Poll due notifications every 30s while open
  useEffect(() => {
    const id = setInterval(() => {
      refreshNotifications();
    }, 30_000);
    return () => clearInterval(id);
  }, [refreshNotifications]);

  async function handleToggleTheme() {
    const next = user.themePreference === "dark" ? "light" : "dark";
    setUser((prev) => ({ ...prev, themePreference: next }));
    await fetch("/api/auth/me", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ themePreference: next }),
    });
  }

  async function handleToggleTts(next: boolean) {
    setUser((prev) => ({ ...prev, ttsEnabled: next }));
    await fetch("/api/auth/me", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ttsEnabled: next }),
    });
  }

  async function handleLogout() {
    await fetch("/api/auth/logout", { method: "POST" });
    onLoggedOut();
  }

  async function handleInstallPwa() {
    if (!installPrompt) return;
    await installPrompt.prompt();
    const res = await installPrompt.userChoice;
    if (res.outcome === "accepted") {
      setInstallPrompt(null);
    }
  }

  async function handleMarkAllRead() {
    await fetch("/api/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ markAllRead: true }),
    });
    await refreshNotifications();
  }

  async function handleQuickToggleTask(task: TaskItem) {
    await fetch(`/api/tasks/${task.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        status: task.status === "concluida" ? "pendente" : "concluida",
      }),
    });
    await refreshAllData();
  }

  async function handleQuickToggleShopping(item: ShoppingItem) {
    await fetch(`/api/shopping/items/${item.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isPurchased: !item.isPurchased }),
    });
    await refreshAllData();
  }

  // Derived greeting & summaries
  const firstName = user.name.split(" ")[0];
  const nowDate = now === null ? null : new Date(now);
  const hour = nowDate?.getHours();
  const greeting = hour === undefined ? "Olá"
    : hour < 12 ? "Bom dia" : hour < 18 ? "Boa tarde" : "Boa noite";

  const formattedDate = nowDate?.toLocaleDateString("pt-BR", {
    weekday: "long",
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
  const formattedTime = nowDate?.toLocaleTimeString("pt-BR", {
    hour: "2-digit",
    minute: "2-digit",
  });

  const upcomingAppointments = useMemo(() => {
    if (now === null) return [];
    const cutoff = now - 30 * 60_000;
    return appointments
      .filter(
        (a) =>
          a.status === "scheduled" && new Date(a.startAt).getTime() >= cutoff
      )
      .slice(0, 4);
  }, [appointments, now]);

  const pendingTasks = useMemo(
    () => tasks.filter((t) => t.status === "pendente"),
    [tasks]
  );

  const defaultShoppingList = useMemo(
    () =>
      shoppingLists.find((l) => l.isDefault) || shoppingLists[0] || null,
    [shoppingLists]
  );

  const pendingShopping = useMemo(
    () =>
      shoppingItems.filter(
        (i) =>
          !i.isPurchased &&
          (!defaultShoppingList || i.listId === defaultShoppingList.id)
      ),
    [shoppingItems, defaultShoppingList]
  );

  const unreadNotifCount = useMemo(
    () => sentNotifications.filter((n) => !n.readAt).length,
    [sentNotifications]
  );

  const navItems: Array<{
    id: ActiveTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    { id: "inicio", label: "Início", icon: Home },
    {
      id: "agenda",
      label: "Agenda",
      icon: Calendar,
      badge: upcomingAppointments.length || undefined,
    },
    {
      id: "compras",
      label: "Supermercado",
      icon: ShoppingCart,
      badge: pendingShopping.length || undefined,
    },
    {
      id: "tarefas",
      label: "Tarefas",
      icon: CheckSquare,
      badge: pendingTasks.length || undefined,
    },
    {
      id: "config",
      label: "Notificações",
      icon: Settings,
      badge: unreadNotifCount || undefined,
    },
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Desktop Left Sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-slate-200/80 bg-white px-4 py-5 dark:border-slate-800 dark:bg-slate-900 lg:flex">
        <div className="flex items-center gap-2.5 px-2">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-blue-600 to-violet-600 text-white shadow-md shadow-blue-600/20">
            <Mic className="h-5 w-5" />
          </div>
          <div>
            <span className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-white">
              Voz & Organiza
            </span>
            <p className="text-[11px] font-medium text-slate-400">
              Secretária Virtual IA
            </p>
          </div>
        </div>

        <nav className="mt-8 flex-1 space-y-1.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex w-full items-center justify-between rounded-2xl px-3.5 py-3 text-sm font-semibold transition ${
                  active
                    ? "bg-gradient-to-r from-blue-600 to-violet-600 text-white shadow-md shadow-blue-600/20"
                    : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/70"
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className="h-4 w-4" />
                  {item.label}
                </span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                      active
                        ? "bg-white/20 text-white"
                        : "bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400"
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {installPrompt && (
          <button
            type="button"
            onClick={handleInstallPwa}
            className="mb-3 flex items-center justify-center gap-2 rounded-2xl border border-violet-200 bg-violet-50 px-3 py-2.5 text-xs font-semibold text-violet-700 transition hover:bg-violet-100 dark:border-violet-800/60 dark:bg-violet-950/40 dark:text-violet-300"
          >
            <Download className="h-4 w-4" />
            Instalar App no Dispositivo
          </button>
        )}

        <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
          <div className="flex items-center justify-between px-2">
            <div className="min-w-0">
              <p className="truncate text-xs font-bold text-slate-800 dark:text-white">
                {user.name}
              </p>
              <p className="truncate text-[11px] text-slate-400">
                {user.email}
              </p>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              title="Sair da conta"
              className="rounded-xl p-2 text-slate-400 transition hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="pb-24 lg:pb-10 lg:pl-64">
        {/* Top Bar */}
        <header className="sticky top-0 z-20 border-b border-slate-200/80 bg-white/85 px-4 py-3.5 backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/85 sm:px-6 lg:px-8">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 to-violet-600 text-white lg:hidden">
                  <Mic className="h-4 w-4" />
                </div>
                <h1 className="font-display truncate text-lg font-bold text-slate-900 dark:text-white sm:text-xl">
                  {greeting}, {firstName}!
                </h1>
              </div>
              <p className="mt-0.5 truncate text-xs capitalize text-slate-500 dark:text-slate-400">
                {formattedDate && formattedTime ? `${formattedDate} • ${formattedTime}` : "\u00a0"}
              </p>
            </div>

            <div className="flex items-center gap-2">
              {installPrompt && (
                <button
                  type="button"
                  onClick={handleInstallPwa}
                  className="hidden items-center gap-1.5 rounded-xl bg-violet-50 px-3 py-2 text-xs font-semibold text-violet-700 hover:bg-violet-100 dark:bg-violet-950/50 dark:text-violet-300 sm:inline-flex lg:hidden"
                >
                  <Download className="h-3.5 w-3.5" />
                  Instalar App
                </button>
              )}

              <button
                type="button"
                onClick={handleToggleTheme}
                aria-label="Alternar tema claro/escuro"
                className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
              >
                {user.themePreference === "dark" ? (
                  <Sun className="h-4 w-4 text-amber-400" />
                ) : (
                  <Moon className="h-4 w-4" />
                )}
              </button>

              {/* Notification Bell */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setBellOpen(!bellOpen)}
                  aria-label="Notificações"
                  className="relative flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                >
                  <Bell className="h-4 w-4" />
                  {unreadNotifCount > 0 && (
                    <span className="absolute -right-1 -top-1 flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white">
                      {unreadNotifCount}
                    </span>
                  )}
                </button>

                {bellOpen && (
                  <div className="absolute right-0 mt-2 w-80 rounded-2xl border border-slate-200 bg-white p-4 shadow-xl dark:border-slate-800 dark:bg-slate-900 sm:w-96">
                    <div className="mb-3 flex items-center justify-between">
                      <span className="font-display text-sm font-bold text-slate-900 dark:text-white">
                        Notificações
                      </span>
                      <div className="flex items-center gap-2">
                        {unreadNotifCount > 0 && (
                          <button
                            type="button"
                            onClick={handleMarkAllRead}
                            className="text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400"
                          >
                            Marcar lidas
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setBellOpen(false)}
                          className="rounded-lg p-1 text-slate-400"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {sentNotifications.length === 0 ? (
                      <p className="py-6 text-center text-xs text-slate-400">
                        Nenhuma notificação recente.
                      </p>
                    ) : (
                      <div className="max-h-72 space-y-2 overflow-y-auto">
                        {sentNotifications.slice(0, 6).map((n) => (
                          <div
                            key={n.id}
                            className={`rounded-xl border p-2.5 text-xs ${
                              !n.readAt
                                ? "border-blue-200 bg-blue-50/60 dark:border-blue-900/60 dark:bg-blue-950/30"
                                : "border-slate-100 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-950/40"
                            }`}
                          >
                            <p className="font-semibold text-slate-900 dark:text-white">
                              {n.title}
                            </p>
                            <p className="mt-0.5 text-slate-600 dark:text-slate-300">
                              {n.message}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setBellOpen(false);
                        setActiveTab("config");
                      }}
                      className="mt-3 w-full rounded-xl bg-slate-100 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200"
                    >
                      Gerenciar Push e Lembretes
                    </button>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={handleLogout}
                title="Sair"
                className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 transition hover:bg-red-50 hover:text-red-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400 lg:hidden"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </div>
        </header>

        {/* Live Due Reminder Toast */}
        {toastNotif && (
          <div className="mx-auto mt-4 max-w-6xl px-4 sm:px-6 lg:px-8">
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-blue-200 bg-gradient-to-r from-blue-50 to-violet-50 px-4 py-3 shadow-sm dark:border-blue-800/60 dark:from-blue-950/60 dark:to-violet-950/60">
              <div className="flex items-center gap-3">
                <Bell className="h-5 w-5 shrink-0 text-blue-600 dark:text-blue-400" />
                <div>
                  <p className="text-xs font-bold text-blue-900 dark:text-blue-200">
                    {toastNotif.title}
                  </p>
                  <p className="text-xs text-blue-800 dark:text-blue-300">
                    {toastNotif.message}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setToastNotif(null)}
                className="rounded-lg p-1 text-blue-500 hover:bg-white/60"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {/* Main Workspace Container */}
        <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
          {activeTab === "inicio" && (
            <div className="space-y-6">
              {/* Central Voice Orb Assistant */}
              <VoiceOrbAssistant
                userName={user.name}
                ttsEnabled={user.ttsEnabled}
                onToggleTts={handleToggleTts}
                turns={turns}
                onTurnsUpdated={setTurns}
                onDataMutated={refreshAllData}
                onNavigateTab={(tab, listId) => {
                  if (tab === "compras") setAssistantListId(listId);
                  setActiveTab(tab);
                }}
              />

              {/* Quick Module Shortcuts */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <button
                  type="button"
                  onClick={() => setActiveTab("agenda")}
                  className="flex items-center justify-between rounded-2xl border border-slate-200/90 bg-white p-3.5 text-left shadow-sm transition hover:border-blue-300 hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
                >
                  <div>
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      Agenda
                    </p>
                    <p className="font-display mt-0.5 text-lg font-bold text-slate-900 dark:text-white">
                      {upcomingAppointments.length} próximos
                    </p>
                  </div>
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400">
                    <Calendar className="h-5 w-5" />
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab("compras")}
                  className="flex items-center justify-between rounded-2xl border border-slate-200/90 bg-white p-3.5 text-left shadow-sm transition hover:border-violet-300 hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
                >
                  <div>
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      Supermercado
                    </p>
                    <p className="font-display mt-0.5 text-lg font-bold text-slate-900 dark:text-white">
                      {pendingShopping.length} pendentes
                    </p>
                  </div>
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-50 text-violet-600 dark:bg-violet-950/60 dark:text-violet-400">
                    <ShoppingCart className="h-5 w-5" />
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab("tarefas")}
                  className="flex items-center justify-between rounded-2xl border border-slate-200/90 bg-white p-3.5 text-left shadow-sm transition hover:border-sky-300 hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
                >
                  <div>
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      Tarefas
                    </p>
                    <p className="font-display mt-0.5 text-lg font-bold text-slate-900 dark:text-white">
                      {pendingTasks.length} abertas
                    </p>
                  </div>
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-50 text-sky-600 dark:bg-sky-950/60 dark:text-sky-400">
                    <CheckSquare className="h-5 w-5" />
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab("config")}
                  className="flex items-center justify-between rounded-2xl border border-slate-200/90 bg-white p-3.5 text-left shadow-sm transition hover:border-indigo-300 hover:shadow-md dark:border-slate-800 dark:bg-slate-900"
                >
                  <div>
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      Notificações
                    </p>
                    <p className="font-display mt-0.5 text-lg font-bold text-slate-900 dark:text-white">
                      {scheduledNotifications.length} agendadas
                    </p>
                  </div>
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
                    <Bell className="h-5 w-5" />
                  </div>
                </button>
              </div>

              {/* 4 Live Bento Summary Cards */}
              <div className="grid gap-5 md:grid-cols-2">
                {/* Próximos Compromissos */}
                <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                  <div className="mb-4 flex items-center justify-between">
                    <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                      Próximos Compromissos
                    </h3>
                    <button
                      type="button"
                      onClick={() => setActiveTab("agenda")}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400"
                    >
                      Ver agenda
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {upcomingAppointments.length === 0 ? (
                    <p className="py-6 text-center text-xs text-slate-400">
                      Nenhum compromisso próximo. Fale com o assistente para
                      agendar.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {upcomingAppointments.map((a) => {
                        const d = new Date(a.startAt);
                        return (
                          <div
                            key={a.id}
                            className="flex items-start justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/60 p-3 dark:border-slate-800 dark:bg-slate-800/40"
                          >
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                                {a.title}
                              </p>
                              <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                                <span className="inline-flex items-center gap-1">
                                  <Clock className="h-3.5 w-3.5 text-blue-500" />
                                  {d.toLocaleDateString("pt-BR", {
                                    day: "2-digit",
                                    month: "2-digit",
                                  })}{" "}
                                  às{" "}
                                  {d.toLocaleTimeString("pt-BR", {
                                    hour: "2-digit",
                                    minute: "2-digit",
                                  })}
                                </span>
                                {a.location && (
                                  <span className="inline-flex items-center gap-1">
                                    <MapPin className="h-3.5 w-3.5 text-violet-500" />
                                    {a.location}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Tarefas Pendentes */}
                <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                  <div className="mb-4 flex items-center justify-between">
                    <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                      Tarefas Pendentes
                    </h3>
                    <button
                      type="button"
                      onClick={() => setActiveTab("tarefas")}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400"
                    >
                      Ver todas
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {pendingTasks.length === 0 ? (
                    <p className="py-6 text-center text-xs text-slate-400">
                      Tudo em dia! Nenhuma tarefa pendente.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {pendingTasks.slice(0, 4).map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => handleQuickToggleTask(t)}
                          className="flex w-full items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/60 p-3 text-left transition hover:border-blue-200 dark:border-slate-800 dark:bg-slate-800/40"
                        >
                          <div className="flex items-center gap-2.5">
                            <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded border-2 border-slate-300 dark:border-slate-600" />
                            <div>
                              <p className="text-sm font-medium text-slate-900 dark:text-white">
                                {t.title}
                              </p>
                              {t.dueAt && (
                                <p className="text-[11px] text-slate-400">
                                  Prazo:{" "}
                                  {new Date(t.dueAt).toLocaleDateString(
                                    "pt-BR",
                                    {
                                      day: "2-digit",
                                      month: "2-digit",
                                    }
                                  )}{" "}
                                  às{" "}
                                  {new Date(t.dueAt).toLocaleTimeString(
                                    "pt-BR",
                                    {
                                      hour: "2-digit",
                                      minute: "2-digit",
                                    }
                                  )}
                                </p>
                              )}
                            </div>
                          </div>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              t.priority === "alta"
                                ? "bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300"
                                : "bg-slate-200/70 text-slate-600 dark:bg-slate-700 dark:text-slate-300"
                            }`}
                          >
                            {t.priority}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Resumo da Lista de Supermercado */}
                <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                  <div className="mb-4 flex items-center justify-between">
                    <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                      Resumo: {defaultShoppingList?.name || "Supermercado"}
                    </h3>
                    <button
                      type="button"
                      onClick={() => setActiveTab("compras")}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400"
                    >
                      Abrir lista
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {pendingShopping.length === 0 ? (
                    <p className="py-6 text-center text-xs text-slate-400">
                      Sua lista está completa. Peça por voz para adicionar
                      produtos.
                    </p>
                  ) : (
                    <div className="grid gap-2 sm:grid-cols-2">
                      {pendingShopping.slice(0, 6).map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => handleQuickToggleShopping(item)}
                          className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/60 px-3 py-2 text-left transition hover:border-violet-200 dark:border-slate-800 dark:bg-slate-800/40"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded border border-slate-300 dark:border-slate-600">
                              {item.isPurchased && <Check className="h-3 w-3" />}
                            </span>
                            <span className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
                              {item.name}
                            </span>
                          </div>
                          <span className="shrink-0 text-[11px] text-slate-400">
                            {item.quantity}{" "}
                            {item.unit === "un" ? "un" : item.unit}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Notificações Recentes */}
                <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
                  <div className="mb-4 flex items-center justify-between">
                    <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                      Notificações e Avisos
                    </h3>
                    <button
                      type="button"
                      onClick={() => setActiveTab("config")}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400"
                    >
                      Configurar Push
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {sentNotifications.length === 0 &&
                  scheduledNotifications.length === 0 ? (
                    <p className="py-6 text-center text-xs text-slate-400">
                      Nenhum aviso recente ou programado.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {sentNotifications.slice(0, 2).map((n) => (
                        <div
                          key={`sent-${n.id}`}
                          className="rounded-xl border border-slate-100 bg-slate-50/60 p-3 dark:border-slate-800 dark:bg-slate-800/40"
                        >
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-bold text-blue-600 dark:text-blue-400">
                              {n.title}
                            </span>
                            <span className="text-slate-400">Enviada</span>
                          </div>
                          <p className="mt-0.5 text-xs text-slate-700 dark:text-slate-200">
                            {n.message}
                          </p>
                        </div>
                      ))}

                      {scheduledNotifications.slice(0, 2).map((n) => (
                        <div
                          key={`sched-${n.id}`}
                          className="rounded-xl border border-dashed border-violet-200 bg-violet-50/40 p-3 dark:border-violet-900/50 dark:bg-violet-950/20"
                        >
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="inline-flex items-center gap-1 font-semibold text-violet-700 dark:text-violet-300">
                              <Sparkles className="h-3 w-3" /> Próximo aviso
                            </span>
                            <span className="text-slate-400">
                              {new Date(n.scheduledFor).toLocaleString(
                                "pt-BR",
                                {
                                  day: "2-digit",
                                  month: "2-digit",
                                  hour: "2-digit",
                                  minute: "2-digit",
                                }
                              )}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                            {n.message}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {activeTab === "agenda" && (
            <AgendaModule
              appointments={appointments}
              defaultReminderOffsets={user.defaultReminderOffsets}
              onRefresh={refreshAllData}
            />
          )}

          {activeTab === "compras" && (
            <ShoppingModule
              lists={shoppingLists}
              items={shoppingItems}
              initialListId={assistantListId}
              onRefresh={refreshAllData}
            />
          )}

          {activeTab === "tarefas" && (
            <TasksModule tasks={tasks} onRefresh={refreshAllData} />
          )}

          {activeTab === "config" && (
            <SettingsNotificationsModule
              user={user}
              capabilities={capabilities}
              sentNotifications={sentNotifications}
              scheduledNotifications={scheduledNotifications}
              pushDeviceCount={pushDeviceCount}
              canInstallPwa={Boolean(installPrompt)}
              onInstallPwa={handleInstallPwa}
              onProfileUpdated={refreshProfile}
              onRefreshNotifications={refreshNotifications}
            />
          )}
        </main>
      </div>

      {/* Mobile & Tablet Sticky Bottom Navigation */}
      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200/90 bg-white/95 px-2 py-1.5 backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95 lg:hidden">
        <div className="mx-auto flex max-w-md items-center justify-around">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`relative flex flex-col items-center gap-0.5 rounded-xl px-3 py-1.5 text-[11px] font-semibold transition ${
                  active
                    ? "text-blue-600 dark:text-blue-400"
                    : "text-slate-500 dark:text-slate-400"
                }`}
              >
                <Icon className="h-5 w-5" />
                <span>{item.label}</span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span className="absolute right-1.5 top-0.5 flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-blue-600 px-1 text-[9px] font-bold text-white">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
