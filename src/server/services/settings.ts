import { and, asc, eq, gt, gte, inArray, lt } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db";
import { appointments, businessHours, companies, scheduleBlocks } from "../db/schema";
import { assertOwner, type TenantContext } from "../context";
import { auditTenant } from "../audit";
import { conflict, invalid, notFound } from "../errors";
import { dayRangeUtc, hhmmToMinutes, isDateKey, isValidTimeZone, localDateKey, zonedDateTimeToUtc } from "@/lib/time";

import { lockCompany, OCCUPYING } from "./appointments";

export async function getCompanySettings(ctx: TenantContext) {
  const [company] = await db.select().from(companies).where(eq(companies.id, ctx.companyId));
  if (!company) throw notFound();
  const hours = await db
    .select()
    .from(businessHours)
    .where(eq(businessHours.companyId, ctx.companyId))
    .orderBy(asc(businessHours.weekday));
  const blocks = await db
    .select()
    .from(scheduleBlocks)
    .where(and(eq(scheduleBlocks.companyId, ctx.companyId), gte(scheduleBlocks.endsAt, new Date())))
    .orderBy(asc(scheduleBlocks.startsAt));
  return { company, hours, blocks };
}

const profileSchema = z.object({
  name: z.string().trim().min(2).max(120),
  timezone: z.string().refine(isValidTimeZone, "Fuso inválido"),
  capacity: z.coerce.number().int().min(1, "Mínimo 1").max(20),
  slotMinutes: z.coerce.number().int().refine((n) => [10, 15, 20, 30, 60].includes(n), "Intervalo inválido"),
  contactPhone: z.string().trim().max(30).optional(),
});

export async function updateCompanyProfile(ctx: TenantContext, raw: z.input<typeof profileSchema>) {
  assertOwner(ctx);
  const input = profileSchema.parse(raw);
  await db.transaction(async (tx) => {
    await tx
      .update(companies)
      .set({
        name: input.name,
        timezone: input.timezone,
        capacity: input.capacity,
        slotMinutes: input.slotMinutes,
        updatedAt: new Date(),
      })
      .where(eq(companies.id, ctx.companyId));
    await auditTenant(tx, ctx, { action: "settings.profile",
      metadata: { capacity: input.capacity, timezone: input.timezone },
    });
  });
}

export type HoursInput = { weekday: number; isOpen: boolean; open: string; close: string }[];

export async function updateBusinessHours(ctx: TenantContext, rows: HoursInput) {
  assertOwner(ctx);
  const parsed = rows.map((r) => {
    const o = hhmmToMinutes(r.open);
    const c = hhmmToMinutes(r.close);
    if (r.weekday < 0 || r.weekday > 6) throw invalid("Dia inválido.");
    if (o === null || c === null || o >= c) throw invalid("Horário de abertura deve ser antes do fechamento.");
    return { weekday: r.weekday, isOpen: r.isOpen, openMinute: o, closeMinute: c };
  });
  await db.transaction(async (tx) => {
    for (const r of parsed) {
      await tx
        .insert(businessHours)
        .values({ companyId: ctx.companyId, ...r })
        .onConflictDoUpdate({
          target: [businessHours.companyId, businessHours.weekday],
          set: { isOpen: r.isOpen, openMinute: r.openMinute, closeMinute: r.closeMinute },
        });
    }
    await auditTenant(tx, ctx, { action: "settings.hours" });
  });
}

export async function addBlock(
  ctx: TenantContext,
  raw: { date: string; start: string; endDate?: string; end: string; reason?: string; kind?: string; allDay?: boolean },
) {
  assertOwner(ctx);
  const { date, start, end, allDay } = raw;
  const endDate = raw.endDate || date;
  const kind = z.enum(["holiday", "day_off", "commitment", "other"]).parse(raw.kind || "other");
  if (!isDateKey(date) || !isDateKey(endDate)) throw invalid("Data inválida.");
  if (!allDay && (hhmmToMinutes(start) === null || hhmmToMinutes(end) === null || hhmmToMinutes(start) === 1440 || hhmmToMinutes(end) === 1440)) throw invalid("Horário inválido.");
  return db.transaction(async tx => {
    const company = await lockCompany(tx, ctx.companyId);
    if (date < localDateKey(new Date(), company.timezone)) throw invalid("Selecione uma data a partir de hoje.");
    const startsAt = allDay ? dayRangeUtc(date, company.timezone).start : zonedDateTimeToUtc(date, start, company.timezone);
    const endsAt = allDay ? dayRangeUtc(endDate, company.timezone).end : zonedDateTimeToUtc(endDate, end, company.timezone);
    if (!(startsAt < endsAt)) throw invalid("O fim do bloqueio deve ser depois do início.");
    const [overlap] = await tx.select({ id: appointments.id }).from(appointments).where(and(
      eq(appointments.companyId, ctx.companyId), inArray(appointments.status, OCCUPYING), lt(appointments.startsAt, endsAt), gt(appointments.endsAt, startsAt),
    )).limit(1);
    if (overlap) throw conflict("Já existem atendimentos nesse período. Remarque-os antes de bloquear.");
    const [block] = await tx.insert(scheduleBlocks).values({ companyId: ctx.companyId, startsAt, endsAt, kind, reason: raw.reason?.trim().slice(0, 200) || null }).returning();
    await auditTenant(tx, ctx, { action: "settings.block.create", targetType: "schedule_block", targetId: block.id });
    return block;
  });
}

export async function removeBlock(ctx: TenantContext, blockId: string) {
  assertOwner(ctx);
  const res = await db
    .delete(scheduleBlocks)
    .where(and(eq(scheduleBlocks.id, blockId), eq(scheduleBlocks.companyId, ctx.companyId)))
    .returning({ id: scheduleBlocks.id });
  if (!res.length) throw notFound("Bloqueio não encontrado.");
}
