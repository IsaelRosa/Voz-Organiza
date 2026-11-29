"use client";

import React, { useMemo, useState } from "react";
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  MapPin,
  Users,
  Plus,
  Search,
  Edit3,
  Trash2,
  CheckCircle2,
  X,
  Bell,
} from "lucide-react";
import { planReminderTimes } from "@/lib/reminder-schedule";
import type { AppointmentItem } from "@/types/app";

interface AgendaModuleProps {
  appointments: AppointmentItem[];
  defaultReminderOffsets: number[];
  onRefresh: () => Promise<void>;
}

type AgendaFilter = "calendario" | "dia" | "semana" | "mes" | "todos";

const REMINDER_PRESETS = [
  { minutes: 1440, label: "1 dia antes" },
  { minutes: 120, label: "2 horas antes" },
  { minutes: 60, label: "1 hora antes" },
  { minutes: 30, label: "30 min antes" },
  { minutes: 15, label: "15 min antes" },
  { minutes: 0, label: "Na hora" },
];

const CATEGORY_STYLES: Record<string, string> = {
  reuniao:
    "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800/60",
  consulta:
    "bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/60 dark:text-violet-300 dark:border-violet-800/60",
  pessoal:
    "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/60",
  geral:
    "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
};

const CATEGORY_LABELS: Record<string, string> = {
  reuniao: "Reunião",
  consulta: "Consulta",
  pessoal: "Pessoal",
  geral: "Geral",
};

function toLocalInputValue(iso: string): { date: string; time: string } {
  const d = new Date(iso);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  const hour = String(d.getHours()).padStart(2, "0");
  const min = String(d.getMinutes()).padStart(2, "0");
  return { date: `${year}-${month}-${day}`, time: `${hour}:${min}` };
}

export function AgendaModule({
  appointments,
  defaultReminderOffsets,
  onRefresh,
}: AgendaModuleProps) {
  const [filter, setFilter] = useState<AgendaFilter>("calendario");
  const [searchQuery, setSearchQuery] = useState("");
  const [showCancelled, setShowCancelled] = useState(false);

  // Calendar cursor
  const now = new Date();
  const [calYear, setCalYear] = useState(now.getFullYear());
  const [calMonth, setCalMonth] = useState(now.getMonth()); // 0-11
  const [selectedDayKey, setSelectedDayKey] = useState(() => {
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  });

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingAppt, setEditingAppt] = useState<AppointmentItem | null>(null);
  const [confirmCancelAppt, setConfirmCancelAppt] =
    useState<AppointmentItem | null>(null);

  // Form fields
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [dateStr, setDateStr] = useState("");
  const [timeStr, setTimeStr] = useState("09:00");
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [location, setLocation] = useState("");
  const [participantsText, setParticipantsText] = useState("");
  const [category, setCategory] = useState<"reuniao" | "consulta" | "pessoal" | "geral">(
    "reuniao"
  );
  const [reminderOffsets, setReminderOffsets] = useState<number[]>(
    defaultReminderOffsets
  );
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const draftStartAt = dateStr && timeStr ? new Date(`${dateStr}T${timeStr}:00`) : null;
  const selectedReminderTimesPassed = draftStartAt && draftStartAt > now && reminderOffsets.length > 0
    && planReminderTimes(draftStartAt, reminderOffsets, now).length === 0;

  function openNewModal(prefillDate?: string) {
    setEditingAppt(null);
    setTitle("");
    setDescription("");
    setDateStr(prefillDate || selectedDayKey);
    setTimeStr("10:00");
    setDurationMinutes(60);
    setLocation("");
    setParticipantsText("");
    setCategory("reuniao");
    setReminderOffsets(defaultReminderOffsets);
    setFormError(null);
    setModalOpen(true);
  }

  function openEditModal(appt: AppointmentItem) {
    const { date, time } = toLocalInputValue(appt.startAt);
    setEditingAppt(appt);
    setTitle(appt.title);
    setDescription(appt.description || "");
    setDateStr(date);
    setTimeStr(time);
    setDurationMinutes(appt.durationMinutes);
    setLocation(appt.location || "");
    setParticipantsText((appt.participants || []).join(", "));
    setCategory(
      (["reuniao", "consulta", "pessoal", "geral"].includes(appt.category)
        ? appt.category
        : "geral") as "reuniao" | "consulta" | "pessoal" | "geral"
    );
    setReminderOffsets(
      appt.reminderOffsets?.length ? appt.reminderOffsets : defaultReminderOffsets
    );
    setFormError(null);
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!title.trim() || !dateStr || !timeStr) {
      setFormError("Preencha título, data e horário.");
      return;
    }

    setSaving(true);
    try {
      const localIso = new Date(`${dateStr}T${timeStr}:00`).toISOString();
      const participants = participantsText
        .split(",")
        .map((p) => p.trim())
        .filter(Boolean);

      const payload = {
        title: title.trim(),
        description: description.trim() || null,
        startAt: localIso,
        durationMinutes,
        location: location.trim() || null,
        participants,
        category,
        reminderOffsets,
      };

      const url = editingAppt
        ? `/api/appointments/${editingAppt.id}`
        : "/api/appointments";
      const method = editingAppt ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setFormError(data.error || "Erro ao salvar compromisso.");
        return;
      }

      setModalOpen(false);
      await onRefresh();
    } catch {
      setFormError("Falha de conexão ao salvar.");
    } finally {
      setSaving(false);
    }
  }

  async function handleCancelAppointment(appt: AppointmentItem) {
    try {
      await fetch(`/api/appointments/${appt.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "cancelled" }),
      });
      setConfirmCancelAppt(null);
      await onRefresh();
    } catch {
      // ignore
    }
  }

  async function handleCompleteAppointment(appt: AppointmentItem) {
    await fetch(`/api/appointments/${appt.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        status: appt.status === "completed" ? "scheduled" : "completed",
      }),
    });
    await onRefresh();
  }

  async function handleDeletePermanently(appt: AppointmentItem) {
    await fetch(`/api/appointments/${appt.id}`, { method: "DELETE" });
    setConfirmCancelAppt(null);
    await onRefresh();
  }

  const visibleAppointments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const todayEnd = new Date(todayStart);
    todayEnd.setDate(todayEnd.getDate() + 1);

    const weekStart = new Date(todayStart);
    weekStart.setDate(weekStart.getDate() - weekStart.getDay());
    const weekEnd = new Date(weekStart);
    weekEnd.setDate(weekEnd.getDate() + 7);

    const monthStart = new Date(todayStart.getFullYear(), todayStart.getMonth(), 1);
    const monthEnd = new Date(todayStart.getFullYear(), todayStart.getMonth() + 1, 1);

    return appointments.filter((a) => {
      if (!showCancelled && a.status === "cancelled") return false;
      if (q) {
        const hay = [
          a.title,
          a.description || "",
          a.location || "",
          ...(a.participants || []),
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      if (q) return true; // Searching searches across ALL past & future appointments!

      const d = new Date(a.startAt);
      if (filter === "dia") return d >= todayStart && d < todayEnd;
      if (filter === "semana") return d >= weekStart && d < weekEnd;
      if (filter === "mes") return d >= monthStart && d < monthEnd;
      if (filter === "calendario") {
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(
          2,
          "0"
        )}-${String(d.getDate()).padStart(2, "0")}`;
        return key === selectedDayKey;
      }
      return true;
    });
  }, [appointments, filter, searchQuery, showCancelled, selectedDayKey]);

  // Calendar grid generation
  const calendarDays = useMemo(() => {
    const firstDayOfMonth = new Date(calYear, calMonth, 1);
    const startWeekday = firstDayOfMonth.getDay(); // 0=Sun
    const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
    const cells: Array<{
      dateKey: string | null;
      dayNum: number | null;
      items: AppointmentItem[];
    }> = [];

    for (let i = 0; i < startWeekday; i++) {
      cells.push({ dateKey: null, dayNum: null, items: [] });
    }

    const byDay = new Map<string, AppointmentItem[]>();
    for (const a of appointments) {
      if (a.status === "cancelled") continue;
      const d = new Date(a.startAt);
      const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(
        2,
        "0"
      )}-${String(d.getDate()).padStart(2, "0")}`;
      const list = byDay.get(k) || [];
      list.push(a);
      byDay.set(k, list);
    }

    for (let day = 1; day <= daysInMonth; day++) {
      const key = `${calYear}-${String(calMonth + 1).padStart(2, "0")}-${String(
        day
      ).padStart(2, "0")}`;
      cells.push({
        dateKey: key,
        dayNum: day,
        items: byDay.get(key) || [],
      });
    }

    return cells;
  }, [appointments, calYear, calMonth]);

  const monthTitle = new Intl.DateTimeFormat("pt-BR", {
    month: "long",
    year: "numeric",
  }).format(new Date(calYear, calMonth, 1));

  const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(
    2,
    "0"
  )}-${String(now.getDate()).padStart(2, "0")}`;

  return (
    <div className="space-y-5">
      {/* Header & Actions */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white sm:text-2xl">
            Agenda e Compromissos
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Visualize seu calendário, gerencie reuniões e pesquise histórico.
          </p>
        </div>

        <button
          type="button"
          onClick={() => openNewModal()}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-blue-600/20 transition hover:brightness-105"
        >
          <Plus className="h-4 w-4" />
          Novo Compromisso
        </button>
      </div>

      {/* Filter Bar & Search */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/90 bg-white p-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: "calendario", label: "Calendário" },
              { id: "dia", label: "Hoje" },
              { id: "semana", label: "Esta Semana" },
              { id: "mes", label: "Este Mês" },
              { id: "todos", label: "Todos" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                filter === tab.id
                  ? "bg-blue-600 text-white shadow-sm"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1 sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Pesquisar antigos e futuros..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs text-slate-900 outline-none focus:border-blue-500 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
            <input
              type="checkbox"
              checked={showCancelled}
              onChange={(e) => setShowCancelled(e.target.checked)}
              className="rounded border-slate-300 text-blue-600"
            />
            Cancelados
          </label>
        </div>
      </div>

      {/* Main Content: Calendar Grid (when active & not searching) + List */}
      <div
        className={`grid gap-5 ${
          filter === "calendario" && !searchQuery.trim()
            ? "lg:grid-cols-12"
            : "grid-cols-1"
        }`}
      >
        {filter === "calendario" && !searchQuery.trim() && (
          <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 lg:col-span-7">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="font-display text-base font-bold capitalize text-slate-900 dark:text-white">
                {monthTitle}
              </h3>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    if (calMonth === 0) {
                      setCalMonth(11);
                      setCalYear((y) => y - 1);
                    } else {
                      setCalMonth((m) => m - 1);
                    }
                  }}
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                  aria-label="Mês anterior"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCalYear(now.getFullYear());
                    setCalMonth(now.getMonth());
                    setSelectedDayKey(todayKey);
                  }}
                  className="rounded-lg px-2.5 py-1 text-xs font-semibold text-blue-600 hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-950/50"
                >
                  Hoje
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (calMonth === 11) {
                      setCalMonth(0);
                      setCalYear((y) => y + 1);
                    } else {
                      setCalMonth((m) => m + 1);
                    }
                  }}
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                  aria-label="Próximo mês"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              {["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"].map((wd) => (
                <div key={wd} className="py-1.5">
                  {wd}
                </div>
              ))}
            </div>

            <div className="mt-1 grid grid-cols-7 gap-1">
              {calendarDays.map((cell, idx) => {
                if (!cell.dateKey || !cell.dayNum) {
                  return <div key={`empty-${idx}`} className="h-14 sm:h-16" />;
                }
                const isSelected = cell.dateKey === selectedDayKey;
                const isToday = cell.dateKey === todayKey;
                const hasEvents = cell.items.length > 0;

                return (
                  <button
                    key={cell.dateKey}
                    type="button"
                    onClick={() => setSelectedDayKey(cell.dateKey!)}
                    className={`flex h-14 flex-col items-center justify-start rounded-xl p-1.5 text-xs transition sm:h-16 ${
                      isSelected
                        ? "bg-gradient-to-br from-blue-600 to-violet-600 text-white shadow-md"
                        : isToday
                        ? "border border-blue-300 bg-blue-50/70 font-bold text-blue-700 dark:border-blue-700 dark:bg-blue-950/40 dark:text-blue-300"
                        : "hover:bg-slate-100 dark:hover:bg-slate-800/80"
                    }`}
                  >
                    <span className="font-semibold">{cell.dayNum}</span>
                    {hasEvents && (
                      <div className="mt-1 flex flex-wrap justify-center gap-0.5">
                        {cell.items.slice(0, 3).map((ev) => (
                          <span
                            key={ev.id}
                            className={`h-1.5 w-1.5 rounded-full ${
                              isSelected ? "bg-white" : "bg-blue-600 dark:bg-blue-400"
                            }`}
                          />
                        ))}
                        {cell.items.length > 3 && (
                          <span className="text-[9px] leading-none">+</span>
                        )}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Selected Day or Filtered Appointments List */}
        <div
          className={`rounded-2xl border border-slate-200/90 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 ${
            filter === "calendario" && !searchQuery.trim()
              ? "lg:col-span-5"
              : ""
          }`}
        >
          <div className="mb-3 flex items-center justify-between">
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              {searchQuery.trim()
                ? `Resultados da busca (${visibleAppointments.length})`
                : filter === "calendario"
                ? `Compromissos em ${selectedDayKey.split("-").reverse().join("/")}`
                : `Compromissos (${visibleAppointments.length})`}
            </h3>
            {filter === "calendario" && !searchQuery.trim() && (
              <button
                type="button"
                onClick={() => openNewModal(selectedDayKey)}
                className="text-xs font-semibold text-blue-600 hover:underline dark:text-blue-400"
              >
                + Agendar neste dia
              </button>
            )}
          </div>

          {visibleAppointments.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 py-10 text-center dark:border-slate-800">
              <CalendarIcon className="mb-2 h-8 w-8 text-slate-300 dark:text-slate-600" />
              <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
                Nenhum compromisso encontrado
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Fale com o assistente ou clique em &ldquo;Novo Compromisso&rdquo;.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {visibleAppointments.map((appt) => {
                const start = new Date(appt.startAt);
                const end = new Date(appt.endAt);
                const isCancelled = appt.status === "cancelled";
                const isCompleted = appt.status === "completed";

                return (
                  <div
                    key={appt.id}
                    className={`rounded-2xl border p-4 transition ${
                      isCancelled
                        ? "border-slate-200 bg-slate-50 opacity-60 dark:border-slate-800 dark:bg-slate-950"
                        : "border-slate-200/80 bg-slate-50/50 hover:border-blue-200 hover:bg-white dark:border-slate-800 dark:bg-slate-800/40 dark:hover:border-blue-800/70"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                              CATEGORY_STYLES[appt.category] ||
                              CATEGORY_STYLES.geral
                            }`}
                          >
                            {CATEGORY_LABELS[appt.category] || "Geral"}
                          </span>
                          {isCancelled && (
                            <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-semibold text-red-700 dark:bg-red-950/60 dark:text-red-300">
                              Cancelado
                            </span>
                          )}
                          {isCompleted && (
                            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                              Concluído
                            </span>
                          )}
                        </div>
                        <h4
                          className={`font-display text-sm font-bold text-slate-900 dark:text-white ${
                            isCancelled ? "line-through" : ""
                          }`}
                        >
                          {appt.title}
                        </h4>
                        {appt.description && (
                          <p className="text-xs text-slate-600 dark:text-slate-300">
                            {appt.description}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-1">
                        {!isCancelled && (
                          <button
                            type="button"
                            onClick={() => handleCompleteAppointment(appt)}
                            title={
                              isCompleted
                                ? "Reabrir compromisso"
                                : "Marcar como concluído"
                            }
                            className={`rounded-lg p-1.5 transition ${
                              isCompleted
                                ? "text-emerald-600 hover:bg-emerald-50"
                                : "text-slate-400 hover:bg-slate-100 hover:text-emerald-600 dark:hover:bg-slate-800"
                            }`}
                          >
                            <CheckCircle2 className="h-4 w-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openEditModal(appt)}
                          title="Editar"
                          className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-blue-600 dark:hover:bg-slate-800"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmCancelAppt(appt)}
                          title="Cancelar / Excluir"
                          className="rounded-lg p-1.5 text-slate-400 transition hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/50"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-slate-500 dark:text-slate-400">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5 text-blue-500" />
                        {start.toLocaleDateString("pt-BR", {
                          day: "2-digit",
                          month: "2-digit",
                        })}{" "}
                        •{" "}
                        {start.toLocaleTimeString("pt-BR", {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}{" "}
                        –{" "}
                        {end.toLocaleTimeString("pt-BR", {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}{" "}
                        ({appt.durationMinutes} min)
                      </span>
                      {appt.location && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3.5 w-3.5 text-violet-500" />
                          {appt.location}
                        </span>
                      )}
                      {appt.participants && appt.participants.length > 0 && (
                        <span className="inline-flex items-center gap-1">
                          <Users className="h-3.5 w-3.5 text-indigo-500" />
                          {appt.participants.join(", ")}
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1">
                        <Bell className="h-3.5 w-3.5 text-amber-500" />
                        {appt.reminderOffsets?.length || 0} horário(s) de aviso
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                {editingAppt ? "Editar Compromisso" : "Novo Compromisso"}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Título *
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ex.: Reunião com a equipe da Kronos"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Assunto / Descrição
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Ex.: Discutir desenvolvimento do sistema"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm outline-none focus:border-blue-500 focus:bg-white dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div className="col-span-2 sm:col-span-1">
                  <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Data *
                  </label>
                  <input
                    type="date"
                    required
                    value={dateStr}
                    onChange={(e) => setDateStr(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Horário *
                  </label>
                  <input
                    type="time"
                    required
                    value={timeStr}
                    onChange={(e) => setTimeStr(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Duração
                  </label>
                  <select
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(Number(e.target.value))}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  >
                    <option value={15}>15 min</option>
                    <option value={30}>30 min</option>
                    <option value={45}>45 min</option>
                    <option value={60}>1 hora</option>
                    <option value={90}>1h 30m</option>
                    <option value={120}>2 horas</option>
                  </select>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Local ou Link
                  </label>
                  <input
                    type="text"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="Sala 2, Google Meet..."
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Categoria
                  </label>
                  <select
                    value={category}
                    onChange={(e) =>
                      setCategory(
                        e.target.value as
                          | "reuniao"
                          | "consulta"
                          | "pessoal"
                          | "geral"
                      )
                    }
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  >
                    <option value="reuniao">Reunião</option>
                    <option value="consulta">Consulta</option>
                    <option value="pessoal">Pessoal</option>
                    <option value="geral">Geral</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Participantes (separados por vírgula)
                </label>
                <input
                  type="text"
                  value={participantsText}
                  onChange={(e) => setParticipantsText(e.target.value)}
                  placeholder="Ex.: Equipe Kronos, Lucas, Ana"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Notificações de Lembrete
                </label>
                <div className="flex flex-wrap gap-2">
                  {REMINDER_PRESETS.map((preset) => {
                    const active = reminderOffsets.includes(preset.minutes);
                    return (
                      <button
                        key={preset.minutes}
                        type="button"
                        onClick={() =>
                          setReminderOffsets((prev) =>
                            active
                              ? prev.filter((m) => m !== preset.minutes)
                              : [...prev, preset.minutes]
                          )
                        }
                        className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                          active
                            ? "border-blue-500 bg-blue-50 text-blue-700 dark:border-blue-600 dark:bg-blue-950/60 dark:text-blue-300"
                            : "border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400"
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
                {selectedReminderTimesPassed && (
                  <p className="mt-2 text-xs text-amber-700 dark:text-amber-300">
                    As antecedências selecionadas já passaram. Marque <strong>Na hora</strong> para programar um aviso no início.
                  </p>
                )}
              </div>

              {formError && (
                <p className="text-xs font-medium text-red-600">{formError}</p>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 px-5 py-2 text-sm font-semibold text-white shadow-sm hover:brightness-105 disabled:opacity-60"
                >
                  {saving ? "Salvando..." : "Salvar Compromisso"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Cancel / Delete Confirmation Modal */}
      {confirmCancelAppt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Confirmar ação
            </h3>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
              Deseja cancelar ou excluir o compromisso{" "}
              <strong>&ldquo;{confirmCancelAppt.title}&rdquo;</strong>?
            </p>
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmCancelAppt(null)}
                className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300"
              >
                Manter
              </button>
              {confirmCancelAppt.status !== "cancelled" && (
                <button
                  type="button"
                  onClick={() => handleCancelAppointment(confirmCancelAppt)}
                  className="rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-600"
                >
                  Cancelar Compromisso
                </button>
              )}
              <button
                type="button"
                onClick={() => handleDeletePermanently(confirmCancelAppt)}
                className="rounded-xl bg-red-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-red-700"
              >
                Excluir Definitivamente
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
