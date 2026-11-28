export interface AppUser {
  id: number;
  name: string;
  email: string;
  timezone: string;
  themePreference: "light" | "dark";
  ttsEnabled: boolean;
  phoneNumber: string | null;
  whatsappOptIn: boolean;
  smsOptIn: boolean;
  defaultReminderOffsets: number[];
}

export interface ServerCapabilities {
  aiEnhanced: boolean;
  messaging: {
    whatsappAvailable: boolean;
    smsAvailable: boolean;
    providers: {
      twilioSms: boolean;
      twilioWhatsapp: boolean;
      metaWhatsapp: boolean;
    };
  };
}

export interface AppointmentItem {
  id: number;
  userId: number;
  title: string;
  description: string | null;
  startAt: string;
  endAt: string;
  durationMinutes: number;
  location: string | null;
  participants: string[];
  category: "reuniao" | "consulta" | "pessoal" | "geral" | string;
  reminderOffsets: number[];
  status: "scheduled" | "cancelled" | "completed" | string;
  source: string;
  createdAt: string;
}

export interface TaskItem {
  id: number;
  userId: number;
  title: string;
  description: string | null;
  category: "pessoal" | "profissional" | string;
  priority: "baixa" | "media" | "alta" | string;
  dueAt: string | null;
  reminderEnabled: boolean;
  reminderOffsets: number[];
  status: "pendente" | "concluida" | string;
  completedAt: string | null;
  source: string;
  createdAt: string;
}

export interface ShoppingList {
  id: number;
  userId: number;
  name: string;
  icon: string;
  isDefault: boolean;
  createdAt: string;
}

export interface ShoppingItem {
  id: number;
  userId: number;
  listId: number;
  name: string;
  normalizedName: string;
  quantity: number;
  unit: string;
  category: string;
  isPurchased: boolean;
  purchasedAt: string | null;
  createdAt: string;
}

export interface ConversationTurn {
  id: number;
  userId: number;
  role: "user" | "assistant" | string;
  inputMode: "voice" | "text" | string;
  content: string;
  intent: string | null;
  actionSummary: {
    type?: string;
    navigateTab?: ActiveTab;
    affectedIds?: number[];
    details?: Record<string, unknown>;
  } | null;
  createdAt: string;
}

export interface NotificationItem {
  id: number;
  userId: number;
  entityType: string;
  entityId: number | null;
  offsetMinutes: number;
  title: string;
  message: string;
  scheduledFor: string;
  sentAt: string | null;
  readAt: string | null;
  channel: string;
  deliveryStatus: string;
  deliveryLog: string | null;
  createdAt: string;
}

export type ActiveTab = "inicio" | "agenda" | "compras" | "tarefas" | "config";
