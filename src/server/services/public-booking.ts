import "server-only";
import { and, asc, eq, gt, gte, lt } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db";
import { companies, services, scheduleBlocks, publicBookingRequests } from "../db/schema";
import { assertOwner, type TenantContext } from "../context";
import { auditTenant } from "../audit";
import { addDaysToKey, dayRangeUtc, isDateKey, localDateKey, zonedDateTimeToUtc } from "@/lib/time";
import { normalizePhoneE164 } from "@/lib/phone";
import { blockLabel } from "@/lib/agenda-blocks";
import { AppError, invalid, notFound } from "../errors";
import { assertSlotAvailable, availableSlots, lockCompany } from "./appointments";

const dateOk = (day: string, tz: string) => {
  const today = localDateKey(new Date(), tz);
  return isDateKey(day) && day >= today && day <= addDaysToKey(today, 30);
};
const svcFields = { id: services.id, name: services.name, durationMinutes: services.durationMinutes };
async function publicCompany(slug: string) {
  if (!/^[a-z0-9-]{1,120}$/.test(slug)) return undefined;
  const [company] = await db.select({ id: companies.id, name: companies.name, timezone: companies.timezone }).from(companies)
    .where(and(eq(companies.slug, slug), eq(companies.status, "active"), eq(companies.publicBookingEnabled, true))).limit(1);
  return company;
}
export async function getPublicBooking(slug: string, date?: string, serviceId?: string) {
  const company = await publicCompany(slug);
  if (!company) return undefined;
  const catalog = await db.select(svcFields).from(services)
    .where(and(eq(services.companyId, company.id), eq(services.active, true), eq(services.kind, "main"))).orderBy(asc(services.name));
  const today = localDateKey(new Date(), company.timezone);
  const day = date && dateOk(date, company.timezone) ? date : today;
  const service = catalog.find(s => s.id === serviceId) ?? catalog[0];
  const { start, end } = dayRangeUtc(day, company.timezone);
  const blocks = await db.select({ kind: scheduleBlocks.kind }).from(scheduleBlocks).where(and(
    eq(scheduleBlocks.companyId, company.id), lt(scheduleBlocks.startsAt, end), gt(scheduleBlocks.endsAt, start),
  ));
  const slots = service ? await availableSlots({ companyId: company.id }, day, service.durationMinutes) : [];
  return { name: company.name, timezone: company.timezone, catalog, today, last: addDaysToKey(today, 30), day, service, slots, labels: [...new Set(blocks.map(b => blockLabel(b.kind)))] };
}
const request = z.object({ date: z.string().refine(isDateKey), time: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/), serviceId: z.string().uuid(),
  name: z.string().trim().min(2).max(100), phone: z.string().trim().max(30).transform((v,ctx)=>{
    const normalized=normalizePhoneE164(v);
    if (!normalized) {ctx.addIssue({code:"custom",message:"Informe um telefone válido com DDD."});return z.NEVER;}
    return normalized;
  }) });
export async function submitPublicBooking(slug: string, raw: z.input<typeof request>) {
  const input = request.parse(raw);
  const ref = await publicCompany(slug);
  if (!ref) throw notFound("Link indisponível.");
  await db.transaction(async tx => {
    const company = await lockCompany(tx, ref.id);
    if (!company.publicBookingEnabled || company.slug !== slug) throw notFound("Link indisponível.");
    if (!dateOk(input.date, company.timezone)) throw invalid("Escolha uma data disponível.");
    const [service] = await tx.select(svcFields).from(services).where(and(eq(services.id, input.serviceId), eq(services.companyId, company.id), eq(services.active,true), eq(services.kind,"main")));
    if (!service) throw invalid("Escolha um serviço disponível.");
    const startsAt = zonedDateTimeToUtc(input.date, input.time, company.timezone);
    if (+startsAt <= Date.now()) throw invalid("Escolha um horário futuro.");
    try {
      await assertSlotAvailable(tx, company, startsAt, new Date(+startsAt + Math.max(15,service.durationMinutes)*60000), { checkHours:true });
    } catch (err) {
      if (!(err instanceof AppError)) throw err;
      throw invalid("Este horário não está mais disponível. Atualize a consulta e escolha outro.");
    }
    const recent = await tx.select({ phone:publicBookingRequests.phone }).from(publicBookingRequests).where(and(eq(publicBookingRequests.companyId, company.id), gte(publicBookingRequests.createdAt, new Date(Date.now()-3600000)))).limit(100);
    if (recent.length >= 100 || recent.filter(r=>r.phone===input.phone).length >= 4) throw invalid("Não foi possível receber outro pedido agora. Tente mais tarde.");
    await tx.insert(publicBookingRequests).values({ companyId: company.id, serviceId: service.id, startsAt, name: input.name, phone: input.phone }).onConflictDoNothing();
  });
}
export async function setPublicBooking(ctx: TenantContext, enabled: boolean) {
  assertOwner(ctx);
  await db.transaction(async tx => {
    await lockCompany(tx, ctx.companyId);
    await tx.update(companies).set({ publicBookingEnabled: enabled }).where(eq(companies.id, ctx.companyId));
    await auditTenant(tx, ctx, {action:"settings.public_booking",metadata:{enabled}});
  });
}
export async function pendingBookingRequests(ctx: TenantContext) {
  return db.select({id:publicBookingRequests.id, name:publicBookingRequests.name,phone:publicBookingRequests.phone, startsAt:publicBookingRequests.startsAt, service:services.name})
    .from(publicBookingRequests).innerJoin(services, and(eq(services.id,publicBookingRequests.serviceId),eq(services.companyId,ctx.companyId)))
    .where(and(eq(publicBookingRequests.companyId,ctx.companyId),eq(publicBookingRequests.handled,false)))
    .orderBy(asc(publicBookingRequests.startsAt)).limit(40);
}
export async function archiveBookingRequest(ctx: TenantContext, id: string) {
  const requestId = z.string().uuid().parse(id);
  await db.transaction(async tx=>{
    const [r] = await tx.update(publicBookingRequests).set({handled:true}).where(and(eq(publicBookingRequests.id,requestId),eq(publicBookingRequests.companyId,ctx.companyId))).returning({id:publicBookingRequests.id});
    if (!r) throw notFound();
    await auditTenant(tx,ctx,{action:"agenda.request.archive",targetType:"public_booking_request",targetId:r.id});
  });
}

export async function getPendingBookingRequest(ctx: TenantContext,id:string) {
  if (!z.string().uuid().safeParse(id).success) return undefined;
  const [request]=await db.select({name:publicBookingRequests.name,phone:publicBookingRequests.phone,startsAt:publicBookingRequests.startsAt,serviceId:publicBookingRequests.serviceId})
    .from(publicBookingRequests).where(and(eq(publicBookingRequests.id,id),eq(publicBookingRequests.companyId,ctx.companyId),eq(publicBookingRequests.handled,false)));
  return request;
}
