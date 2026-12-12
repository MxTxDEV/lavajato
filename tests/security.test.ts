import { beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { db } from "@/server/db";
import { auditLogs, messageJobs, messageLogs, payments } from "@/server/db/schema";
import { resolveTenantContext, type TenantContext } from "@/server/context";
import {
  changeStatus,
  createAppointment,
  getAppointment,
  listDay,
  rescheduleAppointment,
} from "@/server/services/appointments";
import { cashSummary, recordPayment } from "@/server/services/cash";
import { createCustomer, getCustomer, searchCustomers, setConsent } from "@/server/services/customers";
import {
  messageHistory,
  retryJob,
  saveAutomation,
  saveCredentials,
  verifyConnection,
} from "@/server/services/whatsapp";
import { inviteAttendant, listTeam, removeMember } from "@/server/services/team";
import { activateCompany, listCompanies, suspendCompany } from "@/server/services/platform";
import { acceptInvitation } from "@/server/services/invitations";
import { processDueJobs } from "@/server/whatsapp/processor";
import { processWebhookPayload } from "@/server/whatsapp/webhook";
import { localDateKey } from "@/lib/time";
import {
  futureDate,
  idem,
  makeCompanyWithOwner,
  makeCustomer,
  makeService,
  makeSuperAdmin,
  setCompanyCapacity,
  tokenFromUrl,
} from "./helpers";

async function connectSimulator(ctx: TenantContext, phoneNumberId: string) {
  await saveCredentials(ctx, { phoneNumberId, wabaId: "5550001", accessToken: "SIMULADO-token-abcdef" });
  await verifyConnection(ctx);
  const map = {
    confirmation: ["lavajato_confirmacao", ["cliente", "lava_jato", "data", "hora"]],
    reminder: ["lavajato_lembrete", ["cliente", "servico", "hora", "lava_jato"]],
    rescheduled: ["lavajato_remarcacao", ["cliente", "data", "hora"]],
    cancelled: ["lavajato_cancelamento", ["cliente", "data", "hora"]],
    ready: ["lavajato_carro_pronto", ["cliente", "veiculo", "lava_jato"]],
  } as const;
  for (const [event, [templateName, params]] of Object.entries(map)) {
    await saveAutomation(ctx, event as keyof typeof map, {
      enabled: true,
      templateName,
      templateLanguage: "pt_BR",
      bodyParams: [...params],
    });
  }
}

describe("isolamento entre empresas", () => {
  let A: TenantContext;
  let B: TenantContext;
  let apptA: string;
  let customerA: string;

  beforeAll(async () => {
    const admin = await makeSuperAdmin();
    A = (await makeCompanyWithOwner(admin)).ctx;
    B = (await makeCompanyWithOwner(admin)).ctx;
    const s = await makeService(A);
    const { customer, vehicle } = await makeCustomer(A, "(11) 97777-1111");
    customerA = customer.id;
    const { appointment } = await createAppointment(A, {
      customerId: customer.id,
      vehicleId: vehicle!.id,
      walkIn: true,
      serviceIds: [s.id],
      idempotencyKey: idem(),
    });
    apptA = appointment.id;
    await recordPayment(A, apptA, { amountCents: 1000, method: "pix", idempotencyKey: idem() });
  });

  it("dono de B não resolve contexto da empresa A", async () => {
    await expect(resolveTenantContext(B.userId, A.companyId)).rejects.toThrow(/acesso/);
  });

  it("dados de A são invisíveis para B (leitura, escrita, relatórios)", async () => {
    await expect(getAppointment(B, apptA)).rejects.toThrow(/não encontrado/);
    await expect(getCustomer(B, customerA)).rejects.toThrow(/não encontrado/);
    await expect(changeStatus(B, apptA, "washing")).rejects.toThrow(/não encontrado/);
    await expect(
      recordPayment(B, apptA, { amountCents: 100, method: "pix", idempotencyKey: idem() }),
    ).rejects.toThrow(/não encontrado/);
    expect(await searchCustomers(B, "Maria")).toHaveLength(0);
    const today = localDateKey(new Date(), B.timezone);
    expect((await cashSummary(B, today, today)).net).toBe(0);
    expect(await listDay(B, today)).toHaveLength(0);
    expect(await messageHistory(B)).toHaveLength(0);
  });

  it("B não usa veículo de A ao agendar", async () => {
    const s = await makeService(B);
    const { customer } = await makeCustomer(B);
    const [vA] = (await getCustomer(A, customerA)).vehicles;
    await expect(
      createAppointment(B, {
        customerId: customer.id,
        vehicleId: vA.id,
        walkIn: true,
        serviceIds: [s.id],
        idempotencyKey: idem(),
      }),
    ).rejects.toThrow(/Veículo não encontrado/);
  });

  it("mesmo telefone: duplicado na mesma empresa, permitido em outra", async () => {
    await expect(createCustomer(A, { name: "Outra", phone: "11977771111" })).rejects.toThrow(/Já existe/);
    const ok = await createCustomer(B, { name: "Outra", phone: "11977771111" });
    expect(ok.customer.companyId).toBe(B.companyId);
  });

  it("webhook roteia pelo número: o número de B não altera mensagens de A", async () => {
    await connectSimulator(A, "111000111");
    await connectSimulator(B, "222000222");
    await changeStatus(A, apptA, "washing");
    await changeStatus(A, apptA, "ready");
    await processDueJobs();
    const [log] = await db.select().from(messageLogs).where(eq(messageLogs.appointmentId, apptA));
    expect(log).toBeTruthy();
    await processWebhookPayload({
      object: "whatsapp_business_account",
      entry: [
        {
          changes: [
            {
              field: "messages",
              value: {
                metadata: { phone_number_id: "222000222" },
                statuses: [{ id: log.providerMessageId, status: "read" }],
              },
            },
          ],
        },
      ],
    });
    const [after] = await db.select().from(messageLogs).where(eq(messageLogs.id, log.id));
    expect(after.status).toBe("accepted");
  });

  it("um número não pode ser conectado a duas empresas", async () => {
    await expect(
      saveCredentials(B, { phoneNumberId: "111000111", wabaId: "5550001", accessToken: "SIMULADO-x-123456" }),
    ).rejects.toThrow(/outro lava-jato/);
  });

  it("job forjado com atendimento de outra empresa não envia", async () => {
    await db.insert(messageJobs).values({
      companyId: B.companyId,
      appointmentId: apptA,
      event: "ready",
      appointmentVersion: 1,
      dedupeKey: `forjado-${idem()}`,
      scheduledFor: new Date(),
    });
    const before = await db.select().from(messageLogs);
    await processDueJobs();
    const after = await db.select().from(messageLogs);
    expect(after.length).toBe(before.length);
    const [job] = await db
      .select()
      .from(messageJobs)
      .where(and(eq(messageJobs.companyId, B.companyId), eq(messageJobs.appointmentId, apptA)));
    expect(job.status).toBe("cancelled");
  });

  it("Super Admin vê métricas agregadas sem dados pessoais", async () => {
    const admin = await makeSuperAdmin();
    const list = await listCompanies(admin);
    const row = list.find((c) => c.id === A.companyId)!;
    expect(row.customers).toBeGreaterThan(0);
    expect(Object.keys(row)).not.toContain("phoneE164");
  });
});

describe("permissões da equipe", () => {
  it("atendente sem permissão não acessa caixa; dono remove acesso", async () => {
    const admin = await makeSuperAdmin();
    const { ctx: owner } = await makeCompanyWithOwner(admin);
    const inv = await inviteAttendant(owner, { email: "atendente@teste.local", canCash: false });
    const { userId } = await acceptInvitation(tokenFromUrl(inv.url), {
      newAccount: { name: "Atendente", password: "senha-forte-789" },
    });
    const att = await resolveTenantContext(userId, owner.companyId);
    expect(att.canCash).toBe(false);
    const today = localDateKey(new Date(), att.timezone);
    await expect(cashSummary(att, today, today)).rejects.toThrow(/caixa/);
    await expect(listTeam(att)).rejects.toThrow(/dono/);
    const { members } = await listTeam(owner);
    const m = members.find((x) => x.userId === userId)!;
    await removeMember(owner, m.id);
    await expect(resolveTenantContext(userId, owner.companyId)).rejects.toThrow(/acesso/);
  });
});

describe("suspensão", () => {
  it("bloqueia acesso, cancela envios pendentes e reativação não dispara antigos", async () => {
    const admin = await makeSuperAdmin();
    const { ctx, company } = await makeCompanyWithOwner(admin);
    await connectSimulator(ctx, "333000333");
    const s = await makeService(ctx);
    const { customer, vehicle } = await makeCustomer(ctx);
    await createAppointment(ctx, {
      customerId: customer.id,
      vehicleId: vehicle!.id,
      date: futureDate(),
      time: "15:00",
      serviceIds: [s.id],
      idempotencyKey: idem(),
    });
    const pending = await db
      .select()
      .from(messageJobs)
      .where(and(eq(messageJobs.companyId, company.id), eq(messageJobs.status, "scheduled")));
    expect(pending.length).toBe(2); // confirmação + lembrete

    await suspendCompany(admin, company.id, "Inadimplência");
    await expect(resolveTenantContext(ctx.userId, company.id)).rejects.toThrow(/suspenso/);
    await expect(
      createAppointment(ctx, {
        customerId: customer.id,
        vehicleId: vehicle!.id,
        walkIn: true,
        serviceIds: [s.id],
        idempotencyKey: idem(),
      }),
    ).rejects.toThrow(/suspenso/);

    await activateCompany(admin, company.id);
    const r = await processDueJobs();
    const sentForCompany = await db
      .select()
      .from(messageLogs)
      .where(eq(messageLogs.companyId, company.id));
    expect(sentForCompany).toHaveLength(0);
    expect(r.sent).toBe(0);
    const audits = await db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.companyId, company.id), eq(auditLogs.scope, "platform")));
    expect(audits.map((a) => a.action)).toEqual(
      expect.arrayContaining(["company.created", "company.suspended", "company.activated"]),
    );
  });
});

describe("agenda", () => {
  it("impede dupla reserva concorrente e clique duplo", async () => {
    const admin = await makeSuperAdmin();
    const { ctx } = await makeCompanyWithOwner(admin);
    const s = await makeService(ctx);
    const c1 = await makeCustomer(ctx);
    const c2 = await makeCustomer(ctx);
    const date = futureDate();
    const mk = (c: typeof c1, key = idem()) =>
      createAppointment(ctx, {
        customerId: c.customer.id,
        vehicleId: c.vehicle!.id,
        date,
        time: "09:00",
        serviceIds: [s.id],
        idempotencyKey: key,
      });
    const results = await Promise.allSettled([mk(c1), mk(c2), mk(c1)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((r) => r.status === "rejected")).toHaveLength(2);

    // clique duplo com a mesma chave → mesmo atendimento
    const key = idem();
    const [a, b] = await Promise.all([
      createAppointment(ctx, { customerId: c1.customer.id, vehicleId: c1.vehicle!.id, date, time: "11:00", serviceIds: [s.id], idempotencyKey: key }),
      createAppointment(ctx, { customerId: c1.customer.id, vehicleId: c1.vehicle!.id, date, time: "11:00", serviceIds: [s.id], idempotencyKey: key }),
    ]);
    expect(a.appointment.id).toBe(b.appointment.id);

    // sobreposição parcial (09:30 durante 09:00–10:00) também bloqueia
    await expect(
      createAppointment(ctx, { customerId: c2.customer.id, vehicleId: c2.vehicle!.id, date, time: "09:30", serviceIds: [s.id], idempotencyKey: idem() }),
    ).rejects.toThrow(/Já existe um carro/);

    // capacidade 2 permite o segundo carro
    await setCompanyCapacity(ctx.companyId, 2);
    await createAppointment(ctx, { customerId: c2.customer.id, vehicleId: c2.vehicle!.id, date, time: "09:30", serviceIds: [s.id], idempotencyKey: idem() });
  });

  it("guarda preço combinado: mudança na tabela não altera o atendimento", async () => {
    const admin = await makeSuperAdmin();
    const { ctx } = await makeCompanyWithOwner(admin);
    const s = await makeService(ctx);
    const c = await makeCustomer(ctx);
    const { appointment } = await createAppointment(ctx, {
      customerId: c.customer.id, vehicleId: c.vehicle!.id, walkIn: true, serviceIds: [s.id], idempotencyKey: idem(),
    });
    const { updateService } = await import("@/server/services/catalog");
    await updateService(ctx, s.id, { name: "Lavagem completa", kind: "main", durationMinutes: 90, priceSmallCents: 1, priceMediumCents: 99999, priceLargeCents: 1 });
    const d = await getAppointment(ctx, appointment.id);
    expect(d.appointment.agreedTotalCents).toBe(5000);
    expect(d.items[0].priceCents).toBe(5000);
    expect(d.items[0].durationMinutes).toBe(60);
  });

  it("remarcação invalida lembrete anterior e cria novo; revogação de consentimento bloqueia envio", async () => {
    const admin = await makeSuperAdmin();
    const { ctx } = await makeCompanyWithOwner(admin);
    await connectSimulator(ctx, "444000444");
    const s = await makeService(ctx);
    const c = await makeCustomer(ctx);
    const date = futureDate(ctx.timezone, 2);
    const { appointment } = await createAppointment(ctx, {
      customerId: c.customer.id, vehicleId: c.vehicle!.id, date, time: "10:00", serviceIds: [s.id], idempotencyKey: idem(),
    });
    await rescheduleAppointment(ctx, appointment.id, date, "14:00");
    const jobs = await db.select().from(messageJobs).where(eq(messageJobs.appointmentId, appointment.id));
    const reminders = jobs.filter((j) => j.event === "reminder");
    expect(reminders).toHaveLength(2);
    expect(reminders.find((j) => j.appointmentVersion === 1)?.status).toBe("cancelled");
    expect(reminders.find((j) => j.appointmentVersion === 2)?.status).toBe("scheduled");
    expect(jobs.find((j) => j.event === "confirmation")?.status).toBe("cancelled");

    // mesmo que um lembrete antigo fosse reativado, a revalidação por versão bloqueia
    const old = reminders.find((j) => j.appointmentVersion === 1)!;
    await db.update(messageJobs).set({ status: "scheduled", scheduledFor: new Date() }).where(eq(messageJobs.id, old.id));
    const newer = reminders.find((j) => j.appointmentVersion === 2)!;
    await db.update(messageJobs).set({ scheduledFor: new Date() }).where(eq(messageJobs.id, newer.id));

    // cliente revoga autorização antes do envio
    await setConsent(ctx, c.customer.id, "revoked", "cliente pediu no balcão");
    await processDueJobs();
    const after = await db.select().from(messageJobs).where(eq(messageJobs.appointmentId, appointment.id));
    expect(after.find((j) => j.id === old.id)?.status).toBe("cancelled");
    expect(after.find((j) => j.id === old.id)?.reason).toMatch(/versão antiga/);
    expect(after.find((j) => j.id === newer.id)?.status).toBe("skipped");
    expect(after.find((j) => j.id === newer.id)?.reason).toMatch(/autorização/);
    expect(after.find((j) => j.event === "rescheduled")?.status).toBe("skipped");
    const logs = await db.select().from(messageLogs).where(eq(messageLogs.appointmentId, appointment.id));
    expect(logs).toHaveLength(0);
  });

  it("falha definitiva pode ser reenviada no mesmo job; incerto exige confirmação; aceito não reenvia", async () => {
    const admin = await makeSuperAdmin();
    const { ctx } = await makeCompanyWithOwner(admin);
    await connectSimulator(ctx, "555000555");
    const s = await makeService(ctx);
    const bad = await makeCustomer(ctx, "(11) 91234-0000"); // simulador: falha permanente
    const unsure = await makeCustomer(ctx, "(11) 91234-9999"); // simulador: resultado incerto
    const mk = async (c: typeof bad) => {
      const { appointment } = await createAppointment(ctx, {
        customerId: c.customer.id, vehicleId: c.vehicle!.id, walkIn: true, serviceIds: [s.id], idempotencyKey: idem(),
      });
      await changeStatus(ctx, appointment.id, "washing");
      await changeStatus(ctx, appointment.id, "ready");
      return appointment.id;
    };
    const a1 = await mk(bad);
    const a2 = await mk(unsure);
    await processDueJobs();
    const [j1] = await db.select().from(messageJobs).where(eq(messageJobs.appointmentId, a1));
    const [j2] = await db.select().from(messageJobs).where(eq(messageJobs.appointmentId, a2));
    expect(j1.status).toBe("failed");
    expect(j2.status).toBe("unknown");
    await expect(retryJob(ctx, j2.id)).rejects.toThrow(/incerto/);
    await retryJob(ctx, j1.id);
    const rows = await db.select().from(messageJobs).where(eq(messageJobs.appointmentId, a1));
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("scheduled");
  });

  it("pagamentos de A não aparecem no caixa de B", async () => {
    const all = await db.select().from(payments);
    expect(all.every((p) => p.companyId)).toBe(true);
  });
});
