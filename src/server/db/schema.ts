import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

/* ------------------------------------------------------------------ */
/* Better Auth (autenticação)                                          */
/* ------------------------------------------------------------------ */

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: ts("created_at").notNull().defaultNow(),
  updatedAt: ts("updated_at").notNull().defaultNow(),
  twoFactorEnabled: boolean("two_factor_enabled").default(false),
  /** Acesso de plataforma. Nunca é definido por formulário: só pelo script protegido. */
  isSuperAdmin: boolean("is_super_admin").notNull().default(false),
});

export const session = pgTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: ts("expires_at").notNull(),
    token: text("token").notNull().unique(),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (t) => [index("session_user_idx").on(t.userId)],
);

export const account = pgTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: ts("access_token_expires_at"),
    refreshTokenExpiresAt: ts("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [index("account_user_idx").on(t.userId)],
);

export const verification = pgTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: ts("expires_at").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [index("verification_identifier_idx").on(t.identifier)],
);

export const twoFactor = pgTable(
  "two_factor",
  {
    id: text("id").primaryKey(),
    secret: text("secret").notNull(),
    backupCodes: text("backup_codes").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    verified: boolean("verified").default(true),
    failedVerificationCount: integer("failed_verification_count").default(0),
    lockedUntil: ts("locked_until"),
  },
  (t) => [index("two_factor_user_idx").on(t.userId), index("two_factor_secret_idx").on(t.secret)],
);

/* ------------------------------------------------------------------ */
/* Plataforma: empresas, vínculos, convites                            */
/* ------------------------------------------------------------------ */

export const companyStatus = pgEnum("company_status", ["active", "suspended"]);
export const memberRole = pgEnum("member_role", ["owner", "attendant"]);

export const companies = pgTable(
  "companies",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    slug: text("slug").notNull().unique(),
    publicBookingEnabled: boolean("public_booking_enabled").notNull().default(false),
    timezone: text("timezone").notNull().default("America/Sao_Paulo"),
    contactName: text("contact_name"),
    contactEmail: text("contact_email"),
    contactPhone: text("contact_phone"),
    status: companyStatus("status").notNull().default("active"),
    suspendedAt: ts("suspended_at"),
    /** Carros atendidos ao mesmo tempo. */
    capacity: smallint("capacity").notNull().default(1),
    /** Intervalo da grade de horários sugeridos (minutos). */
    slotMinutes: smallint("slot_minutes").notNull().default(30),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("companies_status_idx").on(t.status),
    check("companies_capacity_chk", sql`${t.capacity} between 1 and 20`),
  ],
);

export const memberships = pgTable(
  "memberships",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: memberRole("role").notNull(),
    /** Atendente pode operar caixa/financeiro? Dono sempre pode. */
    canCash: boolean("can_cash").notNull().default(false),
    active: boolean("active").notNull().default(true),
    createdAt: ts("created_at").notNull().defaultNow(),
    removedAt: ts("removed_at"),
  },
  (t) => [
    uniqueIndex("memberships_company_user_uq").on(t.companyId, t.userId),
    index("memberships_user_idx").on(t.userId),
  ],
);

export const invitations = pgTable(
  "invitations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    role: memberRole("role").notNull(),
    canCash: boolean("can_cash").notNull().default(false),
    /** SHA-256 do token. O token em texto só existe no link entregue. */
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: ts("expires_at").notNull(),
    acceptedAt: ts("accepted_at"),
    acceptedByUserId: text("accepted_by_user_id").references(() => user.id, { onDelete: "set null" }),
    revokedAt: ts("revoked_at"),
    createdByUserId: text("created_by_user_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("invitations_company_idx").on(t.companyId, t.createdAt)],
);

/* ------------------------------------------------------------------ */
/* Configuração operacional                                            */
/* ------------------------------------------------------------------ */

export const businessHours = pgTable(
  "business_hours",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    /** 0 = domingo ... 6 = sábado */
    weekday: smallint("weekday").notNull(),
    isOpen: boolean("is_open").notNull().default(true),
    /** minutos desde 00:00 no fuso da empresa */
    openMinute: smallint("open_minute").notNull().default(480),
    closeMinute: smallint("close_minute").notNull().default(1080),
  },
  (t) => [
    uniqueIndex("business_hours_company_weekday_uq").on(t.companyId, t.weekday),
    check("business_hours_weekday_chk", sql`${t.weekday} between 0 and 6`),
    check("business_hours_range_chk", sql`${t.openMinute} < ${t.closeMinute}`),
  ],
);

export const scheduleBlocks = pgTable(
  "schedule_blocks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    startsAt: ts("starts_at").notNull(),
    endsAt: ts("ends_at").notNull(),
    reason: text("reason"),
    kind: text("kind").notNull().default("other"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    check("schedule_blocks_kind_chk", sql`${t.kind} in ('holiday', 'day_off', 'commitment', 'other')`),
    index("schedule_blocks_company_range_idx").on(t.companyId, t.startsAt),
    check("schedule_blocks_range_chk", sql`${t.startsAt} < ${t.endsAt}`),
  ],
);

export const serviceKind = pgEnum("service_kind", ["main", "extra"]);

export const services = pgTable(
  "services",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    kind: serviceKind("kind").notNull().default("main"),
    durationMinutes: smallint("duration_minutes").notNull(),
    priceSmallCents: integer("price_small_cents").notNull(),
    priceMediumCents: integer("price_medium_cents").notNull(),
    priceLargeCents: integer("price_large_cents").notNull(),
    active: boolean("active").notNull().default(true),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("services_company_idx").on(t.companyId, t.active),
    check(
      "services_prices_chk",
      sql`${t.priceSmallCents} >= 0 and ${t.priceMediumCents} >= 0 and ${t.priceLargeCents} >= 0`,
    ),
    check("services_duration_chk", sql`${t.durationMinutes} between 0 and 1440`),
  ],
);

/* ------------------------------------------------------------------ */
/* Clientes e veículos                                                 */
/* ------------------------------------------------------------------ */

export const vehicleSize = pgEnum("vehicle_size", ["small", "medium", "large"]);

export const customers = pgTable(
  "customers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** Telefone em E.164 (+5511999998888). Único por empresa. */
    phoneE164: text("phone_e164").notNull(),
    notes: text("notes"),
    address: text("address"),
    /** Última mensagem recebida do cliente (janela de atendimento de 24h). */
    lastInboundAt: ts("last_inbound_at"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("customers_company_phone_uq").on(t.companyId, t.phoneE164),
    index("customers_company_name_idx").on(t.companyId, t.name),
  ],
);

export const vehicles = pgTable(
  "vehicles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    model: text("model").notNull(),
    size: vehicleSize("size").notNull(),
    plate: text("plate"),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("vehicles_company_customer_idx").on(t.companyId, t.customerId)],
);

export const consentStatus = pgEnum("consent_status", ["granted", "revoked"]);

/** Registro (append-only) da autorização do cliente para mensagens automáticas. */
export const consents = pgTable(
  "consents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "cascade" }),
    status: consentStatus("status").notNull(),
    source: text("source").notNull(),
    recordedByUserId: text("recorded_by_user_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("consents_company_customer_idx").on(t.companyId, t.customerId, t.createdAt)],
);

/* ------------------------------------------------------------------ */
/* Atendimentos                                                        */
/* ------------------------------------------------------------------ */

export const appointmentStatus = pgEnum("appointment_status", [
  "scheduled",
  "arrived",
  "washing",
  "ready",
  "delivered",
  "cancelled",
  "no_show",
]);

export const appointments = pgTable(
  "appointments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "restrict" }),
    vehicleId: uuid("vehicle_id")
      .notNull()
      .references(() => vehicles.id, { onDelete: "restrict" }),
    startsAt: ts("starts_at").notNull(),
    endsAt: ts("ends_at").notNull(),
    status: appointmentStatus("status").notNull().default("scheduled"),
    walkIn: boolean("walk_in").notNull().default(false),
    /** Valor combinado (centavos), congelado no momento do agendamento. */
    agreedTotalCents: integer("agreed_total_cents").notNull(),
    notes: text("notes"),
    /** Incrementa a cada remarcação: invalida lembretes antigos. */
    scheduleVersion: integer("schedule_version").notNull().default(1),
    /** Evita atendimentos duplicados por clique duplo. */
    idempotencyKey: text("idempotency_key").notNull(),
    createdByUserId: text("created_by_user_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("appointments_company_idem_uq").on(t.companyId, t.idempotencyKey),
    index("appointments_company_starts_idx").on(t.companyId, t.startsAt),
    index("appointments_company_status_idx").on(t.companyId, t.status),
    index("appointments_company_customer_idx").on(t.companyId, t.customerId),
    index("appointments_company_vehicle_idx").on(t.companyId, t.vehicleId),
    check("appointments_range_chk", sql`${t.startsAt} < ${t.endsAt}`),
    check("appointments_total_chk", sql`${t.agreedTotalCents} >= 0`),
  ],
);

export const appointmentItems = pgTable(
  "appointment_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    appointmentId: uuid("appointment_id")
      .notNull()
      .references(() => appointments.id, { onDelete: "cascade" }),
    serviceId: uuid("service_id").references(() => services.id, { onDelete: "set null" }),
    /** Snapshot: nome, tipo, preço e duração combinados. */
    name: text("name").notNull(),
    kind: serviceKind("kind").notNull(),
    priceCents: integer("price_cents").notNull(),
    durationMinutes: smallint("duration_minutes").notNull(),
  },
  (t) => [index("appointment_items_appt_idx").on(t.appointmentId)],
);

export const appointmentStatusHistory = pgTable(
  "appointment_status_history",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    appointmentId: uuid("appointment_id")
      .notNull()
      .references(() => appointments.id, { onDelete: "cascade" }),
    fromStatus: appointmentStatus("from_status"),
    toStatus: appointmentStatus("to_status").notNull(),
    /** Para remarcações: horário anterior e novo. */
    note: text("note"),
    byUserId: text("by_user_id").references(() => user.id, { onDelete: "set null" }),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [index("appt_history_appt_idx").on(t.appointmentId, t.createdAt)],
);

/* ------------------------------------------------------------------ */
/* Caixa                                                               */
/* ------------------------------------------------------------------ */

export const paymentMethod = pgEnum("payment_method", ["pix", "cash", "card"]);
export const paymentKind = pgEnum("payment_kind", ["payment", "refund"]);

/** Pagamentos nunca são apagados. Correções são estornos (kind = refund). */
export const payments = pgTable(
  "payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    appointmentId: uuid("appointment_id")
      .notNull()
      .references(() => appointments.id, { onDelete: "restrict" }),
    kind: paymentKind("kind").notNull(),
    method: paymentMethod("method").notNull(),
    /** Sempre positivo. Estorno subtrai no cálculo. */
    amountCents: integer("amount_cents").notNull(),
    /** Momento do recebimento (ou do estorno): base do caixa. */
    receivedAt: ts("received_at").notNull(),
    note: text("note"),
    refundOfId: uuid("refund_of_id"),
    byUserId: text("by_user_id").references(() => user.id, { onDelete: "set null" }),
    idempotencyKey: text("idempotency_key").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("payments_company_idem_uq").on(t.companyId, t.idempotencyKey),
    index("payments_company_received_idx").on(t.companyId, t.receivedAt),
    index("payments_appt_idx").on(t.appointmentId),
    check("payments_amount_chk", sql`${t.amountCents} > 0`),
    check(
      "payments_refund_ref_chk",
      sql`(${t.kind} = 'refund') = (${t.refundOfId} is not null)`,
    ),
  ],
);

/* ------------------------------------------------------------------ */
/* WhatsApp                                                            */
/* ------------------------------------------------------------------ */

export const waIntegrationStatus = pgEnum("wa_integration_status", [
  "not_configured",
  "pending",
  "connected",
  "error",
]);

export const whatsappConfigs = pgTable("whatsapp_configs", {
  companyId: uuid("company_id")
    .primaryKey()
    .references(() => companies.id, { onDelete: "cascade" }),
  phoneNumberId: text("phone_number_id").unique(),
  wabaId: text("waba_id"),
  /** Token cifrado (AES-256-GCM) com chave fora do banco. */
  tokenCiphertext: text("token_ciphertext"),
  tokenLast4: text("token_last4"),
  displayPhoneNumber: text("display_phone_number"),
  verifiedName: text("verified_name"),
  status: waIntegrationStatus("status").notNull().default("not_configured"),
  lastError: text("last_error"),
  verifiedAt: ts("verified_at"),
  /** Antecedência do lembrete automático (minutos). */
  reminderLeadMinutes: integer("reminder_lead_minutes").notNull().default(120),
  updatedAt: ts("updated_at").notNull().defaultNow(),
});

export const messageEvent = pgEnum("message_event", [
  "confirmation",
  "reminder",
  "rescheduled",
  "cancelled",
  "ready",
]);

/** Modelos de texto livre para o botão "Abrir WhatsApp". */
export const manualTemplates = pgTable(
  "manual_templates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    event: messageEvent("event").notNull(),
    body: text("body").notNull(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("manual_templates_company_event_uq").on(t.companyId, t.event)],
);

/** Templates sincronizados da conta Meta (status de aprovação vem da Meta). */
export const metaTemplates = pgTable(
  "meta_templates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    language: text("language").notNull(),
    status: text("status").notNull(),
    category: text("category"),
    bodyText: text("body_text"),
    bodyParamCount: smallint("body_param_count").notNull().default(0),
    syncedAt: ts("synced_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("meta_templates_company_name_lang_uq").on(t.companyId, t.name, t.language)],
);

/** Automação por evento: desligada por padrão. */
export const automations = pgTable(
  "automations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    event: messageEvent("event").notNull(),
    enabled: boolean("enabled").notNull().default(false),
    templateName: text("template_name"),
    templateLanguage: text("template_language"),
    /** Variáveis do corpo do template, em ordem ({{1}}, {{2}}, ...). */
    bodyParams: jsonb("body_params").$type<string[]>().notNull().default([]),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("automations_company_event_uq").on(t.companyId, t.event)],
);

export const jobStatus = pgEnum("message_job_status", [
  "scheduled",
  "processing",
  "sent",
  "failed",
  "unknown",
  "cancelled",
  "skipped",
]);

/** Fila persistente de mensagens automáticas. */
export const messageJobs = pgTable(
  "message_jobs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    appointmentId: uuid("appointment_id")
      .notNull()
      .references(() => appointments.id, { onDelete: "cascade" }),
    event: messageEvent("event").notNull(),
    appointmentVersion: integer("appointment_version").notNull(),
    /** empresa:evento:atendimento:versão — impede duplicação. */
    dedupeKey: text("dedupe_key").notNull().unique(),
    scheduledFor: ts("scheduled_for").notNull(),
    status: jobStatus("status").notNull().default("scheduled"),
    attempts: smallint("attempts").notNull().default(0),
    maxAttempts: smallint("max_attempts").notNull().default(3),
    lockedAt: ts("locked_at"),
    reason: text("reason"),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("message_jobs_due_idx").on(t.status, t.scheduledFor),
    index("message_jobs_company_idx").on(t.companyId, t.createdAt),
    index("message_jobs_appt_idx").on(t.appointmentId),
  ],
);

export const deliveryStatus = pgEnum("message_delivery_status", [
  "accepted",
  "delivered",
  "read",
  "failed",
]);

/** Um registro por mensagem aceita pela Meta; status atualizado pelo webhook. */
export const messageLogs = pgTable(
  "message_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    jobId: uuid("job_id").references(() => messageJobs.id, { onDelete: "set null" }),
    appointmentId: uuid("appointment_id").references(() => appointments.id, { onDelete: "set null" }),
    phoneNumberId: text("phone_number_id").notNull(),
    providerMessageId: text("provider_message_id").notNull().unique(),
    templateName: text("template_name"),
    status: deliveryStatus("status").notNull().default("accepted"),
    errorCode: text("error_code"),
    errorTitle: text("error_title"),
    simulated: boolean("simulated").notNull().default(false),
    createdAt: ts("created_at").notNull().defaultNow(),
    updatedAt: ts("updated_at").notNull().defaultNow(),
  },
  (t) => [index("message_logs_company_idx").on(t.companyId, t.createdAt)],
);

/** Deduplicação de eventos recebidos no webhook. */
export const webhookEvents = pgTable("webhook_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  dedupeKey: text("dedupe_key").notNull().unique(),
  companyId: uuid("company_id").references(() => companies.id, { onDelete: "cascade" }),
  receivedAt: ts("received_at").notNull().defaultNow(),
});

/* ------------------------------------------------------------------ */
/* Auditoria                                                           */
/* ------------------------------------------------------------------ */

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id").references(() => companies.id, { onDelete: "set null" }),
    actorUserId: text("actor_user_id").references(() => user.id, { onDelete: "set null" }),
    /** platform = ação do Super Admin; tenant = ação dentro da empresa; system = job */
    scope: text("scope").notNull(),
    action: text("action").notNull(),
    targetType: text("target_type"),
    targetId: text("target_id"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("audit_logs_company_idx").on(t.companyId, t.createdAt),
    index("audit_logs_scope_idx").on(t.scope, t.createdAt),
  ],
);

/* ------------------------------------------------------------------ */
/* Modo suporte: Super Admin dentro de um lava-jato                     */
/* ------------------------------------------------------------------ */

/**
 * Acesso temporário do Super Admin a um lava-jato, com poderes de dono.
 * O id vai num cookie httpOnly; o servidor sempre revalida aqui (dono do
 * registro, validade, encerramento) e o usuário precisa continuar Super Admin.
 */
export const supportSessions = pgTable(
  "support_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    superAdminUserId: text("super_admin_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    companyId: uuid("company_id")
      .notNull()
      .references(() => companies.id, { onDelete: "cascade" }),
    createdAt: ts("created_at").notNull().defaultNow(),
    expiresAt: ts("expires_at").notNull(),
    endedAt: ts("ended_at"),
  },
  (t) => [index("support_sessions_user_idx").on(t.superAdminUserId, t.createdAt)],
);

export const publicBookingRequests = pgTable("public_booking_requests", {
  id: uuid("id").primaryKey().defaultRandom(),
  companyId: uuid("company_id").notNull().references(() => companies.id, { onDelete: "cascade" }),
  serviceId: uuid("service_id").notNull().references(() => services.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  phone: text("phone").notNull(),
  startsAt: ts("starts_at").notNull(),
  handled: boolean("handled").notNull().default(false),
  createdAt: ts("created_at").notNull().defaultNow(),
}, (t) => [
  index("public_booking_company_created_idx").on(t.companyId, t.createdAt),
  uniqueIndex("public_booking_dedupe_idx").on(t.companyId, t.serviceId, t.phone, t.startsAt),
]);
