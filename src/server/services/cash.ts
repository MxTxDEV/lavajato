import { and, asc, desc, eq, gte, lt, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db";
import { appointments, customers, payments, user, vehicles } from "../db/schema";
import { assertCash, type TenantContext } from "../context";
import { audit } from "../audit";
import { AppError, conflict, invalid, isUniqueViolation, notFound } from "../errors";
import { addDaysToKey, dayRangeUtc, localDateKey } from "@/lib/time";

export const paymentSchema = z.object({
  amountCents: z.number().int().positive("Informe um valor maior que zero").max(10_000_000),
  method: z.enum(["pix", "cash", "card"]),
  note: z.string().trim().max(200).optional(),
  idempotencyKey: z.string().min(8).max(100),
});

async function sums(tx: Parameters<Parameters<typeof db.transaction>[0]>[0], companyId: string, appointmentId: string) {
  const [r] = await tx
    .select({
      paid: sql<number>`coalesce(sum(case when ${payments.kind} = 'payment' then ${payments.amountCents} else 0 end), 0)::int`,
      refunded: sql<number>`coalesce(sum(case when ${payments.kind} = 'refund' then ${payments.amountCents} else 0 end), 0)::int`,
    })
    .from(payments)
    .where(and(eq(payments.companyId, companyId), eq(payments.appointmentId, appointmentId)));
  return { paid: r.paid, refunded: r.refunded, net: r.paid - r.refunded };
}

/**
 * Registra recebimento (parcial ou total). Não aceita valor acima do saldo.
 * Entregue ≠ Pago: pode registrar em qualquer status exceto cancelado/não compareceu sem valor.
 */
export async function recordPayment(ctx: TenantContext, appointmentId: string, raw: z.input<typeof paymentSchema>) {
  assertCash(ctx);
  const input = paymentSchema.parse(raw);
  try {
    return await db.transaction(async (tx) => {
      const [dup] = await tx
        .select()
        .from(payments)
        .where(and(eq(payments.companyId, ctx.companyId), eq(payments.idempotencyKey, input.idempotencyKey)));
      if (dup) return dup;
      const [a] = await tx
        .select()
        .from(appointments)
        .where(and(eq(appointments.id, appointmentId), eq(appointments.companyId, ctx.companyId)))
        .for("update");
      if (!a) throw notFound("Atendimento não encontrado.");
      const { net } = await sums(tx, ctx.companyId, a.id);
      const balance = a.agreedTotalCents - net;
      if (balance <= 0) throw conflict("Este atendimento já está quitado.");
      if (input.amountCents > balance) {
        throw invalid("Valor acima do saldo a receber. Ajuste o valor.");
      }
      const [p] = await tx
        .insert(payments)
        .values({
          companyId: ctx.companyId,
          appointmentId: a.id,
          kind: "payment",
          method: input.method,
          amountCents: input.amountCents,
          receivedAt: new Date(),
          note: input.note || null,
          byUserId: ctx.userId,
          idempotencyKey: input.idempotencyKey,
        })
        .returning();
      await audit(tx, {
        scope: "tenant",
        action: "payment.recorded",
        actorUserId: ctx.userId,
        companyId: ctx.companyId,
        targetType: "payment",
        targetId: p.id,
        metadata: { appointmentId: a.id, amountCents: p.amountCents, method: p.method },
      });
      return p;
    });
  } catch (err) {
    if (isUniqueViolation(err, "payments_company_idem_uq")) {
      const [p] = await db
        .select()
        .from(payments)
        .where(and(eq(payments.companyId, ctx.companyId), eq(payments.idempotencyKey, input.idempotencyKey)));
      if (p) return p;
    }
    throw err;
  }
}

export const refundSchema = z.object({
  amountCents: z.number().int().positive().max(10_000_000),
  reason: z.string().trim().min(3, "Informe o motivo do estorno").max(200),
  idempotencyKey: z.string().min(8).max(100),
});

/** Estorno auditado de um pagamento (parcial ou total). O pagamento original nunca é apagado. */
export async function refundPayment(ctx: TenantContext, paymentId: string, raw: z.input<typeof refundSchema>) {
  assertCash(ctx);
  const input = refundSchema.parse(raw);
  try {
    return await db.transaction(async (tx) => {
      const [dup] = await tx
        .select()
        .from(payments)
        .where(and(eq(payments.companyId, ctx.companyId), eq(payments.idempotencyKey, input.idempotencyKey)));
      if (dup) return dup;
      const [orig] = await tx
        .select()
        .from(payments)
        .where(and(eq(payments.id, paymentId), eq(payments.companyId, ctx.companyId)));
      if (!orig) throw notFound("Pagamento não encontrado.");
      if (orig.kind !== "payment") throw invalid("Só é possível estornar um pagamento.");
      // trava o atendimento para serializar operações de caixa
      await tx
        .select({ id: appointments.id })
        .from(appointments)
        .where(and(eq(appointments.id, orig.appointmentId), eq(appointments.companyId, ctx.companyId)))
        .for("update");
      const [r] = await tx
        .select({ refunded: sql<number>`coalesce(sum(${payments.amountCents}), 0)::int` })
        .from(payments)
        .where(and(eq(payments.companyId, ctx.companyId), eq(payments.refundOfId, orig.id)));
      const refundable = orig.amountCents - r.refunded;
      if (refundable <= 0) throw conflict("Este pagamento já foi totalmente estornado.");
      if (input.amountCents > refundable) throw invalid("Valor do estorno maior que o valor ainda estornável.");
      const [refund] = await tx
        .insert(payments)
        .values({
          companyId: ctx.companyId,
          appointmentId: orig.appointmentId,
          kind: "refund",
          method: orig.method,
          amountCents: input.amountCents,
          receivedAt: new Date(),
          note: input.reason,
          refundOfId: orig.id,
          byUserId: ctx.userId,
          idempotencyKey: input.idempotencyKey,
        })
        .returning();
      await audit(tx, {
        scope: "tenant",
        action: "payment.refunded",
        actorUserId: ctx.userId,
        companyId: ctx.companyId,
        targetType: "payment",
        targetId: orig.id,
        metadata: { refundId: refund.id, amountCents: input.amountCents, reason: input.reason },
      });
      return refund;
    });
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (isUniqueViolation(err, "payments_company_idem_uq")) {
      const [p] = await db
        .select()
        .from(payments)
        .where(and(eq(payments.companyId, ctx.companyId), eq(payments.idempotencyKey, input.idempotencyKey)));
      if (p) return p;
    }
    throw err;
  }
}

export type CashSummary = {
  fromKey: string;
  toKey: string;
  byMethod: Record<"pix" | "cash" | "card", number>;
  received: number;
  refunded: number;
  net: number;
  entries: {
    id: string;
    kind: "payment" | "refund";
    method: "pix" | "cash" | "card";
    amountCents: number;
    receivedAt: Date;
    note: string | null;
    appointmentId: string;
    customerName: string;
    vehicleModel: string;
    byName: string | null;
  }[];
};

/**
 * Caixa pelo momento do recebimento (receivedAt), no fuso da empresa.
 * Estornos entram negativos na data em que foram feitos.
 */
export async function cashSummary(ctx: TenantContext, fromKey: string, toKey: string): Promise<CashSummary> {
  assertCash(ctx);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fromKey) || !/^\d{4}-\d{2}-\d{2}$/.test(toKey) || fromKey > toKey) {
    throw invalid("Período inválido.");
  }
  const start = dayRangeUtc(fromKey, ctx.timezone).start;
  const end = dayRangeUtc(toKey, ctx.timezone).end;
  const entries = await db
    .select({
      id: payments.id,
      kind: payments.kind,
      method: payments.method,
      amountCents: payments.amountCents,
      receivedAt: payments.receivedAt,
      note: payments.note,
      appointmentId: payments.appointmentId,
      customerName: customers.name,
      vehicleModel: vehicles.model,
      byName: user.name,
    })
    .from(payments)
    .innerJoin(appointments, eq(appointments.id, payments.appointmentId))
    .innerJoin(customers, eq(customers.id, appointments.customerId))
    .innerJoin(vehicles, eq(vehicles.id, appointments.vehicleId))
    .leftJoin(user, eq(user.id, payments.byUserId))
    .where(and(eq(payments.companyId, ctx.companyId), gte(payments.receivedAt, start), lt(payments.receivedAt, end)))
    .orderBy(desc(payments.receivedAt));
  const byMethod = { pix: 0, cash: 0, card: 0 };
  let received = 0;
  let refunded = 0;
  for (const e of entries) {
    const signed = e.kind === "payment" ? e.amountCents : -e.amountCents;
    byMethod[e.method] += signed;
    if (e.kind === "payment") received += e.amountCents;
    else refunded += e.amountCents;
  }
  return { fromKey, toKey, byMethod, received, refunded, net: received - refunded, entries };
}

/** Atendimentos com saldo a receber (exceto cancelados/faltas sem pagamento). */
export async function pendingBalances(ctx: TenantContext) {
  assertCash(ctx);
  const paid = sql<number>`coalesce((select sum(case when p.kind = 'payment' then p.amount_cents else -p.amount_cents end) from ${payments} p where p.appointment_id = ${appointments}.id), 0)::int`;
  return db
    .select({
      id: appointments.id,
      startsAt: appointments.startsAt,
      status: appointments.status,
      agreedTotalCents: appointments.agreedTotalCents,
      paidCents: paid,
      customerName: customers.name,
      vehicleModel: vehicles.model,
    })
    .from(appointments)
    .innerJoin(customers, eq(customers.id, appointments.customerId))
    .innerJoin(vehicles, eq(vehicles.id, appointments.vehicleId))
    .where(
      and(
        eq(appointments.companyId, ctx.companyId),
        sql`${appointments.status} in ('ready', 'delivered')`,
        sql`${appointments.agreedTotalCents} > ${paid}`,
      ),
    )
    .orderBy(asc(appointments.startsAt))
    .limit(100);
}

export function defaultPeriod(ctx: TenantContext) {
  const today = localDateKey(new Date(), ctx.timezone);
  return { today, weekAgo: addDaysToKey(today, -6) };
}
