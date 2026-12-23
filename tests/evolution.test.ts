import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { db } from "@/server/db";
import { messageJobs, messageLogs } from "@/server/db/schema";
import type { TenantContext } from "@/server/context";
import { changeStatus, createAppointment } from "@/server/services/appointments";
import { connectEvolution, disconnectEvolution, refreshEvolution, saveEvolutionAutomations } from "@/server/services/evolution";
import { getWhatsAppSettings, saveManualTemplate } from "@/server/services/whatsapp";
import { processDueJobs } from "@/server/whatsapp/processor";
import { evolutionInstance } from "@/server/whatsapp/evolution-client";
import { idem, makeCompanyWithOwner, makeCustomer, makeService, makeSuperAdmin } from "./helpers";

/** Servidor Evolution falso: guarda o estado de cada instância e o que foi enviado. */
const states = new Map<string, string>();
const sent: { instance: string; number: string; text: string }[] = [];
let failure: { status: number; body: string } | null = null;
let server: Server;
const saved = { ...process.env };

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const reply = (status: number, body: unknown) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(typeof body === "string" ? body : JSON.stringify(body));
      };
      if (req.headers.apikey !== "chave-teste") return reply(401, {});
      const url = new URL(req.url ?? "/", "http://x");
      const [, group, action, instance = ""] = url.pathname.split("/");
      const route = `${group}/${action}`;
      if (route === "instance/create") {
        const name = JSON.parse(raw).instanceName as string;
        states.set(name, "connecting");
        return reply(201, { instance: { instanceName: name }, qrcode: { base64: "data:image/png;base64,AAAA" } });
      }
      if (route === "instance/fetchInstances") {
        return reply(200, [{ name: url.searchParams.get("instanceName"), ownerJid: "5511977776666@s.whatsapp.net" }]);
      }
      if (!states.has(instance)) return reply(404, {});
      if (route === "instance/connectionState") return reply(200, { instance: { state: states.get(instance) } });
      if (route === "instance/connect") return reply(200, { code: "2@codigo" });
      if (route === "instance/logout") {
        states.set(instance, "close");
        return reply(200, {});
      }
      if (route === "message/sendText") {
        if (failure) return reply(failure.status, failure.body);
        sent.push({ instance, ...JSON.parse(raw) });
        return reply(201, { key: { id: `EVO-${idem()}` } });
      }
      return reply(404, {});
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  process.env.WHATSAPP_PROVIDER = "evolution";
  process.env.EVOLUTION_API_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  process.env.EVOLUTION_API_KEY = "chave-teste";
});

afterAll(() => {
  process.env = saved;
  server.close();
});

beforeEach(() => {
  sent.length = 0;
  failure = null;
});

async function connected() {
  const { ctx } = await makeCompanyWithOwner(await makeSuperAdmin());
  const qr = await connectEvolution(ctx);
  expect(qr.image).toMatch(/^data:image\/png/);
  states.set(evolutionInstance(ctx.companyId), "open");
  expect(await refreshEvolution(ctx)).toEqual({ connected: true });
  return ctx;
}

async function readyCar(ctx: TenantContext, consent = true) {
  const service = await makeService(ctx);
  const c = await makeCustomer(ctx, "(11) 91234-5678", consent);
  const { appointment } = await createAppointment(ctx, {
    customerId: c.customer.id, vehicleId: c.vehicle!.id, walkIn: true, serviceIds: [service.id], idempotencyKey: idem(),
  });
  await changeStatus(ctx, appointment.id, "washing");
  await changeStatus(ctx, appointment.id, "ready");
  return appointment.id;
}

const jobOf = async (id: string) =>
  (await db.select().from(messageJobs).where(and(eq(messageJobs.appointmentId, id), eq(messageJobs.event, "ready"))))[0];

describe("Evolution API", () => {
  it("conecta por QR Code e envia o texto editado pelo dono pela instância da empresa", async () => {
    const ctx = await connected();
    expect((await getWhatsAppSettings(ctx)).config?.displayPhoneNumber).toBe("+5511977776666");
    await saveManualTemplate(ctx, "ready", "{{cliente}}, o {{veiculo}} ficou pronto!");
    await saveEvolutionAutomations(ctx, ["ready"]);
    const id = await readyCar(ctx);
    await processDueJobs();
    expect(sent).toEqual([
      { instance: evolutionInstance(ctx.companyId), number: "5511912345678", text: "Maria, o Onix (ABC1D23) ficou pronto!" },
    ]);
    expect((await jobOf(id)).status).toBe("sent");
    const [log] = await db.select().from(messageLogs).where(eq(messageLogs.appointmentId, id));
    expect(log.simulated).toBe(false);
  });

  it("não envia sem autorização do cliente", async () => {
    const ctx = await connected();
    await saveEvolutionAutomations(ctx, ["ready"]);
    const id = await readyCar(ctx, false);
    await processDueJobs();
    expect(sent).toHaveLength(0);
    expect((await jobOf(id)).status).toBe("skipped");
  });

  it("só reagenda falhas em que a mensagem com certeza não saiu", async () => {
    const ctx = await connected();
    await saveEvolutionAutomations(ctx, ["ready"]);
    const cases = [
      [500, '{"message":"Connection Closed"}', "scheduled"],
      [400, '{"message":[{"exists":false}]}', "failed"],
      [502, "bad gateway", "unknown"],
    ] as const;
    const service = await makeService(ctx);
    for (const [status, body, expected] of cases) {
      failure = { status, body };
      const c = await makeCustomer(ctx);
      const { appointment } = await createAppointment(ctx, {
        customerId: c.customer.id, vehicleId: c.vehicle!.id, walkIn: true, serviceIds: [service.id], idempotencyKey: idem(),
      });
      await changeStatus(ctx, appointment.id, "washing");
      await changeStatus(ctx, appointment.id, "ready");
      await processDueJobs();
      expect((await jobOf(appointment.id)).status).toBe(expected);
    }
  });

  it("exige conexão para ligar, avisa a queda e desliga tudo ao desconectar", async () => {
    const { ctx: offline } = await makeCompanyWithOwner(await makeSuperAdmin());
    await expect(saveEvolutionAutomations(offline, ["ready"])).rejects.toThrow(/QR Code/);

    const ctx = await connected();
    await saveEvolutionAutomations(ctx, ["ready", "reminder"]);
    states.set(evolutionInstance(ctx.companyId), "close");
    expect(await refreshEvolution(ctx)).toEqual({ connected: false });
    expect((await getWhatsAppSettings(ctx)).config?.status).toBe("error");

    await disconnectEvolution(ctx);
    const after = await getWhatsAppSettings(ctx);
    expect(after.config?.status).toBe("not_configured");
    expect(after.automations.every((a) => !a.enabled)).toBe(true);
  });
});
