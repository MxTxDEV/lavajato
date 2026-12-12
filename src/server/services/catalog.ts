import { and, asc, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db";
import { services } from "../db/schema";
import { assertOwner, type TenantContext } from "../context";
import { audit } from "../audit";
import { notFound } from "../errors";

export const serviceSchema = z.object({
  name: z.string().trim().min(2, "Informe o nome").max(80),
  kind: z.enum(["main", "extra"]),
  durationMinutes: z.coerce.number().int().min(0).max(600),
  priceSmallCents: z.number().int().min(0).max(10_000_000),
  priceMediumCents: z.number().int().min(0).max(10_000_000),
  priceLargeCents: z.number().int().min(0).max(10_000_000),
});

export async function listServices(ctx: TenantContext, opts: { includeInactive?: boolean } = {}) {
  return db
    .select()
    .from(services)
    .where(
      opts.includeInactive
        ? eq(services.companyId, ctx.companyId)
        : and(eq(services.companyId, ctx.companyId), eq(services.active, true)),
    )
    .orderBy(desc(services.active), asc(services.kind), asc(services.name));
}

export async function createService(ctx: TenantContext, raw: z.input<typeof serviceSchema>) {
  assertOwner(ctx);
  const input = serviceSchema.parse(raw);
  const [s] = await db.insert(services).values({ ...input, companyId: ctx.companyId }).returning();
  await audit(db, {
    scope: "tenant",
    action: "service.created",
    actorUserId: ctx.userId,
    companyId: ctx.companyId,
    targetType: "service",
    targetId: s.id,
  });
  return s;
}

/** Alterar preço não afeta atendimentos existentes (os itens guardam o preço combinado). */
export async function updateService(ctx: TenantContext, id: string, raw: z.input<typeof serviceSchema>) {
  assertOwner(ctx);
  const input = serviceSchema.parse(raw);
  const [s] = await db
    .update(services)
    .set(input)
    .where(and(eq(services.id, id), eq(services.companyId, ctx.companyId)))
    .returning();
  if (!s) throw notFound("Serviço não encontrado.");
  await audit(db, {
    scope: "tenant",
    action: "service.updated",
    actorUserId: ctx.userId,
    companyId: ctx.companyId,
    targetType: "service",
    targetId: s.id,
  });
  return s;
}

export async function setServiceActive(ctx: TenantContext, id: string, active: boolean) {
  assertOwner(ctx);
  const [s] = await db
    .update(services)
    .set({ active })
    .where(and(eq(services.id, id), eq(services.companyId, ctx.companyId)))
    .returning();
  if (!s) throw notFound("Serviço não encontrado.");
}
