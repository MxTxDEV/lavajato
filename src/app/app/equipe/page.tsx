import type { Metadata } from "next";
import { requireTenantPage } from "@/server/session";
import { listTeam } from "@/server/services/team";
import { ActionForm } from "@/components/action-form";
import { LinkResultForm } from "@/components/link-result-form";
import { SubmitButton } from "@/components/submit-button";
import { OwnerOnly } from "@/components/owner-only";
import { Badge, Button, Card, Field, PageHeader, Section } from "@/components/ui";
import { inviteAttendantAction, memberCashAction, removeMemberAction, revokeTeamInviteAction } from "@/app/app/actions";
import { ROLE_LABEL } from "@/lib/labels";
import { fmtDateTime, nowMs } from "@/lib/time";

export const metadata: Metadata = { title: "Equipe" };

export default async function TeamPage() {
  const ctx = await requireTenantPage();
  if (ctx.role !== "owner") return <OwnerOnly title="Equipe" />;
  const { members, invites } = await listTeam(ctx);
  return (
    <>
      <PageHeader title="Equipe" />
      <Section title="Pessoas" id="pessoas">
        <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white">
          {members.map((m) => (
            <li key={m.id} className="p-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="font-medium">
                    {m.name} {m.userId === ctx.userId && <span className="text-xs text-slate-500">(você)</span>}
                  </p>
                  <p className="text-xs text-slate-500">{m.email}</p>
                </div>
                <div className="flex flex-col items-end gap-1">
                  <Badge tone={m.role === "owner" ? "blue" : "slate"}>{ROLE_LABEL[m.role]}</Badge>
                  {!m.active && <Badge tone="red">Removido</Badge>}
                </div>
              </div>
              {m.role === "attendant" && m.active && (
                <div className="mt-2 flex flex-wrap gap-2">
                  <ActionForm action={memberCashAction.bind(null, m.id, !m.canCash)}>
                    <Button size="sm" variant="secondary">
                      {m.canCash ? "Tirar acesso ao caixa" : "Liberar acesso ao caixa"}
                    </Button>
                  </ActionForm>
                  <ActionForm action={removeMemberAction.bind(null, m.id)} confirm={`Remover ${m.name} da equipe?`}>
                    <Button size="sm" variant="ghost">
                      Remover
                    </Button>
                  </ActionForm>
                </div>
              )}
              {m.role === "attendant" && m.active && (
                <p className="mt-1 text-xs text-slate-500">Caixa: {m.canCash ? "liberado" : "sem acesso"}</p>
              )}
            </li>
          ))}
        </ul>
      </Section>
      {invites.length > 0 && (
        <Section title="Convites pendentes" id="convites">
          <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white text-sm">
            {invites.map((i) => (
              <li key={i.id} className="flex items-center justify-between gap-2 p-4">
                <span>
                  {i.email}
                  <span className="block text-xs text-slate-500">
                    vence {fmtDateTime(i.expiresAt, ctx.timezone)}
                    {i.expiresAt.getTime() < nowMs() && " (expirado)"}
                  </span>
                </span>
                <ActionForm action={revokeTeamInviteAction.bind(null, i.id)}>
                  <Button size="sm" variant="ghost">
                    Revogar
                  </Button>
                </ActionForm>
              </li>
            ))}
          </ul>
        </Section>
      )}
      <Card>
        <h2 className="mb-3 font-semibold">Convidar atendente</h2>
        <LinkResultForm action={inviteAttendantAction}>
          <Field label="E-mail" htmlFor="email">
            <input id="email" name="email" type="email" className="input" required />
          </Field>
          <label className="mb-3 flex items-center gap-3 text-sm">
            <input type="checkbox" name="canCash" className="h-5 w-5 accent-brand-600" />
            Pode ver e registrar no caixa
          </label>
          <SubmitButton pendingText="Gerando…">Gerar convite</SubmitButton>
        </LinkResultForm>
      </Card>
    </>
  );
}
