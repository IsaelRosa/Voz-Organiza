import {
  pgTable,
  serial,
  text,
  integer,
  boolean,
  timestamp,
  jsonb,
  doublePrecision,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export interface PendingSlotState {
  type: "create_appointment" | "update_appointment_topic" | "create_task" | "add_shopping_items";
  missingField: "time" | "date" | "topic" | "title" | "items";
  draft: {
    appointmentId?: number;
    shoppingListId?: number;
    dueAtIso?: string;
    title?: string;
    description?: string | null;
    dateIso?: string;
    timeStr?: string;
    durationMinutes?: number;
    location?: string | null;
    participants?: string[];
    category?: string;
    priority?: "baixa" | "media" | "alta";
    taskCategory?: "pessoal" | "profissional";
  };
  createdAt: string;
}

export interface PendingConfirmationState {
  action:
    | "cancel_appointment"
    | "cancel_multiple_appointments"
    | "clear_shopping_list"
    | "delete_shopping_list";
  description: string;
  targetIds: number[];
  targetListId?: number;
  createdAt: string;
}

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  timezone: text("timezone").notNull().default("America/Sao_Paulo"),
  themePreference: text("theme_preference").notNull().default("light"),
  ttsEnabled: boolean("tts_enabled").notNull().default(true),
  phoneNumber: text("phone_number"),
  whatsappOptIn: boolean("whatsapp_opt_in").notNull().default(false),
  smsOptIn: boolean("sms_opt_in").notNull().default(false),
  defaultReminderOffsets: jsonb("default_reminder_offsets")
    .$type<number[]>()
    .notNull()
    .default([1440, 60, 15]),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const appointments = pgTable("appointments", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  description: text("description"),
  startAt: timestamp("start_at", { withTimezone: true }).notNull(),
  endAt: timestamp("end_at", { withTimezone: true }).notNull(),
  durationMinutes: integer("duration_minutes").notNull().default(60),
  location: text("location"),
  participants: jsonb("participants").$type<string[]>().notNull().default([]),
  category: text("category").notNull().default("geral"),
  reminderOffsets: jsonb("reminder_offsets")
    .$type<number[]>()
    .notNull()
    .default([1440, 60, 15]),
  status: text("status").notNull().default("scheduled"),
  source: text("source").notNull().default("manual"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const tasks = pgTable("tasks", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  description: text("description"),
  category: text("category").notNull().default("pessoal"),
  priority: text("priority").notNull().default("media"),
  dueAt: timestamp("due_at", { withTimezone: true }),
  reminderEnabled: boolean("reminder_enabled").notNull().default(true),
  reminderOffsets: jsonb("reminder_offsets")
    .$type<number[]>()
    .notNull()
    .default([60, 15]),
  status: text("status").notNull().default("pendente"),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  source: text("source").notNull().default("manual"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const shoppingLists = pgTable("shopping_lists", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  icon: text("icon").notNull().default("shopping-cart"),
  isDefault: boolean("is_default").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const shoppingItems = pgTable("shopping_items", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  listId: integer("list_id")
    .notNull()
    .references(() => shoppingLists.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  normalizedName: text("normalized_name").notNull(),
  quantity: doublePrecision("quantity").notNull().default(1),
  unit: text("unit").notNull().default("un"),
  category: text("category").notNull().default("Outros"),
  isPurchased: boolean("is_purchased").notNull().default(false),
  purchasedAt: timestamp("purchased_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const conversationTurns = pgTable("conversation_turns", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  role: text("role").notNull(),
  inputMode: text("input_mode").notNull().default("text"),
  content: text("content").notNull(),
  intent: text("intent"),
  actionSummary: jsonb("action_summary").$type<Record<string, unknown> | null>(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const assistantContext = pgTable("assistant_context", {
  userId: integer("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  lastShoppingListId: integer("last_shopping_list_id"),
  lastAppointmentId: integer("last_appointment_id"),
  lastTaskId: integer("last_task_id"),
  pendingSlot: jsonb("pending_slot").$type<PendingSlotState | null>(),
  pendingConfirmation: jsonb("pending_confirmation").$type<PendingConfirmationState | null>(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const pushSubscriptions = pgTable("push_subscriptions", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  endpoint: text("endpoint").notNull(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  userAgent: text("user_agent"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const telegramConnections = pgTable("telegram_connections", {
  userId: integer("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  botId: text("bot_id").notNull(),
  chatId: text("chat_id").notNull(),
  linkedAt: timestamp("linked_at", { withTimezone: true }).defaultNow().notNull(),
  lastTestAt: timestamp("last_test_at", { withTimezone: true }),
}, (table) => [uniqueIndex("telegram_connection_bot_chat_unique").on(table.botId, table.chatId)]);

export const telegramLinkCodes = pgTable("telegram_link_codes", {
  userId: integer("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  botId: text("bot_id").notNull(),
  codeHash: text("code_hash").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

export const notifications = pgTable("notifications", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  entityType: text("entity_type").notNull(),
  entityId: integer("entity_id"),
  offsetMinutes: integer("offset_minutes").notNull().default(0),
  title: text("title").notNull(),
  message: text("message").notNull(),
  scheduledFor: timestamp("scheduled_for", { withTimezone: true }).notNull(),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  readAt: timestamp("read_at", { withTimezone: true }),
  channel: text("channel").notNull().default("push"),
  deliveryStatus: text("delivery_status").notNull().default("scheduled"),
  deliveryLog: text("delivery_log"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const appSettings = pgTable("app_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});
