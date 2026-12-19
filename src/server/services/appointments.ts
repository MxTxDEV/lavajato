import { and, asc, desc, eq, gt, gte, inArray, lt, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { db, type DbOrTx, type Tx } from "../db";
import {
  appointmentItems,
  appointmentStatusHistory,
  appointments,
  businessHours,
  companies,
  customers,
  messageJobs,
  messageLogs,
  payments,
  scheduleBlocks,
  services,
  user,
  vehicles,
} from "../db/schema";
import type { TenantContext } from "../context";
import { AppError, conflict, invalid, isUniqueViolation, notFound } from "../errors";
import { createCustomer, customerSchema } from "./customers";
import { auditTenant } from "../audit";
import {
  onAppointmentArrived,
  onAppointmentCancelled,
  onAppointmentCreated,
  onAppointmentReady,
  onAppointmentRescheduled,
} from "../whatsapp/queue";
import type { AppointmentStatus } from "@/lib/labels";
import {
  addDaysToKey,
  dayRangeUtc,
  isDateKey,
  fmtDateTime,
  hhmmToMinutes,
  localDateKey,
  minutesOfDay,
  minutesToHHMM,
  weekdayOfKey,
  zonedDateTimeToUtc,
} from "@/lib/time";

/** Status que ocupam a capacidade (vaga de lavagem). */
export const OCCUPYING: AppointmentStatus[] = ["scheduled", "arrived", "washing"];

export const NEXT_STATUS: Partial<Record<AppointmentStatus, AppointmentStatus>> = {
  scheduled: "arrived",
  arrived: "washing",
  washing: "ready",
  ready: "delivered",
};

export const ALLOWED_TRANSITIONS: Record<AppointmentStatus, AppointmentStatus[]> = {
  scheduled: ["arrived", "cancelled", "no_show"],
  arrived: ["washing", "cancelled", "scheduled"],
  washing: ["ready", "arrived"],
  ready: ["delivered", "washing"],
  delivered: [],
  cancelled: [],
  no_show: [],
};

export const ACTION_LABEL: Partial<Record<AppointmentStatus, string>> = {
  arrived: "Registrar chegada",
  washing: "Iniciar lavagem",
  ready: "Marcar como pronto",
  delivered: "Entregar",
};

const sizePrice = {
  small: "priceSmallCents",
  medium: "priceMediumCents",
  large: "priceLargeCents",
} as const;

export const createAppointmentSchema = z.object({
  customerId: z.string().uuid().optional(),
  vehicleId: z.string().uuid().optional(),
  quickCustomer: customerSchema.pick({ name: true, phone: true, address: true }).extend({
    vehicleSize: z.enum(["small", "medium", "large"]),
    vehicleModel: z.string().trim().max(60, "Use até 60 caracteres no modelo.").optional(),
    consent: z.boolean().optional(),
  }).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida").optional(),
  time: z.string().regex(/^\d{1,2}:\d{2}$/, "Horário inválido").optional(),
  serviceIds: z.array(z.string().uuid()).min(1, "Escolha ao menos um serviço"),
  extraIds: z.array(z.string().uuid()).default([]),
  notes: z.string().trim().max(500).optional(),
  walkIn: z.boolean().default(false),
  idempotencyKey: z.string().min(8).max(100),
}).refine(
  (i) => i.quickCustomer ? !i.customerId && !i.vehicleId : !!i.customerId && !!i.vehicleId,
  "Escolha um cliente com veículo ou preencha o cadastro rápido.",
);

export async function lockCompany(tx: Tx, companyId: string) {
  const [c] = await tx.select().from(companies).where(eq(companies.id, companyId)).for("update");
  if (!c) throw notFound();
  if (c.status !== "active") throw new AppError("SUSPENDED", "Este lava-jato está suspenso.");
  return c;
}

/**
 * Verifica horário de funcionamento, bloqueios e capacidade simultânea.
 * Deve ser chamada com a empresa travada (lockCompany) para evitar reservas concorrentes.
 */
export async function assertSlotAvailable(
  tx: Tx,
  company: typeof companies.$inferSelect,
  startsAt: Date,
  endsAt: Date,
  opts: { excludeId?: string; checkHours: boolean },
) {
  const tz = company.timezone;
  if (opts.checkHours) {
    const key = localDateKey(startsAt, tz);
    if (localDateKey(new Date(endsAt.getTime() - 1), tz) !== key) {
      throw conflict("O atendimento precisa terminar no mesmo dia.");
    }
    const [h] = await tx
      .select()
      .from(businessHours)
      .where(and(eq(businessHours.companyId, company.id), eq(businessHours.weekday, weekdayOfKey(key))));
    if (!h || !h.isOpen) throw conflict("O lava-jato não abre neste dia.");
    const s = minutesOfDay(startsAt, tz);
    const e = s + Math.round((endsAt.getTime() - startsAt.getTime()) / 60000);
    if (s < h.openMinute || e > h.closeMinute) {
      throw conflict(
        `Fora do horário de funcionamento (${minutesToHHMM(h.openMinute)}–${minutesToHHMM(h.closeMinute)}).`,
      );
    }
  }
  const [block] = await tx
    .select()
    .from(scheduleBlocks)
    .where(
      and(
        eq(scheduleBlocks.companyId, company.id),
        lt(scheduleBlocks.startsAt, endsAt),
        gt(scheduleBlocks.endsAt, startsAt),
      ),
    )
    .limit(1);
  if (block) throw conflict(`Horário bloqueado${block.reason ? `: ${block.reason}` : ""}.`);

  const overlapping = await tx
    .select({ id: appointments.id, startsAt: appointments.startsAt, endsAt: appointments.endsAt })
    .from(appointments)
    .where(
      and(
        eq(appointments.companyId, company.id),
        inArray(appointments.status, OCCUPYING),
        lt(appointments.startsAt, endsAt),
        gt(appointments.endsAt, startsAt),
        opts.excludeId ? ne(appointments.id, opts.excludeId) : undefined,
      ),
    );
  // Maior número de carros simultâneos dentro do intervalo pedido.
  const points = [startsAt.getTime(), ...overlapping.map((o) => o.startsAt.getTime())].filter(
    (p) => p >= startsAt.getTime() && p < endsAt.getTime(),
  );
  let peak = 0;
  for (const p of points) {
    const n = overlapping.filter((o) => o.startsAt.getTime() <= p && o.endsAt.getTime() > p).length;
    peak = Math.max(peak, n);
  }
  if (peak + 1 > company.capacity) {
    throw conflict(
      company.capacity === 1
        ? "Já existe um carro neste horário. Escolha outro horário."
        : `Capacidade de ${company.capacity} carros ocupada neste horário.`,
    );
  }
}

/** Calcula itens com preço/duração do porte do veículo — snapshot gravado no atendimento. */
async function buildItems(
  tx: DbOrTx,
  companyId: string,
  size: "small" | "medium" | "large",
  serviceIds: string[],
  extraIds: string[],
) {
  const ids = [...new Set([...serviceIds, ...extraIds])];
  const rows = await tx
    .select()
    .from(services)
    .where(and(eq(services.companyId, companyId), inArray(services.id, ids), eq(services.active, true)));
  if (rows.length !== ids.length) throw invalid("Serviço inválido ou desativado.");
  const items = rows.map((s) => ({
    serviceId: s.id,
    name: s.name,
    kind: s.kind,
    priceCents: s[sizePrice[size]],
    durationMinutes: s.durationMinutes,
  }));
  if (!items.some((i) => i.kind === "main")) throw invalid("Escolha ao menos um serviço principal.");
  const total = items.reduce((a, i) => a + i.priceCents, 0);
  const duration = Math.max(
    15,
    items.reduce((a, i) => a + i.durationMinutes, 0),
  );
  return { items, total, duration };
}

async function addHistory(
  tx: DbOrTx,
  ctx: TenantContext,
  appointmentId: string,
  from: AppointmentStatus | null,
  to: AppointmentStatus,
  note?: string,
) {
  await tx.insert(appointmentStatusHistory).values({
    companyId: ctx.companyId,
    appointmentId,
    fromStatus: from,
    toStatus: to,
    note,
    byUserId: ctx.userId,
  });
}

export async function createAppointment(ctx: TenantContext, raw: z.input<typeof createAppointmentSchema>) {
  const input = createAppointmentSchema.parse(raw);

  const existing = await findByIdempotency(ctx.companyId, input.idempotencyKey);
  if (existing) return { appointment: existing, duplicate: true };

  try {
    const appointment = await db.transaction(async (tx) => {
      const company = await lockCompany(tx, ctx.companyId);
      // Rechecagem sob o lock: um clique duplo concorrente pode ter acabado de gravar.
      const [already] = await tx
        .select()
        .from(appointments)
        .where(and(eq(appointments.companyId, ctx.companyId), eq(appointments.idempotencyKey, input.idempotencyKey)));
      if (already) return { appt: already, dup: true };
      let customerId: string;
      let vehicle: typeof vehicles.$inferSelect | undefined;
      if (input.quickCustomer) {
        const q = input.quickCustomer;
        // Mesma transação da reserva: vagas ocupadas ou formulários inválidos não deixam cadastros órfãos.
        const created = await createCustomer(ctx, {
          name: q.name, phone: q.phone, address: q.address,
          vehicle: { model: q.vehicleModel || "Modelo não informado", size: q.vehicleSize },
          consent: q.consent,
        }, tx);
        customerId = created.customer.id;
        vehicle = created.vehicle;
      } else {
        if (!input.customerId || !input.vehicleId) throw invalid("Selecione um cliente e um veículo.");
        customerId = input.customerId;
        [vehicle] = await tx.select().from(vehicles).where(and(
          eq(vehicles.id, input.vehicleId), eq(vehicles.companyId, ctx.companyId), eq(vehicles.customerId, customerId),
        ));
      }
      if (!vehicle) throw notFound("Veículo não encontrado para este cliente.");

      const { items, total, duration } = await buildItems(
        tx,
        ctx.companyId,
        vehicle.size,
        input.serviceIds,
        input.extraIds,
      );

      let startsAt: Date;
      if (input.walkIn) {
        startsAt = new Date(Math.floor(Date.now() / 60000) * 60000);
      } else {
        if (!isDateKey(input.date) || !input.time || hhmmToMinutes(input.time) === null) {
          throw invalid("Informe data e horário.");
        }
        startsAt = zonedDateTimeToUtc(input.date, input.time, company.timezone);
        if (startsAt.getTime() < Date.now() - 5 * 60000) throw invalid("Este horário já passou.");
      }
      const endsAt = new Date(startsAt.getTime() + duration * 60000);
      await assertSlotAvailable(tx, company, startsAt, endsAt, { checkHours: !input.walkIn });

      const status: AppointmentStatus = input.walkIn ? "arrived" : "scheduled";
      const [appt] = await tx
        .insert(appointments)
        .values({
          companyId: ctx.companyId,
          customerId,
          vehicleId: vehicle.id,
          startsAt,
          endsAt,
          status,
          walkIn: input.walkIn,
          agreedTotalCents: total,
          notes: input.notes || null,
          idempotencyKey: input.idempotencyKey,
          createdByUserId: ctx.userId,
        })
        .returning();
      await tx.insert(appointmentItems).values(
        items.map((i) => ({ ...i, appointmentId: appt.id, companyId: ctx.companyId })),
      );
      await addHistory(tx, ctx, appt.id, null, status, input.walkIn ? "Chegada sem agendamento" : undefined);
      await onAppointmentCreated(tx, appt);
      return { appt, dup: false };
    });
    return { appointment: appointment.appt, duplicate: appointment.dup };
  } catch (err) {
    if (isUniqueViolation(err, "appointments_company_idem_uq")) {
      const again = await findByIdempotency(ctx.companyId, input.idempotencyKey);
      if (again) return { appointment: again, duplicate: true };
    }
    throw err;
  }
}

async function findByIdempotency(companyId: string, key: string) {
  const [a] = await db
    .select()
    .from(appointments)
    .where(and(eq(appointments.companyId, companyId), eq(appointments.idempotencyKey, key)));
  return a ?? null;
}

async function lockAppointment(tx: Tx, ctx: TenantContext, id: string) {
  const [a] = await tx
    .select()
    .from(appointments)
    .where(and(eq(appointments.id, id), eq(appointments.companyId, ctx.companyId)))
    .for("update");
  if (!a) throw notFound("Atendimento não encontrado.");
  return a;
}

/**
 * Muda o status. `expectedFrom` protege contra toque duplo:
 * se o status já for o destino, retorna sem erro (idempotente).
 */
export async function changeStatus(
  ctx: TenantContext,
  id: string,
  to: AppointmentStatus,
  opts: { expectedFrom?: AppointmentStatus; note?: string } = {},
) {
  return db.transaction(async (tx) => {
    await lockCompany(tx, ctx.companyId);
    const a = await lockAppointment(tx, ctx, id);
    if (a.status === to) return a;
    if (opts.expectedFrom && a.status !== opts.expectedFrom) {
      throw conflict("Este atendimento foi atualizado por outra pessoa. Recarregue a tela.");
    }
    if (!ALLOWED_TRANSITIONS[a.status].includes(to)) {
      throw conflict("Mudança de status não permitida.");
    }
    if (to === "scheduled") {
      // desfazer chegada: volta ao horário original, que ainda precisa caber
      const company = await lockCompany(tx, ctx.companyId);
      await assertSlotAvailable(tx, company, a.startsAt, a.endsAt, { excludeId: a.id, checkHours: false });
    }
    const [updated] = await tx
      .update(appointments)
      .set({ status: to, updatedAt: new Date() })
      .where(and(eq(appointments.id, a.id), eq(appointments.companyId, ctx.companyId)))
      .returning();
    await addHistory(tx, ctx, a.id, a.status, to, opts.note?.slice(0, 300));
    if (to === "arrived") await onAppointmentArrived(tx, updated);
    if (to === "ready") await onAppointmentReady(tx, updated);
    if (to === "cancelled") await onAppointmentCancelled(tx, updated, a.status === "scheduled");
    if (to === "no_show") await onAppointmentCancelled(tx, updated, false);
    return updated;
  });
}

export async function rescheduleAppointment(ctx: TenantContext, id: string, date: string, time: string) {
  if (!isDateKey(date) || hhmmToMinutes(time) === null) throw invalid("Data ou horário inválido.");
  return db.transaction(async (tx) => {
    const company = await lockCompany(tx, ctx.companyId);
    const a = await lockAppointment(tx, ctx, id);
    if (a.status !== "scheduled") throw conflict("Só é possível remarcar atendimentos agendados.");
    const startsAt = zonedDateTimeToUtc(date, time, company.timezone);
    if (startsAt.getTime() < Date.now() - 5 * 60000) throw invalid("Este horário já passou.");
    if (startsAt.getTime() === a.startsAt.getTime()) return a;
    const endsAt = new Date(startsAt.getTime() + (a.endsAt.getTime() - a.startsAt.getTime()));
    await assertSlotAvailable(tx, company, startsAt, endsAt, { excludeId: a.id, checkHours: true });
    const [updated] = await tx
      .update(appointments)
      .set({ startsAt, endsAt, scheduleVersion: a.scheduleVersion + 1, updatedAt: new Date() })
      .where(eq(appointments.id, a.id))
      .returning();
    await addHistory(
      tx,
      ctx,
      a.id,
      "scheduled",
      "scheduled",
      `Remarcado de ${fmtDateTime(a.startsAt, company.timezone)} para ${fmtDateTime(startsAt, company.timezone)}`,
    );
    await onAppointmentRescheduled(tx, updated);
    return updated;
  });
}

/* ------------------------------------------------------------------ */
/* Leitura                                                             */
/* ------------------------------------------------------------------ */

const paidExpr = sql<number>`coalesce((select sum(case when p.kind = 'payment' then p.amount_cents else -p.amount_cents end) from ${payments} p where p.appointment_id = ${appointments}.id), 0)::int`;

const listFields = {
  id: appointments.id,
  startsAt: appointments.startsAt,
  endsAt: appointments.endsAt,
  status: appointments.status,
  walkIn: appointments.walkIn,
  agreedTotalCents: appointments.agreedTotalCents,
  paidCents: paidExpr,
  customerId: customers.id,
  customerName: customers.name,
  customerPhone: customers.phoneE164,
  vehicleModel: vehicles.model,
  vehiclePlate: vehicles.plate,
  vehicleSize: vehicles.size,
  services: sql<string>`coalesce((select string_agg(i.name, ', ' order by i.kind, i.name) from ${appointmentItems} i where i.appointment_id = ${appointments}.id), '')`,
};

export type AppointmentListItem = {
  id: string;
  startsAt: Date;
  endsAt: Date;
  status: AppointmentStatus;
  walkIn: boolean;
  agreedTotalCents: number;
  paidCents: number;
  customerId: string;
  customerName: string;
  customerPhone: string;
  vehicleModel: string;
  vehiclePlate: string | null;
  vehicleSize: "small" | "medium" | "large";
  services: string;
};

function baseList() {
  return db
    .select(listFields)
    .from(appointments)
    .innerJoin(customers, eq(customers.id, appointments.customerId))
    .innerJoin(vehicles, eq(vehicles.id, appointments.vehicleId));
}

export async function listDay(ctx: TenantContext, dateKey: string): Promise<AppointmentListItem[]> {
  const { start, end } = dayRangeUtc(dateKey, ctx.timezone);
  return baseList()
    .where(
      and(eq(appointments.companyId, ctx.companyId), gte(appointments.startsAt, start), lt(appointments.startsAt, end)),
    )
    .orderBy(asc(appointments.startsAt));
}

/** Sete dias em uma consulta, sempre filtrados pela empresa da sessão. */
export async function listWeek(ctx: TenantContext, firstDay: string): Promise<AppointmentListItem[]> {
  const { start } = dayRangeUtc(firstDay, ctx.timezone);
  const { end } = dayRangeUtc(addDaysToKey(firstDay, 6), ctx.timezone);
  return baseList()
    .where(and(eq(appointments.companyId, ctx.companyId), gte(appointments.startsAt, start), lt(appointments.startsAt, end)))
    .orderBy(asc(appointments.startsAt));
}

/** Painel "Hoje". */
export async function todayBoard(ctx: TenantContext) {
  const todayKey = localDateKey(new Date(), ctx.timezone);
  const { start, end } = dayRangeUtc(todayKey, ctx.timezone);
  const upcoming = await baseList()
    .where(
      and(
        eq(appointments.companyId, ctx.companyId),
        eq(appointments.status, "scheduled"),
        gte(appointments.startsAt, start),
        lt(appointments.startsAt, end),
      ),
    )
    .orderBy(asc(appointments.startsAt));
  const inProgress = await baseList()
    .where(and(eq(appointments.companyId, ctx.companyId), inArray(appointments.status, ["arrived", "washing"])))
    .orderBy(asc(appointments.startsAt));
  const ready = await baseList()
    .where(and(eq(appointments.companyId, ctx.companyId), eq(appointments.status, "ready")))
    .orderBy(asc(appointments.startsAt));
  const pendingPayment = ctx.canCash
    ? await baseList()
        .where(
          and(
            eq(appointments.companyId, ctx.companyId),
            eq(appointments.status, "delivered"),
            sql`${appointments.agreedTotalCents} > ${paidExpr}`,
          ),
        )
        .orderBy(desc(appointments.startsAt))
        .limit(30)
    : null;
  return { todayKey, upcoming, inProgress, ready, pendingPayment };
}

export async function getAppointment(ctx: TenantContext, id: string) {
  const [a] = await baseList()
    .where(and(eq(appointments.id, id), eq(appointments.companyId, ctx.companyId)))
    .limit(1);
  if (!a) throw notFound("Atendimento não encontrado.");
  const [extra] = await db
    .select({ notes: appointments.notes, scheduleVersion: appointments.scheduleVersion })
    .from(appointments)
    .where(eq(appointments.id, id));
  const items = await db
    .select()
    .from(appointmentItems)
    .where(and(eq(appointmentItems.appointmentId, id), eq(appointmentItems.companyId, ctx.companyId)))
    .orderBy(asc(appointmentItems.kind), asc(appointmentItems.name));
  const history = await db
    .select({
      id: appointmentStatusHistory.id,
      fromStatus: appointmentStatusHistory.fromStatus,
      toStatus: appointmentStatusHistory.toStatus,
      note: appointmentStatusHistory.note,
      createdAt: appointmentStatusHistory.createdAt,
      byName: user.name,
    })
    .from(appointmentStatusHistory)
    .leftJoin(user, eq(user.id, appointmentStatusHistory.byUserId))
    .where(
      and(eq(appointmentStatusHistory.appointmentId, id), eq(appointmentStatusHistory.companyId, ctx.companyId)),
    )
    .orderBy(asc(appointmentStatusHistory.createdAt));
  const pays = ctx.canCash
    ? await db
        .select({
          id: payments.id,
          kind: payments.kind,
          method: payments.method,
          amountCents: payments.amountCents,
          receivedAt: payments.receivedAt,
          note: payments.note,
          refundOfId: payments.refundOfId,
          byName: user.name,
        })
        .from(payments)
        .leftJoin(user, eq(user.id, payments.byUserId))
        .where(and(eq(payments.appointmentId, id), eq(payments.companyId, ctx.companyId)))
        .orderBy(asc(payments.receivedAt))
    : null;
  const jobs = await db
    .select()
    .from(messageJobs)
    .where(and(eq(messageJobs.appointmentId, id), eq(messageJobs.companyId, ctx.companyId)))
    .orderBy(desc(messageJobs.createdAt));
  const logs = await db
    .select()
    .from(messageLogs)
    .where(and(eq(messageLogs.appointmentId, id), eq(messageLogs.companyId, ctx.companyId)));
  return { appointment: { ...a, ...extra }, items, history, payments: pays, jobs, logs };
}

/** Horários livres do dia para a duração informada. */
export async function availableSlots(ctx: Pick<TenantContext, "companyId">, dateKey: string, durationMinutes: number, rescheduleId?: string) {
  if (!isDateKey(dateKey) || !Number.isFinite(durationMinutes)) return [];
  if (rescheduleId) {
    if (!z.string().uuid().safeParse(rescheduleId).success) return [];
    const [original] = await db.select({ startsAt: appointments.startsAt, endsAt: appointments.endsAt }).from(appointments).where(and(eq(appointments.id, rescheduleId), eq(appointments.companyId, ctx.companyId), eq(appointments.status, "scheduled"))).limit(1);
    if (!original) return [];
    durationMinutes = (original.endsAt.getTime() - original.startsAt.getTime()) / 60000;
  }
  const [company] = await db.select().from(companies).where(eq(companies.id, ctx.companyId));
  const [h] = await db
    .select()
    .from(businessHours)
    .where(and(eq(businessHours.companyId, ctx.companyId), eq(businessHours.weekday, weekdayOfKey(dateKey))));
  if (!company || !h || !h.isOpen) return [];
  const { start, end } = dayRangeUtc(dateKey, company.timezone);
  const busy = await db
    .select({ startsAt: appointments.startsAt, endsAt: appointments.endsAt })
    .from(appointments)
    .where(
      and(
        eq(appointments.companyId, ctx.companyId),
        inArray(appointments.status, OCCUPYING),
        rescheduleId ? ne(appointments.id, rescheduleId) : undefined,
        lt(appointments.startsAt, end),
        gt(appointments.endsAt, start),
      ),
    );
  const blocks = await db
    .select()
    .from(scheduleBlocks)
    .where(
      and(eq(scheduleBlocks.companyId, ctx.companyId), lt(scheduleBlocks.startsAt, end), gt(scheduleBlocks.endsAt, start)),
    );
  const out: string[] = [];
  const dur = Math.max(15, durationMinutes);
  for (let m = h.openMinute; m + dur <= h.closeMinute; m += company.slotMinutes) {
    const s = zonedDateTimeToUtc(dateKey, minutesToHHMM(m), company.timezone);
    const e = new Date(s.getTime() + dur * 60000);
    if (s.getTime() < Date.now()) continue;
    if (blocks.some((b) => b.startsAt < e && b.endsAt > s)) continue;
    const over = busy.filter((b) => b.startsAt < e && b.endsAt > s);
    const pts = [s.getTime(), ...over.map((o) => o.startsAt.getTime())].filter((p) => p >= s.getTime() && p < e.getTime());
    const peak = Math.max(0, ...pts.map((p) => over.filter((o) => o.startsAt.getTime() <= p && o.endsAt.getTime() > p).length));
    if (peak < company.capacity) out.push(minutesToHHMM(m));
  }
  return out;
}

export async function auditAppointmentNote(ctx: TenantContext, id: string, notes: string) {
  const [a] = await db
    .update(appointments)
    .set({ notes: notes.trim().slice(0, 500) || null, updatedAt: new Date() })
    .where(and(eq(appointments.id, id), eq(appointments.companyId, ctx.companyId)))
    .returning();
  if (!a) throw notFound();
  await auditTenant(db, ctx, { action: "appointment.notes",
    targetType: "appointment",
    targetId: id,
  });
}
