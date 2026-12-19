import { and, asc, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db, type DbOrTx } from "../db";
import { appointmentItems, appointments, consents, customers, vehicles } from "../db/schema";
import type { TenantContext } from "../context";
import { auditTenant } from "../audit";
import { conflict, invalid, isUniqueViolation, notFound } from "../errors";
import { normalizePhoneE164 } from "@/lib/phone";

export const vehicleSchema = z.object({
  model: z.string().trim().min(1, "Informe o modelo").max(60),
  size: z.enum(["small", "medium", "large"]),
  plate: z
    .string()
    .trim()
    .toUpperCase()
    .transform((s) => s.replace(/[^A-Z0-9]/g, ""))
    .refine((s) => s === "" || /^[A-Z0-9]{5,8}$/.test(s), "Placa inválida")
    .optional(),
});

export const customerSchema = z.object({
  name: z.string().trim().min(2, "Informe o nome").max(100),
  phone: z.string().trim().min(8, "Informe o WhatsApp").max(30),
  notes: z.string().trim().max(500).optional(),
  address: z.string().trim().max(250, "Use até 250 caracteres no endereço.").optional(),
});

function phoneOrThrow(phone: string) {
  const e164 = normalizePhoneE164(phone);
  if (!e164) throw invalid("WhatsApp inválido. Use DDD + número, ex.: (11) 98888-7777.");
  return e164;
}

export async function searchCustomers(ctx: TenantContext, q?: string) {
  const term = q?.trim();
  const digits = term?.replace(/\D/g, "");
  const plate = term?.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const vehicleMatch = plate
    ? db
        .select({ id: vehicles.customerId })
        .from(vehicles)
        .where(and(eq(vehicles.companyId, ctx.companyId), ilike(vehicles.plate, `%${plate}%`)))
    : undefined;
  const filters = term
    ? or(
        ilike(customers.name, `%${term}%`),
        digits && digits.length >= 3 ? ilike(customers.phoneE164, `%${digits}%`) : undefined,
        vehicleMatch ? inArray(customers.id, vehicleMatch) : undefined,
      )
    : undefined;
  return db
    .select({
      id: customers.id,
      name: customers.name,
      phoneE164: customers.phoneE164,
      vehicles: sql<string>`coalesce((select string_agg(v.model || coalesce(' ' || v.plate, ''), ', ') from ${vehicles} v where v.customer_id = ${customers}.id), '')`,
    })
    .from(customers)
    .where(and(eq(customers.companyId, ctx.companyId), filters))
    .orderBy(asc(customers.name))
    .limit(50);
}

export async function getCustomer(ctx: TenantContext, id: string) {
  const [c] = await db
    .select()
    .from(customers)
    .where(and(eq(customers.id, id), eq(customers.companyId, ctx.companyId)));
  if (!c) throw notFound("Cliente não encontrado.");
  const vs = await db
    .select()
    .from(vehicles)
    .where(and(eq(vehicles.customerId, id), eq(vehicles.companyId, ctx.companyId)))
    .orderBy(asc(vehicles.createdAt));
  const history = await db
    .select({
      id: appointments.id,
      startsAt: appointments.startsAt,
      status: appointments.status,
      agreedTotalCents: appointments.agreedTotalCents,
      vehicleId: appointments.vehicleId,
      services: sql<string>`(select string_agg(i.name, ', ') from ${appointmentItems} i where i.appointment_id = ${appointments}.id)`,
    })
    .from(appointments)
    .where(and(eq(appointments.customerId, id), eq(appointments.companyId, ctx.companyId)))
    .orderBy(desc(appointments.startsAt))
    .limit(100);
  const consent = await currentConsent(db, ctx.companyId, id);
  const consentHistory = await db
    .select()
    .from(consents)
    .where(and(eq(consents.customerId, id), eq(consents.companyId, ctx.companyId)))
    .orderBy(desc(consents.createdAt))
    .limit(10);
  return { customer: c, vehicles: vs, history, consent, consentHistory };
}

export async function currentConsent(conn: DbOrTx, companyId: string, customerId: string) {
  const [row] = await conn
    .select({ status: consents.status, createdAt: consents.createdAt, source: consents.source })
    .from(consents)
    .where(and(eq(consents.companyId, companyId), eq(consents.customerId, customerId)))
    .orderBy(desc(consents.createdAt), desc(consents.id))
    .limit(1);
  return row ?? null;
}

export async function createCustomer(
  ctx: TenantContext,
  raw: z.input<typeof customerSchema> & { vehicle?: z.input<typeof vehicleSchema>; consent?: boolean },
  conn: DbOrTx = db,
) {
  const input = customerSchema.parse(raw);
  const phoneE164 = phoneOrThrow(input.phone);
  const vehicle = raw.vehicle ? vehicleSchema.parse(raw.vehicle) : undefined;
  const run = async (tx: DbOrTx) => {
    const [c] = await tx
      .insert(customers)
      .values({ companyId: ctx.companyId, name: input.name, phoneE164, notes: input.notes || null, address: input.address || null })
      .returning();
    let v: typeof vehicles.$inferSelect | undefined;
    if (vehicle) {
      [v] = await tx
        .insert(vehicles)
        .values({
          companyId: ctx.companyId,
          customerId: c.id,
          model: vehicle.model,
          size: vehicle.size,
          plate: vehicle.plate || null,
        })
        .returning();
    }
    if (raw.consent) {
      await tx.insert(consents).values({
        companyId: ctx.companyId,
        customerId: c.id,
        status: "granted",
        source: "cadastro (informado pelo atendente)",
        recordedByUserId: ctx.userId,
      });
    }
    return { customer: c, vehicle: v };
  };
  try {
    return conn === db ? await db.transaction(run) : await run(conn);
  } catch (err) {
    if (isUniqueViolation(err, "customers_company_phone_uq")) {
      throw conflict("Já existe um cliente com este WhatsApp. Procure pelo número.");
    }
    throw err;
  }
}

export async function findCustomerByPhone(ctx: TenantContext, phone: string) {
  const e164 = normalizePhoneE164(phone);
  if (!e164) return null;
  const [c] = await db
    .select()
    .from(customers)
    .where(and(eq(customers.companyId, ctx.companyId), eq(customers.phoneE164, e164)));
  return c ?? null;
}

export async function updateCustomer(ctx: TenantContext, id: string, raw: z.input<typeof customerSchema>) {
  const input = customerSchema.parse(raw);
  const phoneE164 = phoneOrThrow(input.phone);
  try {
    const [c] = await db
      .update(customers)
      .set({ name: input.name, phoneE164, notes: input.notes || null, ...(input.address !== undefined ? { address: input.address || null } : {}) })
      .where(and(eq(customers.id, id), eq(customers.companyId, ctx.companyId)))
      .returning();
    if (!c) throw notFound("Cliente não encontrado.");
    return c;
  } catch (err) {
    if (isUniqueViolation(err, "customers_company_phone_uq")) {
      throw conflict("Outro cliente já usa este WhatsApp.");
    }
    throw err;
  }
}

export async function addVehicle(ctx: TenantContext, customerId: string, raw: z.input<typeof vehicleSchema>) {
  const input = vehicleSchema.parse(raw);
  const [c] = await db
    .select({ id: customers.id })
    .from(customers)
    .where(and(eq(customers.id, customerId), eq(customers.companyId, ctx.companyId)));
  if (!c) throw notFound("Cliente não encontrado.");
  const [v] = await db
    .insert(vehicles)
    .values({ companyId: ctx.companyId, customerId, model: input.model, size: input.size, plate: input.plate || null })
    .returning();
  return v;
}

export async function updateVehicle(ctx: TenantContext, vehicleId: string, raw: z.input<typeof vehicleSchema>) {
  const input = vehicleSchema.parse(raw);
  const [v] = await db
    .update(vehicles)
    .set({ model: input.model, size: input.size, plate: input.plate || null })
    .where(and(eq(vehicles.id, vehicleId), eq(vehicles.companyId, ctx.companyId)))
    .returning();
  if (!v) throw notFound("Veículo não encontrado.");
  return v;
}

/** Registra autorização (ou revogação) do cliente para mensagens automáticas. */
export async function setConsent(
  ctx: TenantContext,
  customerId: string,
  status: "granted" | "revoked",
  source: string,
) {
  const [c] = await db
    .select({ id: customers.id })
    .from(customers)
    .where(and(eq(customers.id, customerId), eq(customers.companyId, ctx.companyId)));
  if (!c) throw notFound("Cliente não encontrado.");
  await db.transaction(async (tx) => {
    await tx.insert(consents).values({
      companyId: ctx.companyId,
      customerId,
      status,
      source: source.slice(0, 200),
      recordedByUserId: ctx.userId,
    });
    await auditTenant(tx, ctx, { action: status === "granted" ? "consent.granted" : "consent.revoked",
      targetType: "customer",
      targetId: customerId,
      metadata: { source },
    });
  });
}
