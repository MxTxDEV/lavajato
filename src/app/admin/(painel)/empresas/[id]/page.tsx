import type { Metadata } from "next";
import { requirePlatformPage } from "@/server/session";
import { getCompanyForAdmin } from "@/server/services/platform";
import { ActionForm } from "@/components/action-form";
import { LinkResultForm } from "@/components/link-result-form";
import { SubmitButton } from "@/components/submit-button";
import { CompanyFields } from "@/components/company-fields";
import { Badge, Button, Card, Field, PageHeader, Section } from "@/components/ui";
import { ROLE_LABEL } from "@/lib/labels";
import { fmtDateTime, nowMs } from "@/lib/time";
import {
  activateAction,
  enterSupportAction,
  inviteOwnerAction,
  resendInviteAction,
  revokeInviteAction,
  suspendAction,
  updateCompanyAction,
} from "../../actions";

export const metadata: Metadata = { title: "Lava-jato" };

const TZ = "America/Sao_Paulo";

export default async function CompanyAdmin({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requirePlatformPage();
  const { id } = await params;
  const { company, members, invites, logs } = await getCompanyForAdmin(ctx, id);
  const now = nowMs();
  return (
    <>
      <PageHeader
        title={company.name}
        subtitle={
          <>
            {company.slug} · {company.timezone} ·{" "}
            {company.status === "active" ? <Badge tone="green">Ativa</Badge> : <Badge tone="red">Suspensa</Badge>}
          </>
        }
      />
      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card>
            <h2 className="mb-3 font-semibold">Dados da empresa</h2>
            <ActionForm action={updateCompanyAction.bind(null, company.id)}>
              <CompanyFields d={company} />
              <SubmitButton>Salvar</SubmitButton>
            </ActionForm>
          </Card>

          <Card>
            <h2 className="mb-3 font-semibold">Convidar dono</h2>
            <LinkResultForm action={inviteOwnerAction.bind(null, company.id)}>
              <Field label="E-mail do dono" htmlFor="invite-email">
                <input id="invite-email" name="email" type="email" required className="input" defaultValue={company.contactEmail ?? ""} />
              </Field>
              <SubmitButton pendingText="Gerando…">Gerar convite</SubmitButton>
            </LinkResultForm>
          </Card>

          <Section title="Convites" id="convites">
            <Card className="divide-y divide-slate-100 p-0">
              {invites.length === 0 && <p className="p-4 text-sm text-slate-500">Nenhum convite.</p>}
              {invites.map((i) => {
                const state = i.acceptedAt
                  ? ["Aceito", "green"]
                  : i.revokedAt
                    ? ["Revogado", "slate"]
                    : i.expiresAt.getTime() < now
                      ? ["Expirado", "amber"]
                      : ["Pendente", "blue"];
                const open = !i.acceptedAt && !i.revokedAt;
                return (
                  <div key={i.id} className="p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-medium">{i.email}</p>
                        <p className="text-xs text-slate-500">
                          {ROLE_LABEL[i.role]} · criado {fmtDateTime(i.createdAt, TZ)} · vence {fmtDateTime(i.expiresAt, TZ)}
                        </p>
                      </div>
                      <Badge tone={state[1] as "green"}>{state[0]}</Badge>
                    </div>
                    {(open || (!i.acceptedAt && i.expiresAt.getTime() < now && !i.revokedAt)) && (
                      <div className="mt-2 flex flex-wrap gap-2">
                        <LinkResultForm action={resendInviteAction.bind(null, company.id, i.id)}>
                          <Button size="sm" variant="secondary">Reenviar (novo link)</Button>
                        </LinkResultForm>
                        <ActionForm action={revokeInviteAction.bind(null, company.id, i.id)} confirm="Revogar este convite?">
                          <Button size="sm" variant="ghost">Revogar</Button>
                        </ActionForm>
                      </div>
                    )}
                  </div>
                );
              })}
            </Card>
          </Section>
        </div>

        <div className="space-y-6">
          {company.status === "active" && (
            <Card>
              <h2 className="mb-2 font-semibold">Entrar no lava-jato</h2>
              <ActionForm action={enterSupportAction.bind(null, company.id)}>
                <p className="mb-3 text-sm text-slate-600">
                  Abre o painel deste lava-jato com poderes de dono, por até 2 horas, para conferir se está tudo funcionando. A entrada, a saída e o que você fizer lá ficam na auditoria.
                </p>
                <SubmitButton pendingText="Entrando…">Entrar como Super Admin</SubmitButton>
              </ActionForm>
            </Card>
          )}

          <Card>
            <h2 className="mb-2 font-semibold">Situação</h2>
            {company.status === "active" ? (
              <ActionForm action={suspendAction.bind(null, company.id)} confirm="Suspender este lava-jato? O acesso da equipe e os envios automáticos serão pausados.">
                <p className="mb-3 text-sm text-slate-600">
                  Suspender pausa o acesso operacional e cancela envios automáticos pendentes. Os dados são preservados.
                </p>
                <Field label="Motivo" htmlFor="reason">
                  <input id="reason" name="reason" required className="input" />
                </Field>
                <SubmitButton variant="danger">Suspender</SubmitButton>
              </ActionForm>
            ) : (
              <ActionForm action={activateAction.bind(null, company.id)}>
                <p className="mb-3 text-sm text-slate-600">
                  Suspensa desde {company.suspendedAt ? fmtDateTime(company.suspendedAt, TZ) : "—"}. Reativar não reenvia notificações antigas.
                </p>
                <SubmitButton variant="success">Reativar</SubmitButton>
              </ActionForm>
            )}
          </Card>

          <Card>
            <h2 className="mb-2 font-semibold">Equipe</h2>
            {members.length === 0 ? (
              <p className="text-sm text-slate-500">Ninguém ativou o acesso ainda.</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {members.map((m) => (
                  <li key={m.id}>
                    <span className="font-medium">{m.name}</span> · {ROLE_LABEL[m.role]}
                    {!m.active && " (removido)"}
                    <div className="text-xs text-slate-500">{m.email}</div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <h2 className="mb-2 font-semibold">Auditoria</h2>
            <ul className="space-y-2 text-xs">
              {logs.map((l) => (
                <li key={l.id}>
                  <span className="font-mono">{l.action}</span> · {fmtDateTime(l.createdAt, TZ)}
                  <div className="text-slate-500">{l.actorEmail ?? "sistema"}</div>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}
