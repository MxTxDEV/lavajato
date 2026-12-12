import { and, eq, gt, isNull } from "drizzle-orm";
import { db, type DbOrTx } from "../db";
import { account, companies, invitations, memberships, user } from "../db/schema";
import { randomToken, sha256Hex } from "../crypto";
import { AppError, conflict, invalid, notFound } from "../errors";
import { audit } from "../audit";
import { getAuth } from "../auth/auth";
import type { Role } from "../context";

export const INVITE_TTL_DAYS = 7;

export function inviteUrl(token: string) {
  const base = process.env.BETTER_AUTH_URL ?? "http://localhost:3000";
  return `${base.replace(/\/$/, "")}/convite/${token}`;
}

/** Cria convite de uso único. Retorna o token em texto (só existe aqui e no link). */
export async function createInvitationRecord(
  tx: DbOrTx,
  input: { companyId: string; email: string; role: Role; canCash?: boolean; createdByUserId: string },
) {
  const token = randomToken(32);
  const [inv] = await tx
    .insert(invitations)
    .values({
      companyId: input.companyId,
      email: input.email.trim().toLowerCase(),
      role: input.role,
      canCash: input.role === "owner" ? true : (input.canCash ?? false),
      tokenHash: sha256Hex(token),
      expiresAt: new Date(Date.now() + INVITE_TTL_DAYS * 86400_000),
      createdByUserId: input.createdByUserId,
    })
    .returning();
  return { invitation: inv, token, url: inviteUrl(token) };
}

export type InvitationView = {
  id: string;
  email: string;
  role: Role;
  companyName: string;
  companyStatus: "active" | "suspended";
  state: "valid" | "expired" | "revoked" | "accepted";
  hasAccount: boolean;
};

export async function getInvitationByToken(token: string): Promise<InvitationView | null> {
  if (!token || token.length > 200) return null;
  const [row] = await db
    .select({ inv: invitations, companyName: companies.name, companyStatus: companies.status })
    .from(invitations)
    .innerJoin(companies, eq(companies.id, invitations.companyId))
    .where(eq(invitations.tokenHash, sha256Hex(token)))
    .limit(1);
  if (!row) return null;
  const { inv } = row;
  const state = inv.acceptedAt
    ? "accepted"
    : inv.revokedAt
      ? "revoked"
      : inv.expiresAt.getTime() <= Date.now()
        ? "expired"
        : "valid";
  const [existing] = await db.select({ id: user.id }).from(user).where(eq(user.email, inv.email)).limit(1);
  return {
    id: inv.id,
    email: inv.email,
    role: inv.role,
    companyName: row.companyName,
    companyStatus: row.companyStatus,
    state,
    hasAccount: !!existing,
  };
}

/**
 * Consome o convite (uso único, atômico) e cria o vínculo.
 * - Se `newAccount` for informado, cria o usuário (e-mail do convite) com senha.
 * - Senão, `existingUserId` precisa ser o dono do e-mail convidado (sessão atual).
 */
export async function acceptInvitation(
  token: string,
  opts: { newAccount?: { name: string; password: string }; existingUserId?: string },
): Promise<{ userId: string; companyId: string; email: string }> {
  const tokenHash = sha256Hex(token);
  const auth = getAuth();
  const authCtx = await auth.$context;

  if (opts.newAccount) {
    const pw = opts.newAccount.password;
    if (pw.length < 10 || pw.length > 128) throw invalid("A senha precisa ter entre 10 e 128 caracteres.");
  }
  const passwordHash = opts.newAccount ? await authCtx.password.hash(opts.newAccount.password) : null;

  return db.transaction(async (tx) => {
    const [inv] = await tx
      .update(invitations)
      .set({ acceptedAt: new Date() })
      .where(
        and(
          eq(invitations.tokenHash, tokenHash),
          isNull(invitations.acceptedAt),
          isNull(invitations.revokedAt),
          gt(invitations.expiresAt, new Date()),
        ),
      )
      .returning();
    if (!inv) throw new AppError("VALIDATION", "Convite inválido, expirado, revogado ou já utilizado.");

    const [company] = await tx.select().from(companies).where(eq(companies.id, inv.companyId));
    if (!company || company.status !== "active") throw new AppError("SUSPENDED", "Este lava-jato está suspenso.");

    let userId: string;
    const [existing] = await tx.select().from(user).where(eq(user.email, inv.email)).limit(1);
    if (opts.newAccount) {
      if (existing) throw conflict("Já existe uma conta com este e-mail. Entre com ela para aceitar o convite.");
      userId = randomToken(18);
      const now = new Date();
      await tx.insert(user).values({
        id: userId,
        name: opts.newAccount.name.trim(),
        email: inv.email,
        emailVerified: true, // e-mail comprovado pelo link de convite
        createdAt: now,
        updatedAt: now,
      });
      await tx.insert(account).values({
        id: randomToken(18),
        accountId: userId,
        providerId: "credential",
        userId,
        password: passwordHash,
        createdAt: now,
        updatedAt: now,
      });
    } else {
      if (!opts.existingUserId || !existing || existing.id !== opts.existingUserId) {
        throw new AppError("FORBIDDEN", "Entre com a conta do e-mail convidado para aceitar.");
      }
      if (existing.isSuperAdmin) throw new AppError("FORBIDDEN", "Contas de Super Admin não podem ter vínculo com empresas.");
      userId = existing.id;
    }

    const [prev] = await tx
      .select()
      .from(memberships)
      .where(and(eq(memberships.companyId, inv.companyId), eq(memberships.userId, userId)));
    if (prev) {
      await tx
        .update(memberships)
        .set({ active: true, role: inv.role, canCash: inv.canCash, removedAt: null })
        .where(eq(memberships.id, prev.id));
    } else {
      await tx.insert(memberships).values({ companyId: inv.companyId, userId, role: inv.role, canCash: inv.canCash });
    }
    await tx.update(invitations).set({ acceptedByUserId: userId }).where(eq(invitations.id, inv.id));
    await audit(tx, {
      scope: "tenant",
      action: "invitation.accepted",
      actorUserId: userId,
      companyId: inv.companyId,
      targetType: "invitation",
      targetId: inv.id,
      metadata: { role: inv.role },
    });
    return { userId, companyId: inv.companyId, email: inv.email };
  });
}

export async function findInvitationOrThrow(conn: DbOrTx, companyId: string, invitationId: string) {
  const [inv] = await conn
    .select()
    .from(invitations)
    .where(and(eq(invitations.id, invitationId), eq(invitations.companyId, companyId)));
  if (!inv) throw notFound("Convite não encontrado.");
  return inv;
}
