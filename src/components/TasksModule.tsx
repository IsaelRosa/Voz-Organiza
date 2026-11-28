"use client";

import React, { useMemo, useState } from "react";
import {
  CheckSquare,
  Plus,
  Check,
  Trash2,
  Edit3,
  Clock,
  Briefcase,
  User as UserIcon,
  Bell,
  X,
} from "lucide-react";
import type { TaskItem } from "@/types/app";

interface TasksModuleProps {
  tasks: TaskItem[];
  onRefresh: () => Promise<void>;
}

const PRIORITY_BADGE: Record<string, { label: string; classes: string }> = {
  alta: {
    label: "Alta",
    classes:
      "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/60",
  },
  media: {
    label: "Média",
    classes:
      "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60",
  },
  baixa: {
    label: "Baixa",
    classes:
      "bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
  },
};

export function TasksModule({ tasks, onRefresh }: TasksModuleProps) {
  const [statusFilter, setStatusFilter] = useState<
    "pendente" | "concluida" | "todas"
  >("pendente");
  const [categoryFilter, setCategoryFilter] = useState<
    "todas" | "pessoal" | "profissional"
  >("todas");

  const [modalOpen, setModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<TaskItem | null>(null);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<"pessoal" | "profissional">("pessoal");
  const [priority, setPriority] = useState<"baixa" | "media" | "alta">("media");
  const [dueDate, setDueDate] = useState("");
  const [dueTime, setDueTime] = useState("09:00");
  const [reminderEnabled, setReminderEnabled] = useState(true);
  const [saving, setSaving] = useState(false);

  const filteredTasks = useMemo(() => {
    return tasks.filter((t) => {
      if (statusFilter !== "todas" && t.status !== statusFilter) return false;
      if (categoryFilter !== "todas" && t.category !== categoryFilter)
        return false;
      return true;
    });
  }, [tasks, statusFilter, categoryFilter]);

  function openNewModal() {
    setEditingTask(null);
    setTitle("");
    setDescription("");
    setCategory("pessoal");
    setPriority("media");
    setDueDate("");
    setDueTime("09:00");
    setReminderEnabled(true);
    setModalOpen(true);
  }

  function openEditModal(task: TaskItem) {
    setEditingTask(task);
    setTitle(task.title);
    setDescription(task.description || "");
    setCategory(
      task.category === "profissional" ? "profissional" : "pessoal"
    );
    setPriority(
      (["alta", "media", "baixa"].includes(task.priority)
        ? task.priority
        : "media") as "alta" | "media" | "baixa"
    );
    if (task.dueAt) {
      const d = new Date(task.dueAt);
      setDueDate(
        `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(
          2,
          "0"
        )}-${String(d.getDate()).padStart(2, "0")}`
      );
      setDueTime(
        `${String(d.getHours()).padStart(2, "0")}:${String(
          d.getMinutes()
        ).padStart(2, "0")}`
      );
    } else {
      setDueDate("");
      setDueTime("09:00");
    }
    setReminderEnabled(task.reminderEnabled);
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    try {
      const dueAt = dueDate
        ? new Date(`${dueDate}T${dueTime || "09:00"}:00`).toISOString()
        : null;
      const payload = {
        title: title.trim(),
        description: description.trim() || null,
        category,
        priority,
        dueAt,
        reminderEnabled,
        reminderOffsets: [60, 15],
      };
      const url = editingTask ? `/api/tasks/${editingTask.id}` : "/api/tasks";
      const method = editingTask ? "PATCH" : "POST";
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        setModalOpen(false);
        await onRefresh();
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleComplete(task: TaskItem) {
    await fetch(`/api/tasks/${task.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        status: task.status === "concluida" ? "pendente" : "concluida",
      }),
    });
    await onRefresh();
  }

  async function handleDelete(taskId: number) {
    await fetch(`/api/tasks/${taskId}`, { method: "DELETE" });
    await onRefresh();
  }

  const pendingCount = tasks.filter((t) => t.status === "pendente").length;
  const completedCount = tasks.filter((t) => t.status === "concluida").length;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white sm:text-2xl">
            Tarefas e Lembretes
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Organize afazeres pessoais e profissionais com prioridades e prazos.
          </p>
        </div>

        <button
          type="button"
          onClick={openNewModal}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-blue-600/20 transition hover:brightness-105"
        >
          <Plus className="h-4 w-4" />
          Nova Tarefa
        </button>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/90 bg-white p-3.5 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setStatusFilter("pendente")}
            className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
              statusFilter === "pendente"
                ? "bg-blue-600 text-white"
                : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
            }`}
          >
            Pendentes ({pendingCount})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter("concluida")}
            className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
              statusFilter === "concluida"
                ? "bg-blue-600 text-white"
                : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
            }`}
          >
            Concluídas ({completedCount})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter("todas")}
            className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
              statusFilter === "todas"
                ? "bg-blue-600 text-white"
                : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
            }`}
          >
            Todas ({tasks.length})
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: "todas", label: "Todas Categorias" },
              { id: "pessoal", label: "Pessoal" },
              { id: "profissional", label: "Profissional" },
            ] as const
          ).map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setCategoryFilter(c.id)}
              className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                categoryFilter === c.id
                  ? "border-violet-500 bg-violet-50 text-violet-700 dark:border-violet-600 dark:bg-violet-950/50 dark:text-violet-300"
                  : "border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400"
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>

      {/* Tasks List */}
      {filteredTasks.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-10 text-center dark:border-slate-800 dark:bg-slate-900">
          <CheckSquare className="mx-auto mb-2 h-8 w-8 text-slate-300 dark:text-slate-600" />
          <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
            Nenhuma tarefa nesta visualização
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Diga ao assistente: &ldquo;Me lembre de pagar a conta de água
            amanhã&rdquo;.
          </p>
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {filteredTasks.map((task) => {
            const done = task.status === "concluida";
            const prio = PRIORITY_BADGE[task.priority] || PRIORITY_BADGE.media;

            return (
              <div
                key={task.id}
                className={`flex items-start justify-between gap-3 rounded-2xl border p-4 shadow-sm transition ${
                  done
                    ? "border-slate-200 bg-slate-50/70 opacity-75 dark:border-slate-800 dark:bg-slate-950/60"
                    : "border-slate-200/90 bg-white hover:border-blue-200 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-blue-800/60"
                }`}
              >
                <div className="flex items-start gap-3">
                  <button
                    type="button"
                    onClick={() => handleToggleComplete(task)}
                    aria-label={
                      done ? "Reabrir tarefa" : "Marcar tarefa como concluída"
                    }
                    className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border-2 transition ${
                      done
                        ? "border-emerald-500 bg-emerald-500 text-white"
                        : "border-slate-300 hover:border-blue-500 dark:border-slate-600"
                    }`}
                  >
                    {done && <Check className="h-3.5 w-3.5" />}
                  </button>

                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${prio.classes}`}
                      >
                        Prioridade {prio.label}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        {task.category === "profissional" ? (
                          <Briefcase className="h-2.5 w-2.5 text-blue-500" />
                        ) : (
                          <UserIcon className="h-2.5 w-2.5 text-violet-500" />
                        )}
                        {task.category === "profissional"
                          ? "Profissional"
                          : "Pessoal"}
                      </span>
                    </div>

                    <h4
                      className={`mt-1.5 text-sm font-semibold text-slate-900 dark:text-white ${
                        done ? "line-through text-slate-500" : ""
                      }`}
                    >
                      {task.title}
                    </h4>
                    {task.description && (
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        {task.description}
                      </p>
                    )}

                    {task.dueAt && (
                      <div className="mt-2 flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5 text-blue-500" />
                          {new Date(task.dueAt).toLocaleDateString("pt-BR", {
                            day: "2-digit",
                            month: "2-digit",
                          })}{" "}
                          às{" "}
                          {new Date(task.dueAt).toLocaleTimeString("pt-BR", {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                        {task.reminderEnabled && (
                          <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
                            <Bell className="h-3 w-3" />
                            Lembrete ativo
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => openEditModal(task)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-blue-600 dark:hover:bg-slate-800"
                    title="Editar tarefa"
                  >
                    <Edit3 className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(task.id)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                    title="Excluir tarefa"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleSave}
            className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="mb-4 flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                {editingTask ? "Editar Tarefa" : "Nova Tarefa"}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1 text-slate-400"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Descrição da tarefa *
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ex.: Enviar o relatório semanal"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Observações (opcional)
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Categoria
                  </label>
                  <select
                    value={category}
                    onChange={(e) =>
                      setCategory(e.target.value as "pessoal" | "profissional")
                    }
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  >
                    <option value="pessoal">Pessoal</option>
                    <option value="profissional">Profissional</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Prioridade
                  </label>
                  <select
                    value={priority}
                    onChange={(e) =>
                      setPriority(e.target.value as "baixa" | "media" | "alta")
                    }
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  >
                    <option value="alta">Alta</option>
                    <option value="media">Média</option>
                    <option value="baixa">Baixa</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Data limite
                  </label>
                  <input
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Horário
                  </label>
                  <input
                    type="time"
                    value={dueTime}
                    onChange={(e) => setDueTime(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>
              </div>

              <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={reminderEnabled}
                  onChange={(e) => setReminderEnabled(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600"
                />
                Enviar notificação automática antes do prazo
              </label>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600 dark:border-slate-700 dark:text-slate-300"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 px-5 py-2 text-sm font-semibold text-white hover:brightness-105 disabled:opacity-60"
              >
                {saving ? "Salvando..." : "Salvar Tarefa"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
