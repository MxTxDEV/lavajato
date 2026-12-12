import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { automations, businessHours, companies, consents, user } from "@/server/db/schema";
import { resolvePlatformContext, resolveTenantContext, type PlatformContext } from "@/server/context";
import { createCompany, inviteOwner } from "@/server/services/platform";
import { acceptInvitation } from "@/server/services/invitations";
import { createService } from "@/server/services/catalog";
import { createCustomer } from "@/server/services/customers";
import { addDaysToKey, localDateKey } from "@/lib/time";

export async function makeSuperAdmin(): Promise<PlatformContext> {
  const id = randomUUID();
  await db.insert(user).values({ id, name: "Admin", email: `admin-${id}@teste.local`, isSuperAdmin: true });
  return resolvePlatformContext(id);
}

export function tokenFromUrl(url: string) {
  return url.split("/convite/")[1];
}

/** Cria empresa via Super Admin, convida e ativa o dono. Abre todos os dias 00:00–23:59. */
export async function makeCompanyWithOwner(admin: PlatformContext, slug = `lj-${randomUUID().slice(0, 8)}`) {
  const company = await createCompany(admin, { name: `Lava ${slug}`, slug, timezone: "America/Sao_Paulo" });
  const email = `dono-${slug}@teste.local`;
  const inv = await inviteOwner(admin, company.id, email);
  const accepted = await acceptInvitation(tokenFromUrl(inv.url), {
    newAccount: { name: "Dono Teste", password: "senha-forte-123" },
  });
  await db.update(businessHours).set({ isOpen: true, openMinute: 0, closeMinute: 1439 }).where(eq(businessHours.companyId, company.id));
  const ctx = await resolveTenantContext(accepted.userId, company.id);
  return { company, ctx, email };
}

export async function makeService(ctx: Awaited<ReturnType<typeof resolveTenantContext>>, kind: "main" | "extra" = "main") {
  return createService(ctx, {
    name: kind === "main" ? "Lavagem completa" : "Cera",
    kind,
    durationMinutes: kind === "main" ? 60 : 15,
    priceSmallCents: kind === "main" ? 4000 : 1000,
    priceMediumCents: kind === "main" ? 5000 : 1500,
    priceLargeCents: kind === "main" ? 7000 : 2000,
  });
}

export async function makeCustomer(ctx: Awaited<ReturnType<typeof resolveTenantContext>>, phone = randomPhone(), consent = true) {
  return createCustomer(ctx, {
    name: "Maria Silva",
    phone,
    vehicle: { model: "Onix", size: "medium", plate: "ABC1D23" },
    consent,
  });
}

export function randomPhone() {
  return `(11) 9${String(Math.floor(Math.random() * 1e8)).padStart(8, "1")}`;
}

/** Data local futura (amanhã, ou +n dias). */
export function futureDate(tz = "America/Sao_Paulo", days = 1) {
  return addDaysToKey(localDateKey(new Date(), tz), days);
}

export async function grantConsent(companyId: string, customerId: string) {
  await db.insert(consents).values({ companyId, customerId, status: "granted", source: "teste" });
}

export async function setCompanyCapacity(companyId: string, capacity: number) {
  await db.update(companies).set({ capacity }).where(eq(companies.id, companyId));
}

export async function automationRow(companyId: string, event: "confirmation" | "reminder" | "rescheduled" | "cancelled" | "ready") {
  const [a] = await db.select().from(automations).where(eq(automations.companyId, companyId));
  return a && event;
}

export const idem = () => randomUUID();
