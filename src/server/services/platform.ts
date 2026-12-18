import { and, desc, eq, gte, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db";
import {
  appointments,
  auditLogs,
  companies,
  customers,
  invitations,
  memberships,
  messageJobs,
  user,
} from "../db/schema";
import type { PlatformContext } from "../context";
import { audit } from "../audit";
import { conflict, invalid, isUniqueViolation, notFound } from "../errors";
import { provisionCompanyDefaults } from "./provision";
import { createInvitationRecord, findInvitationOrThrow } from "./invitations";
import { isValidTimeZone } from "@/lib/time";
import { normalizePhoneE164 } from "@/lib/phone";

export const companyInputSchema = z.object({
  name: z.string().trim().min(2, "Informe o nome").max(120),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9](?:[a-z0-9-]{1,48}[a-z0-9])$/, "Use 3–50 letras minúsculas, números e hífens"),
  timezone: z.string().trim().refine(isValidTimeZone, "Fuso horário inválido"),
  contactName: z.string().trim().max(120).optional().or(z.literal("")),
  contactEmail: z.string().trim().toLowerCase().email("E-mail inválido").optional().or(z.literal("")),
  contactPhone: z.string().trim().max(30).optional().or(z.literal("")),
});

export type CompanyListItem = {
  id: string;
  name: string;
  slug: string;
  status: "active" | "suspended";
  createdAt: Date;
  members: number;
  customers: number;
  appointments30d: number;
  lastActivityAt: Date | null;
  pendingInvites: number;
};

/** Lista com métricas agregadas. Não expõe dados pessoais de clientes. */
export async function listCompanies(_ctx: PlatformContext, search?: string, status?: CompanyListItem["status"]): Promise<CompanyListItem[]> {
  const q = search?.trim();
  const since = new Date(Date.now() - 30 * 86400_000);
  const rows = await db
    .select({
      id: companies.id,
      name: companies.name,
      slug: companies.slug,
      status: companies.status,
      createdAt: companies.createdAt,
      members: sql<number>`(select count(*)::int from ${memberships} m where m.company_id = ${companies}.id and m.active)`,
      customers: sql<number>`(select count(*)::int from ${customers} c where c.company_id = ${companies}.id)`,
      appointments30d: sql<number>`(select count(*)::int from ${appointments} a where a.company_id = ${companies}.id and a.created_at >= ${since.toISOString()})`,
      lastActivityAt: sql<Date | null>`(select max(a.updated_at) from ${appointments} a where a.company_id = ${companies}.id)`,
      pendingInvites: sql<number>`(select count(*)::int from ${invitations} i where i.company_id = ${companies}.id and i.accepted_at is null and i.revoked_at is null and i.expires_at > now())`,
    })
    .from(companies)
    .where(and(q ? or(ilike(companies.name, `%${q}%`), ilike(companies.slug, `%${q}%`)) : undefined, status ? eq(companies.status, status) : undefined))
    .orderBy(desc(companies.createdAt))
    .limit(200);
  return rows.map((r) => ({ ...r, lastActivityAt: r.lastActivityAt ? new Date(r.lastActivityAt) : null }));
}

export async function platformTotals(_ctx: PlatformContext) {
  const since = new Date(Date.now() - 30 * 86400_000);
  const [t] = await db
    .select({
      companies: sql<number>`count(*)::int`,
      active: sql<number>`count(*) filter (where ${companies.status} = 'active')::int`,
      suspended: sql<number>`count(*) filter (where ${companies.status} = 'suspended')::int`,
    })
    .from(companies);
  const [a] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(appointments)
    .where(gte(appointments.createdAt, since));
  return { ...t, appointments30d: a.n };
}

export async function getCompanyForAdmin(_ctx: PlatformContext, companyId: string) {
  const [company] = await db.select().from(companies).where(eq(companies.id, companyId));
  if (!company) throw notFound("Empresa não encontrada.");
  const members = await db
    .select({
      id: memberships.id,
      role: memberships.role,
      active: memberships.active,
      name: user.name,
      email: user.email,
      createdAt: memberships.createdAt,
    })
    .from(memberships)
    .innerJoin(user, eq(user.id, memberships.userId))
    .where(eq(memberships.companyId, companyId))
    .orderBy(memberships.createdAt);
  const invites = await db
    .select()
    .from(invitations)
    .where(eq(invitations.companyId, companyId))
    .orderBy(desc(invitations.createdAt))
    .limit(20);
  const logs = await db
    .select({
      id: auditLogs.id,
      action: auditLogs.action,
      createdAt: auditLogs.createdAt,
      actorEmail: user.email,
      metadata: auditLogs.metadata,
    })
    .from(auditLogs)
    .leftJoin(user, eq(user.id, auditLogs.actorUserId))
    .where(and(eq(auditLogs.companyId, companyId), eq(auditLogs.scope, "platform")))
    .orderBy(desc(auditLogs.createdAt))
    .limit(30);
  return { company, members, invites, logs };
}

export async function createCompany(ctx: PlatformContext, raw: z.input<typeof companyInputSchema>) {
  const input = companyInputSchema.parse(raw);
  const phone = input.contactPhone ? normalizePhoneE164(input.contactPhone) : null;
  if (input.contactPhone && !phone) throw invalid("Telefone de contato inválido.");
  try {
    return await db.transaction(async (tx) => {
      const [company] = await tx
        .insert(companies)
        .values({
          name: input.name,
          slug: input.slug,
          timezone: input.timezone,
          contactName: input.contactName || null,
          contactEmail: input.contactEmail || null,
          contactPhone: phone,
        })
        .returning();
      await provisionCompanyDefaults(tx, company.id);
      await audit(tx, {
        scope: "platform",
        action: "company.created",
        actorUserId: ctx.userId,
        companyId: company.id,
        targetType: "company",
        targetId: company.id,
        metadata: { name: company.name, slug: company.slug },
      });
      return company;
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict("Já existe um lava-jato com esse slug.");
    throw err;
  }
}

export async function updateCompany(ctx: PlatformContext, companyId: string, raw: z.input<typeof companyInputSchema>) {
  const input = companyInputSchema.parse(raw);
  const phone = input.contactPhone ? normalizePhoneE164(input.contactPhone) : null;
  if (input.contactPhone && !phone) throw invalid("Telefone de contato inválido.");
  try {
    return await db.transaction(async (tx) => {
      const [c] = await tx
        .update(companies)
        .set({
          name: input.name,
          slug: input.slug,
          timezone: input.timezone,
          contactName: input.contactName || null,
          contactEmail: input.contactEmail || null,
          contactPhone: phone,
          updatedAt: new Date(),
        })
        .where(eq(companies.id, companyId))
        .returning();
      if (!c) throw notFound("Empresa não encontrada.");
      await audit(tx, {
        scope: "platform",
        action: "company.updated",
        actorUserId: ctx.userId,
        companyId,
        targetType: "company",
        targetId: companyId,
      });
      return c;
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict("Já existe um lava-jato com esse slug.");
    throw err;
  }
}

/** Convida o dono. Revoga convites pendentes anteriores do mesmo e-mail. */
export async function inviteOwner(ctx: PlatformContext, companyId: string, email: string) {
  const parsed = z.string().trim().toLowerCase().email("E-mail inválido").safeParse(email);
  if (!parsed.success) throw invalid("E-mail inválido.");
  return db.transaction(async (tx) => {
    const [c] = await tx.select().from(companies).where(eq(companies.id, companyId));
    if (!c) throw notFound("Empresa não encontrada.");
    const [su] = await tx.select({ isSuperAdmin: user.isSuperAdmin }).from(user).where(eq(user.email, parsed.data));
    if (su?.isSuperAdmin) throw invalid("Use outro e-mail: contas de Super Admin ficam separadas das empresas.");
    await tx
      .update(invitations)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(invitations.companyId, companyId),
          eq(invitations.email, parsed.data),
          isNull(invitations.acceptedAt),
          isNull(invitations.revokedAt),
        ),
      );
    const res = await createInvitationRecord(tx, {
      companyId,
      email: parsed.data,
      role: "owner",
      createdByUserId: ctx.userId,
    });
    await audit(tx, {
      scope: "platform",
      action: "invitation.created",
      actorUserId: ctx.userId,
      companyId,
      targetType: "invitation",
      targetId: res.invitation.id,
      metadata: { email: parsed.data, role: "owner" },
    });
    return res;
  });
}

/** Reenvio = novo token e nova validade; o link antigo deixa de funcionar. */
export async function resendInvitation(ctx: PlatformContext, companyId: string, invitationId: string) {
  return db.transaction(async (tx) => {
    const inv = await findInvitationOrThrow(tx, companyId, invitationId);
    if (inv.acceptedAt) throw conflict("Este convite já foi aceito.");
    await tx.update(invitations).set({ revokedAt: new Date() }).where(eq(invitations.id, inv.id));
    const res = await createInvitationRecord(tx, {
      companyId,
      email: inv.email,
      role: inv.role,
      canCash: inv.canCash,
      createdByUserId: ctx.userId,
    });
    await audit(tx, {
      scope: "platform",
      action: "invitation.resent",
      actorUserId: ctx.userId,
      companyId,
      targetType: "invitation",
      targetId: res.invitation.id,
      metadata: { previous: inv.id, email: inv.email },
    });
    return res;
  });
}

export async function revokeInvitation(ctx: PlatformContext, companyId: string, invitationId: string) {
  await db.transaction(async (tx) => {
    const inv = await findInvitationOrThrow(tx, companyId, invitationId);
    if (inv.acceptedAt) throw conflict("Este convite já foi aceito.");
    await tx.update(invitations).set({ revokedAt: new Date() }).where(eq(invitations.id, inv.id));
    await audit(tx, {
      scope: "platform",
      action: "invitation.revoked",
      actorUserId: ctx.userId,
      companyId,
      targetType: "invitation",
      targetId: inv.id,
    });
  });
}

/**
 * Suspende: bloqueia acesso operacional e cancela envios automáticos pendentes
 * (para que a reativação não dispare notificações antigas). Dados são preservados.
 */
export async function suspendCompany(ctx: PlatformContext, companyId: string, reason: string) {
  const why = reason.trim().slice(0, 300);
  if (!why) throw invalid("Informe o motivo da suspensão.");
  await db.transaction(async (tx) => {
    const [c] = await tx
      .update(companies)
      .set({ status: "suspended", suspendedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(companies.id, companyId), eq(companies.status, "active")))
      .returning();
    if (!c) throw conflict("Empresa não encontrada ou já suspensa.");
    const cancelled = await tx
      .update(messageJobs)
      .set({ status: "cancelled", reason: "Empresa suspensa", updatedAt: new Date() })
      .where(and(eq(messageJobs.companyId, companyId), inArray(messageJobs.status, ["scheduled"])))
      .returning({ id: messageJobs.id });
    await audit(tx, {
      scope: "platform",
      action: "company.suspended",
      actorUserId: ctx.userId,
      companyId,
      targetType: "company",
      targetId: companyId,
      metadata: { reason: why, cancelledJobs: cancelled.length },
    });
  });
}

export async function activateCompany(ctx: PlatformContext, companyId: string) {
  await db.transaction(async (tx) => {
    const [c] = await tx
      .update(companies)
      .set({ status: "active", suspendedAt: null, updatedAt: new Date() })
      .where(and(eq(companies.id, companyId), eq(companies.status, "suspended")))
      .returning();
    if (!c) throw conflict("Empresa não encontrada ou já ativa.");
    await audit(tx, {
      scope: "platform",
      action: "company.activated",
      actorUserId: ctx.userId,
      companyId,
      targetType: "company",
      targetId: companyId,
    });
  });
}

export async function listPlatformAudit(_ctx: PlatformContext) {
  return db
    .select({
      id: auditLogs.id,
      action: auditLogs.action,
      createdAt: auditLogs.createdAt,
      actorEmail: user.email,
      companyName: companies.name,
      metadata: auditLogs.metadata,
    })
    .from(auditLogs)
    .leftJoin(user, eq(user.id, auditLogs.actorUserId))
    .leftJoin(companies, eq(companies.id, auditLogs.companyId))
    .where(eq(auditLogs.scope, "platform"))
    .orderBy(desc(auditLogs.createdAt))
    .limit(200);
}
