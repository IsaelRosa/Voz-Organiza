"use client";

import React, { useMemo, useState } from "react";
import {
  ShoppingCart,
  Plus,
  Check,
  Trash2,
  Edit3,
  X,
  FolderPlus,
  Sparkles,
  CheckCheck,
} from "lucide-react";
import type { ShoppingItem, ShoppingList } from "@/types/app";

interface ShoppingModuleProps {
  lists: ShoppingList[];
  items: ShoppingItem[];
  initialListId?: number;
  onRefresh: () => Promise<void>;
}

const CATEGORIES = [
  "Alimentação",
  "Hortifruti",
  "Limpeza",
  "Higiene",
  "Bebidas",
  "Outros",
];

function formatQty(qty: number, unit: string) {
  const q = Number.isInteger(qty) ? String(qty) : String(qty).replace(".", ",");
  if (unit === "un") return qty === 1 ? "1 un" : `${q} un`;
  return `${q} ${unit}`;
}

export function ShoppingModule({
  lists,
  items,
  initialListId,
  onRefresh,
}: ShoppingModuleProps) {
  const [activeListId, setActiveListId] = useState<number>(
    () => initialListId ?? lists.find((l) => l.isDefault)?.id ?? lists[0]?.id ?? 0
  );
  const [quickInput, setQuickInput] = useState("");
  const [adding, setAdding] = useState(false);

  // Create new list modal
  const [newListOpen, setNewListOpen] = useState(false);
  const [newListName, setNewListName] = useState("");

  // Edit item modal
  const [editingItem, setEditingItem] = useState<ShoppingItem | null>(null);
  const [editName, setEditName] = useState("");
  const [editQty, setEditQty] = useState("1");
  const [editUnit, setEditUnit] = useState("un");
  const [editCategory, setEditCategory] = useState("Alimentação");

  // Confirm clear list
  const [confirmClearMode, setConfirmClearMode] = useState<
    "purchased" | "all" | null
  >(null);

  const resolvedListId =
    lists.some((l) => l.id === activeListId)
      ? activeListId
      : lists.find((l) => l.isDefault)?.id || lists[0]?.id || 0;

  const activeList = lists.find((l) => l.id === resolvedListId);

  const listItems = useMemo(
    () => items.filter((i) => i.listId === resolvedListId),
    [items, resolvedListId]
  );

  const pendingItems = useMemo(
    () => listItems.filter((i) => !i.isPurchased),
    [listItems]
  );

  const purchasedItems = useMemo(
    () => listItems.filter((i) => i.isPurchased),
    [listItems]
  );

  const pendingGrouped = useMemo(() => {
    const map = new Map<string, ShoppingItem[]>();
    for (const item of pendingItems) {
      const cat = item.category || "Outros";
      const arr = map.get(cat) || [];
      arr.push(item);
      map.set(cat, arr);
    }
    return Array.from(map.entries());
  }, [pendingItems]);

  async function handleQuickAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!quickInput.trim() || !resolvedListId) return;
    setAdding(true);
    try {
      await fetch("/api/shopping/items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          listId: resolvedListId,
          name: quickInput.trim(),
        }),
      });
      setQuickInput("");
      await onRefresh();
    } finally {
      setAdding(false);
    }
  }

  async function handleTogglePurchased(item: ShoppingItem) {
    await fetch(`/api/shopping/items/${item.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isPurchased: !item.isPurchased }),
    });
    await onRefresh();
  }

  async function handleDeleteItem(itemId: number) {
    await fetch(`/api/shopping/items/${itemId}`, { method: "DELETE" });
    await onRefresh();
  }

  async function handleCreateList(e: React.FormEvent) {
    e.preventDefault();
    if (!newListName.trim()) return;
    const res = await fetch("/api/shopping/lists", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: newListName.trim() }),
    });
    const data = await res.json();
    if (res.ok && data.list) {
      setActiveListId(data.list.id);
      setNewListName("");
      setNewListOpen(false);
      await onRefresh();
    }
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingItem || !editName.trim()) return;
    await fetch(`/api/shopping/items/${editingItem.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: editName.trim(),
        quantity: Number(editQty.replace(",", ".")) || 1,
        unit: editUnit.trim() || "un",
        category: editCategory,
      }),
    });
    setEditingItem(null);
    await onRefresh();
  }

  async function handleClearConfirm() {
    if (!confirmClearMode || !resolvedListId) return;
    await fetch(
      `/api/shopping/items?listId=${resolvedListId}&mode=${confirmClearMode}`,
      { method: "DELETE" }
    );
    setConfirmClearMode(null);
    await onRefresh();
  }

  async function handleDeleteCustomList(listId: number) {
    const res = await fetch(`/api/shopping/lists/${listId}`, {
      method: "DELETE",
    });
    if (res.ok) {
      await onRefresh();
    }
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white sm:text-2xl">
            Listas de Compras
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Itens organizados por categoria, com reconhecimento automático de
            quantidades.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setNewListOpen(true)}
          className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <FolderPlus className="h-4 w-4 text-blue-600" />
          Nova Lista
        </button>
      </div>

      {/* Multi-list Tabs */}
      <div className="flex flex-wrap items-center gap-2">
        {lists.map((list) => {
          const count = items.filter(
            (i) => i.listId === list.id && !i.isPurchased
          ).length;
          const active = list.id === resolvedListId;
          return (
            <div key={list.id} className="inline-flex items-center">
              <button
                type="button"
                onClick={() => setActiveListId(list.id)}
                className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
                  active
                    ? "bg-gradient-to-r from-blue-600 to-violet-600 text-white shadow-md shadow-blue-600/20"
                    : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300"
                }`}
              >
                <ShoppingCart className="h-3.5 w-3.5" />
                {list.name}
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] ${
                    active
                      ? "bg-white/20 text-white"
                      : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                  }`}
                >
                  {count}
                </span>
              </button>
              {!list.isDefault && active && (
                <button
                  type="button"
                  onClick={() => handleDeleteCustomList(list.id)}
                  title="Excluir lista personalizada"
                  className="ml-1 rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          );
        })}
      </div>

      {/* Smart Add Bar */}
      <form
        onSubmit={handleQuickAdd}
        className="flex items-center gap-2 rounded-2xl border border-slate-200/90 bg-white p-3 shadow-sm dark:border-slate-800 dark:bg-slate-900"
      >
        <Sparkles className="ml-1 h-4 w-4 shrink-0 text-violet-500" />
        <input
          type="text"
          value={quickInput}
          onChange={(e) => setQuickInput(e.target.value)}
          placeholder='Adicionar item (ex.: "2 litros de leite", "1 pacote de café", "detergente")...'
          className="flex-1 bg-transparent px-2 py-1.5 text-sm text-slate-900 outline-none placeholder:text-slate-400 dark:text-white"
        />
        <button
          type="submit"
          disabled={!quickInput.trim() || adding}
          className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-blue-700 disabled:opacity-50"
        >
          <Plus className="h-4 w-4" />
          Adicionar
        </button>
      </form>

      {/* Pending Items Grouped by Category */}
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-8">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              A Comprar ({pendingItems.length})
            </h3>
            {listItems.length > 0 && (
              <button
                type="button"
                onClick={() => setConfirmClearMode("all")}
                className="text-xs font-medium text-red-500 hover:underline"
              >
                Limpar lista inteira
              </button>
            )}
          </div>

          {pendingItems.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-10 text-center dark:border-slate-800 dark:bg-slate-900">
              <ShoppingCart className="mx-auto mb-2 h-8 w-8 text-slate-300 dark:text-slate-600" />
              <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
                Nenhum item pendente em {activeList?.name}
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Fale: &ldquo;Adicione arroz, feijão e leite à lista do
                supermercado&rdquo;.
              </p>
            </div>
          ) : (
            pendingGrouped.map(([category, catItems]) => (
              <div
                key={category}
                className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50/70 px-4 py-2.5 dark:border-slate-800 dark:bg-slate-800/40">
                  <span className="font-display text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                    {category}
                  </span>
                  <span className="text-xs text-slate-400">
                    {catItems.length}{" "}
                    {catItems.length === 1 ? "item" : "itens"}
                  </span>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {catItems.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-3 px-4 py-3 transition hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                    >
                      <button
                        type="button"
                        onClick={() => handleTogglePurchased(item)}
                        className="flex flex-1 items-center gap-3 text-left"
                      >
                        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md border-2 border-slate-300 transition hover:border-blue-500 dark:border-slate-600" />
                        <div>
                          <p className="text-sm font-semibold text-slate-900 dark:text-white">
                            {item.name}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {formatQty(item.quantity, item.unit)}
                          </p>
                        </div>
                      </button>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingItem(item);
                            setEditName(item.name);
                            setEditQty(String(item.quantity));
                            setEditUnit(item.unit);
                            setEditCategory(item.category);
                          }}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-blue-600 dark:hover:bg-slate-800"
                          title="Editar produto"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteItem(item.id)}
                          className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                          title="Remover produto"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>

        {/* Purchased Items Column */}
        <div className="space-y-3 lg:col-span-4">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-sm font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Comprados ({purchasedItems.length})
            </h3>
            {purchasedItems.length > 0 && (
              <button
                type="button"
                onClick={() => setConfirmClearMode("purchased")}
                className="text-xs font-medium text-slate-500 hover:text-red-600"
              >
                Limpar comprados
              </button>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200/90 bg-white p-3 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            {purchasedItems.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">
                <CheckCheck className="mx-auto mb-1.5 h-6 w-6 text-slate-300 dark:text-slate-700" />
                Marque os itens conforme for colocando no carrinho.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {purchasedItems.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 py-2.5"
                  >
                    <button
                      type="button"
                      onClick={() => handleTogglePurchased(item)}
                      className="flex flex-1 items-center gap-2.5 text-left opacity-70 transition hover:opacity-100"
                    >
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-emerald-500 text-white">
                        <Check className="h-3.5 w-3.5" />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-slate-600 line-through dark:text-slate-400">
                          {item.name}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {formatQty(item.quantity, item.unit)}
                        </p>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteItem(item.id)}
                      className="rounded-lg p-1 text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* New List Modal */}
      {newListOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleCreateList}
            className="w-full max-w-sm rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="mb-4 flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Nova Lista de Compras
              </h3>
              <button
                type="button"
                onClick={() => setNewListOpen(false)}
                className="rounded-lg p-1 text-slate-400"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <input
              type="text"
              required
              autoFocus
              value={newListName}
              onChange={(e) => setNewListName(e.target.value)}
              placeholder="Ex.: Churrasco, Feira, Material Escolar..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setNewListOpen(false)}
                className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
              >
                Criar Lista
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Item Modal */}
      {editingItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleSaveEdit}
            className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="mb-4 flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                Editar Produto
              </h3>
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                className="rounded-lg p-1 text-slate-400"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Nome do produto
                </label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Quantidade
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min="0.5"
                    value={editQty}
                    onChange={(e) => setEditQty(e.target.value)}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Unidade
                  </label>
                  <input
                    type="text"
                    value={editUnit}
                    onChange={(e) => setEditUnit(e.target.value)}
                    placeholder="un, litros, kg, pacote"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Categoria
                </label>
                <select
                  value={editCategory}
                  onChange={(e) => setEditCategory(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm outline-none focus:border-blue-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
              >
                Salvar
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Confirm Clear Modal */}
      {confirmClearMode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-sm rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              Confirmar limpeza
            </h3>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
              {confirmClearMode === "all"
                ? `Deseja remover TODOS os itens da lista "${activeList?.name}"?`
                : `Deseja remover todos os itens já comprados de "${activeList?.name}"?`}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmClearMode(null)}
                className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleClearConfirm}
                className="rounded-xl bg-red-600 px-4 py-2 text-xs font-semibold text-white hover:bg-red-700"
              >
                Confirmar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
