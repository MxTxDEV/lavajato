import { and, asc, eq, gte } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db";
import { businessHours, companies, scheduleBlocks } from "../db/schema";
import { assertOwner, type TenantContext } from "../context";
import { audit } from "../audit";
import { invalid, notFound } from "../errors";
import { hhmmToMinutes, isValidTimeZone, zonedDateTimeToUtc } from "@/lib/time";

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
    await audit(tx, {
      scope: "tenant",
      action: "settings.profile",
      actorUserId: ctx.userId,
      companyId: ctx.companyId,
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
    await audit(tx, { scope: "tenant", action: "settings.hours", actorUserId: ctx.userId, companyId: ctx.companyId });
  });
}

export async function addBlock(
  ctx: TenantContext,
  raw: { date: string; start: string; endDate?: string; end: string; reason?: string },
) {
  assertOwner(ctx);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw.date)) throw invalid("Data inválida.");
  const endDate = raw.endDate && /^\d{4}-\d{2}-\d{2}$/.test(raw.endDate) ? raw.endDate : raw.date;
  if (hhmmToMinutes(raw.start) === null || hhmmToMinutes(raw.end) === null) throw invalid("Horário inválido.");
  const startsAt = zonedDateTimeToUtc(raw.date, raw.start, ctx.timezone);
  const endsAt = zonedDateTimeToUtc(endDate, raw.end, ctx.timezone);
  if (startsAt >= endsAt) throw invalid("O fim do bloqueio deve ser depois do início.");
  const [b] = await db
    .insert(scheduleBlocks)
    .values({ companyId: ctx.companyId, startsAt, endsAt, reason: raw.reason?.trim().slice(0, 200) || null })
    .returning();
  return b;
}

export async function removeBlock(ctx: TenantContext, blockId: string) {
  assertOwner(ctx);
  const res = await db
    .delete(scheduleBlocks)
    .where(and(eq(scheduleBlocks.id, blockId), eq(scheduleBlocks.companyId, ctx.companyId)))
    .returning({ id: scheduleBlocks.id });
  if (!res.length) throw notFound("Bloqueio não encontrado.");
}
