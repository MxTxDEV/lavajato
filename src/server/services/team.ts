import { and, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db";
import { invitations, memberships, session, user } from "../db/schema";
import { assertOwner, type TenantContext } from "../context";
import { audit } from "../audit";
import { conflict, forbidden, invalid, notFound } from "../errors";
import { createInvitationRecord, findInvitationOrThrow } from "./invitations";

export async function listTeam(ctx: TenantContext) {
  assertOwner(ctx);
  const members = await db
    .select({
      id: memberships.id,
      userId: memberships.userId,
      role: memberships.role,
      canCash: memberships.canCash,
      active: memberships.active,
      name: user.name,
      email: user.email,
    })
    .from(memberships)
    .innerJoin(user, eq(user.id, memberships.userId))
    .where(eq(memberships.companyId, ctx.companyId))
    .orderBy(desc(memberships.active), memberships.createdAt);
  const invites = await db
    .select()
    .from(invitations)
    .where(
      and(eq(invitations.companyId, ctx.companyId), isNull(invitations.acceptedAt), isNull(invitations.revokedAt)),
    )
    .orderBy(desc(invitations.createdAt));
  return { members, invites };
}

export async function inviteAttendant(ctx: TenantContext, raw: { email: string; canCash: boolean }) {
  assertOwner(ctx);
  const email = z.string().trim().toLowerCase().email().safeParse(raw.email);
  if (!email.success) throw invalid("E-mail inválido.");
  return db.transaction(async (tx) => {
    const [su] = await tx.select({ isSuperAdmin: user.isSuperAdmin }).from(user).where(eq(user.email, email.data));
    if (su?.isSuperAdmin) throw invalid("Este e-mail não pode ser convidado.");
    await tx
      .update(invitations)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(invitations.companyId, ctx.companyId),
          eq(invitations.email, email.data),
          isNull(invitations.acceptedAt),
          isNull(invitations.revokedAt),
        ),
      );
    const res = await createInvitationRecord(tx, {
      companyId: ctx.companyId,
      email: email.data,
      role: "attendant",
      canCash: raw.canCash,
      createdByUserId: ctx.userId,
    });
    await audit(tx, {
      scope: "tenant",
      action: "team.invited",
      actorUserId: ctx.userId,
      companyId: ctx.companyId,
      targetType: "invitation",
      targetId: res.invitation.id,
      metadata: { email: email.data, canCash: raw.canCash },
    });
    return res;
  });
}

export async function revokeTeamInvitation(ctx: TenantContext, invitationId: string) {
  assertOwner(ctx);
  await db.transaction(async (tx) => {
    const inv = await findInvitationOrThrow(tx, ctx.companyId, invitationId);
    if (inv.acceptedAt) throw conflict("Convite já aceito.");
    await tx.update(invitations).set({ revokedAt: new Date() }).where(eq(invitations.id, inv.id));
    await audit(tx, {
      scope: "tenant",
      action: "team.invitation_revoked",
      actorUserId: ctx.userId,
      companyId: ctx.companyId,
      targetType: "invitation",
      targetId: inv.id,
    });
  });
}

async function findMember(ctx: TenantContext, membershipId: string) {
  const [m] = await db
    .select()
    .from(memberships)
    .where(and(eq(memberships.id, membershipId), eq(memberships.companyId, ctx.companyId)));
  if (!m) throw notFound("Pessoa não encontrada na equipe.");
  return m;
}

export async function setMemberCash(ctx: TenantContext, membershipId: string, canCash: boolean) {
  assertOwner(ctx);
  const m = await findMember(ctx, membershipId);
  if (m.role === "owner") throw invalid("O dono sempre tem acesso ao caixa.");
  await db.transaction(async (tx) => {
    await tx.update(memberships).set({ canCash }).where(eq(memberships.id, m.id));
    await audit(tx, {
      scope: "tenant",
      action: "team.cash_permission",
      actorUserId: ctx.userId,
      companyId: ctx.companyId,
      targetType: "membership",
      targetId: m.id,
      metadata: { canCash },
    });
  });
}

export async function removeMember(ctx: TenantContext, membershipId: string) {
  assertOwner(ctx);
  const m = await findMember(ctx, membershipId);
  if (m.userId === ctx.userId) throw forbidden("Você não pode remover a si mesmo.");
  if (m.role === "owner") throw forbidden("Não é possível remover outro dono por aqui. Fale com o suporte.");
  await db.transaction(async (tx) => {
    await tx.update(memberships).set({ active: false, removedAt: new Date() }).where(eq(memberships.id, m.id));
    // Encerra sessões abertas se a pessoa não tiver outro vínculo ativo.
    const others = await tx
      .select({ id: memberships.id })
      .from(memberships)
      .where(and(eq(memberships.userId, m.userId), eq(memberships.active, true)));
    if (others.length === 0) await tx.delete(session).where(eq(session.userId, m.userId));
    await audit(tx, {
      scope: "tenant",
      action: "team.removed",
      actorUserId: ctx.userId,
      companyId: ctx.companyId,
      targetType: "membership",
      targetId: m.id,
    });
  });
}
