/**
 * Dados FICTÍCIOS para desenvolvimento e demonstração: duas empresas isoladas.
 * Recusa rodar em produção. Telefones usam a faixa fictícia +55 11 90000-xxxx.
 *
 * Uso: npm run db:seed            (cria se não existir)
 *      npm run db:seed -- --reset (apaga e recria as empresas de demonstração)
 */
import { randomBytes, randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { db, getPool } from "@/server/db";
import { account, appointments, businessHours, companies, memberships, payments, user } from "@/server/db/schema";
import { getAuth } from "@/server/auth/auth";
import { provisionCompanyDefaults } from "@/server/services/provision";
import { resolveTenantContext } from "@/server/context";
import { createService } from "@/server/services/catalog";
import { createCustomer } from "@/server/services/customers";
import { changeStatus, createAppointment } from "@/server/services/appointments";
import { recordPayment } from "@/server/services/cash";
import { DEMO_ACCOUNTS, DEMO_ADMIN, DEMO_PASSWORD } from "@/lib/demo";
import { addDaysToKey, localDateKey, minutesOfDay, minutesToHHMM } from "@/lib/time";

if (process.env.NODE_ENV === "production") {
  console.error("Seed de demonstração não roda em produção.");
  process.exit(1);
}

const SLUGS = ["brilho-total", "espuma-express"];

async function makeUser(email: string, name: string, isSuperAdmin = false) {
  const ctx = await getAuth().$context;
  const id = randomBytes(18).toString("base64url");
  const now = new Date();
  await db.insert(user).values({ id, name, email, emailVerified: true, isSuperAdmin, createdAt: now, updatedAt: now });
  await db.insert(account).values({
    id: randomBytes(18).toString("base64url"),
    accountId: id,
    providerId: "credential",
    userId: id,
    password: await ctx.password.hash(DEMO_PASSWORD),
    createdAt: now,
    updatedAt: now,
  });
  return id;
}

async function reset() {
  const demoEmails = [DEMO_ADMIN.email, ...DEMO_ACCOUNTS.map((a) => a.email)];
  const cs = await db.select({ id: companies.id }).from(companies).where(inArray(companies.slug, SLUGS));
  const ids = cs.map((c) => c.id);
  if (ids.length) {
    await db.delete(payments).where(inArray(payments.companyId, ids));
    await db.delete(appointments).where(inArray(appointments.companyId, ids));
    await db.delete(companies).where(inArray(companies.id, ids));
  }
  await db.delete(user).where(inArray(user.email, demoEmails));
}

async function seedCompany(opts: {
  name: string;
  slug: string;
  owner: { email: string; name: string };
  attendant?: { email: string; name: string };
  capacity: number;
  customers: { name: string; phone: string; model: string; size: "small" | "medium" | "large"; plate?: string; consent: boolean }[];
}) {
  const [company] = await db
    .insert(companies)
    .values({ name: opts.name, slug: opts.slug, timezone: "America/Sao_Paulo", capacity: opts.capacity, contactEmail: opts.owner.email })
    .returning();
  await provisionCompanyDefaults(db, company.id);
  // Demonstração: aberto todos os dias 07:00–22:00 para sempre haver horário livre.
  await db.update(businessHours).set({ isOpen: true, openMinute: 7 * 60, closeMinute: 22 * 60 }).where(eq(businessHours.companyId, company.id));
  const ownerId = await makeUser(opts.owner.email, opts.owner.name);
  await db.insert(memberships).values({ companyId: company.id, userId: ownerId, role: "owner", canCash: true });
  if (opts.attendant) {
    const attId = await makeUser(opts.attendant.email, opts.attendant.name);
    await db.insert(memberships).values({ companyId: company.id, userId: attId, role: "attendant", canCash: false });
  }
  const ctx = await resolveTenantContext(ownerId, company.id);

  const simples = await createService(ctx, { name: "Lavagem simples", kind: "main", durationMinutes: 40, priceSmallCents: 3000, priceMediumCents: 4000, priceLargeCents: 5000 });
  const completa = await createService(ctx, { name: "Lavagem completa", kind: "main", durationMinutes: 90, priceSmallCents: 6000, priceMediumCents: 7500, priceLargeCents: 9000 });
  await createService(ctx, { name: "Higienização interna", kind: "main", durationMinutes: 180, priceSmallCents: 18000, priceMediumCents: 22000, priceLargeCents: 26000 });
  const cera = await createService(ctx, { name: "Cera", kind: "extra", durationMinutes: 20, priceSmallCents: 1500, priceMediumCents: 2000, priceLargeCents: 2500 });
  await createService(ctx, { name: "Pretinho nos pneus", kind: "extra", durationMinutes: 5, priceSmallCents: 500, priceMediumCents: 500, priceLargeCents: 800 });

  const made: Awaited<ReturnType<typeof createCustomer>>[] = [];
  for (const c of opts.customers) {
    made.push(
      await createCustomer(ctx, {
        name: c.name,
        phone: c.phone,
        vehicle: { model: c.model, size: c.size, plate: c.plate ?? "" },
        consent: c.consent,
      }),
    );
  }

  // Hoje: um pronto (pago parcial), um lavando, um que chegou; próximos horários livres de hoje e amanhã.
  const tz = ctx.timezone;
  const today = localDateKey(new Date(), tz);
  const walk = async (i: number, services: string[], extras: string[] = []) =>
    (await createAppointment(ctx, { customerId: made[i].customer.id, vehicleId: made[i].vehicle!.id, walkIn: true, serviceIds: services, extraIds: extras, idempotencyKey: randomUUID() })).appointment;

  if (opts.capacity >= 1) {
    const a1 = await walk(0, [completa.id], [cera.id]);
    await changeStatus(ctx, a1.id, "washing");
    await changeStatus(ctx, a1.id, "ready");
    await recordPayment(ctx, a1.id, { amountCents: 4000, method: "pix", idempotencyKey: randomUUID(), note: "Sinal" });
  }
  if (opts.capacity >= 2) {
    const a2 = await walk(1, [simples.id]);
    await changeStatus(ctx, a2.id, "washing");
  }
  const now = minutesOfDay(new Date(), tz);
  const nextSlot = Math.ceil((now + 120) / 30) * 30;
  if (nextSlot + 60 <= 22 * 60 && made[2]) {
    await createAppointment(ctx, { customerId: made[2].customer.id, vehicleId: made[2].vehicle!.id, date: today, time: minutesToHHMM(nextSlot), serviceIds: [simples.id], idempotencyKey: randomUUID() });
  }
  if (made[3]) {
    await createAppointment(ctx, { customerId: made[3].customer.id, vehicleId: made[3].vehicle!.id, date: addDaysToKey(today, 1), time: "09:00", serviceIds: [completa.id], extraIds: [cera.id], idempotencyKey: randomUUID() });
  }
  return company;
}

async function main() {
  if (process.argv.includes("--reset")) await reset();
  const existing = await db.select().from(companies).where(inArray(companies.slug, SLUGS));
  if (existing.length) {
    console.log("Dados de demonstração já existem. Use --reset para recriar.");
    return;
  }
  const [admin] = await db.select().from(user).where(eq(user.email, DEMO_ADMIN.email));
  if (!admin) await makeUser(DEMO_ADMIN.email, "Super Admin (demo)", true);

  await seedCompany({
    name: "Brilho Total Lava-Jato",
    slug: "brilho-total",
    owner: { email: DEMO_ACCOUNTS[0].email, name: "Carla (dona)" },
    attendant: { email: DEMO_ACCOUNTS[1].email, name: "Diego (atendente)" },
    capacity: 2,
    customers: [
      { name: "Ana Fictícia", phone: "+5511900000001", model: "Onix prata", size: "medium", plate: "ABC1D23", consent: true },
      { name: "Bruno Exemplo", phone: "+5511900000002", model: "HB20 branco", size: "small", consent: true },
      { name: "Célia Teste", phone: "+5511900000003", model: "Hilux preta", size: "large", plate: "XYZ9A87", consent: false },
      { name: "Davi Demonstração", phone: "+5511900000004", model: "Compass cinza", size: "large", consent: true },
    ],
  });
  await seedCompany({
    name: "Espuma Express",
    slug: "espuma-express",
    owner: { email: DEMO_ACCOUNTS[2].email, name: "Eduardo (dono)" },
    capacity: 1,
    customers: [
      { name: "Fernanda Fictícia", phone: "+5511900000101", model: "Kwid vermelho", size: "small", consent: false },
      { name: "Gabriel Exemplo", phone: "+5511900000102", model: "Corolla", size: "medium", plate: "QWE4R56", consent: true },
      { name: "Helena Teste", phone: "+5511900000103", model: "Tracker", size: "medium", consent: true },
      { name: "Igor Demonstração", phone: "+5511900000104", model: "S10", size: "large", consent: false },
    ],
  });
  console.log("Seed concluído.");
  console.log(`Senha de todas as contas de demonstração: ${DEMO_PASSWORD}`);
  console.log([DEMO_ADMIN, ...DEMO_ACCOUNTS].map((a) => ` - ${a.label}: ${a.email}`).join("\n"));
}

main()
  .catch((err) => {
    console.error("Erro no seed:", err);
    process.exitCode = 1;
  })
  .finally(() => getPool().end());
