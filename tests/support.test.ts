import { beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { db } from "@/server/db";
import { auditLogs, supportSessions, user } from "@/server/db/schema";
import type { PlatformContext } from "@/server/context";
import { endSupportSession, resolveSupportContext, startSupportSession } from "@/server/services/support";
import { suspendCompany, activateCompany } from "@/server/services/platform";
import { createService } from "@/server/services/catalog";
import { listDay } from "@/server/services/appointments";
import { localDateKey } from "@/lib/time";
import { makeCompanyWithOwner, makeSuperAdmin } from "./helpers";

describe("modo suporte (Super Admin dentro do lava-jato)", () => {
  let admin: PlatformContext;
  let other: PlatformContext;
  let companyId: string;
  const sessionExpiry = () => new Date(Date.now() + 24 * 60 * 60 * 1000);

  beforeAll(async () => {
    admin = await makeSuperAdmin();
    other = await makeSuperAdmin();
    companyId = (await makeCompanyWithOwner(admin)).company.id;
  });

  it("entra com poderes de dono, enxerga a empresa e registra na auditoria", async () => {
    const s = await startSupportSession(admin, companyId, sessionExpiry());
    const ctx = await resolveSupportContext(admin.userId, s.id);
    expect(ctx).toMatchObject({ companyId, role: "owner", canCash: true, supportSessionId: s.id });
    await expect(listDay(ctx, localDateKey(new Date(), ctx.timezone))).resolves.toBeDefined();
    const logs = await db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.action, "support.started"), eq(auditLogs.targetId, s.id)));
    expect(logs).toHaveLength(1);
    expect(logs[0].actorUserId).toBe(admin.userId);
  });

  it("segue a validade do login e guarda ações sensíveis só na auditoria interna", async () => {
    const expiry = sessionExpiry();
    const s = await startSupportSession(admin, companyId, expiry);
    expect(s.expiresAt.getTime()).toBe(expiry.getTime());
    const ctx = await resolveSupportContext(admin.userId, s.id);
    const service = await createService(ctx, { name:"Lavagem do teste", kind:"main", durationMinutes:30, priceSmallCents:1000, priceMediumCents:1500, priceLargeCents:2000 });
    const rows = await db.select().from(auditLogs).where(and(eq(auditLogs.action,"service.created"),eq(auditLogs.targetId,service.id)));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({scope:"platform", actorUserId:admin.userId, companyId, metadata:{supportSessionId:s.id}});
  });

  it("o cookie de um Super Admin não serve para outro usuário", async () => {
    const s = await startSupportSession(admin, companyId, sessionExpiry());
    await expect(resolveSupportContext(other.userId, s.id)).rejects.toThrow();
  });

  it("recusa id inválido, sessão encerrada e sessão vencida", async () => {
    await expect(resolveSupportContext(admin.userId, "não-é-uuid")).rejects.toThrow();
    const s = await startSupportSession(admin, companyId, sessionExpiry());
    expect(await endSupportSession(admin.userId, s.id)).toBe(companyId);
    await expect(resolveSupportContext(admin.userId, s.id)).rejects.toThrow();
    const ended = await db.select().from(auditLogs).where(and(eq(auditLogs.action, "support.ended"), eq(auditLogs.targetId, s.id)));
    expect(ended).toHaveLength(1);

    const v = await startSupportSession(admin, companyId, sessionExpiry());
    await db.update(supportSessions).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(supportSessions.id, v.id));
    await expect(resolveSupportContext(admin.userId, v.id)).rejects.toThrow();
  });

  it("abrir outro modo suporte encerra o anterior", async () => {
    const a = await startSupportSession(admin, companyId, sessionExpiry());
    const b = await startSupportSession(admin, companyId, sessionExpiry());
    await expect(resolveSupportContext(admin.userId, a.id)).rejects.toThrow();
    await expect(resolveSupportContext(admin.userId, b.id)).resolves.toBeDefined();
  });

  it("perde o acesso se deixar de ser Super Admin", async () => {
    const s = await startSupportSession(other, companyId, sessionExpiry());
    await db.update(user).set({ isSuperAdmin: false }).where(eq(user.id, other.userId));
    await expect(resolveSupportContext(other.userId, s.id)).rejects.toThrow();
    await db.update(user).set({ isSuperAdmin: true }).where(eq(user.id, other.userId));
  });

  it("não entra em lava-jato suspenso", async () => {
    const s = await startSupportSession(admin, companyId, sessionExpiry());
    await suspendCompany(admin, companyId, "teste");
    await expect(resolveSupportContext(admin.userId, s.id)).rejects.toThrow(/suspenso/);
    await expect(startSupportSession(admin, companyId, sessionExpiry())).rejects.toThrow(/suspenso/);
    await activateCompany(admin, companyId);
  });
});
