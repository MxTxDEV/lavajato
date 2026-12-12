import type { Metadata } from "next";
import Link from "next/link";
import { requireTenantPage } from "@/server/session";
import { ACTION_LABEL, NEXT_STATUS, getAppointment } from "@/server/services/appointments";
import { manualMessage } from "@/server/services/whatsapp";
import { orNotFound } from "@/server/page-helpers";
import { providerMode } from "@/server/whatsapp";
import { ActionForm } from "@/components/action-form";
import { SubmitButton } from "@/components/submit-button";
import { Badge, Button, Card, Field, Notice, Section, StatusBadge, buttonClass } from "@/components/ui";
import {
  changeStatusAction,
  notesAction,
  paymentAction,
  refundAction,
  rescheduleAction,
  retryJobAction,
  simulateStatusAction,
} from "@/app/app/actions";
import { centsToInput, formatBRL } from "@/lib/money";
import { formatPhoneBR } from "@/lib/phone";
import {
  DELIVERY_STATUS_LABEL,
  EVENT_LABEL,
  JOB_STATUS_LABEL,
  METHOD_LABEL,
  SIZE_LABEL,
  STATUS_LABEL,
  type AppointmentStatus,
  type MessageEvent,
} from "@/lib/labels";
import { fmtDate, fmtDateTime, fmtTime, localDateKey } from "@/lib/time";

export const metadata: Metadata = { title: "Atendimento" };

const SUGGESTED_EVENT: Partial<Record<AppointmentStatus, MessageEvent>> = {
  scheduled: "confirmation",
  arrived: "confirmation",
  washing: "ready",
  ready: "ready",
  delivered: "ready",
  cancelled: "cancelled",
  no_show: "cancelled",
};

const BACK: Partial<Record<AppointmentStatus, AppointmentStatus>> = {
  arrived: "scheduled",
  washing: "arrived",
  ready: "washing",
};

export default async function AppointmentPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ novo?: string }>;
}) {
  const ctx = await requireTenantPage();
  const { id } = await params;
  const { novo } = await searchParams;
  const d = await orNotFound(getAppointment(ctx, id));
  const a = d.appointment;
  const tz = ctx.timezone;
  const next = NEXT_STATUS[a.status];
  const back = BACK[a.status];
  const suggested = SUGGESTED_EVENT[a.status] ?? "ready";
  const msg = await manualMessage(ctx, a.id, suggested);
  const balance = a.agreedTotalCents - a.paidCents;
  const isOwner = ctx.role === "owner";
  const simulator = providerMode() === "simulator";
  const refundedOf = (pid: string) =>
    (d.payments ?? []).filter((p) => p.refundOfId === pid).reduce((s, p) => s + p.amountCents, 0);

  return (
    <>
      {novo && (
        <div className="mb-4">
          <Notice tone="success">{a.status === "arrived" ? "Chegada registrada." : "Atendimento agendado."}</Notice>
        </div>
      )}
      <header className="mb-4">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm text-slate-500">
            {fmtDate(a.startsAt, tz)} · {fmtTime(a.startsAt, tz)}–{fmtTime(a.endsAt, tz)}
            {a.walkIn && " · sem agendamento"}
          </p>
          <StatusBadge status={a.status} />
        </div>
        <h1 className="mt-1 text-2xl font-bold">
          {a.vehicleModel}
          {a.vehiclePlate && <span className="ml-2 font-mono text-base text-slate-500">{a.vehiclePlate}</span>}
        </h1>
        <p className="text-slate-600">
          <Link href={`/app/clientes/${a.customerId}`} className="underline">
            {a.customerName}
          </Link>{" "}
          · {formatPhoneBR(a.customerPhone)} · {SIZE_LABEL[a.vehicleSize]}
        </p>
      </header>

      <div className="mb-6 space-y-2">
        {next && (
          <ActionForm action={changeStatusAction.bind(null, a.id, a.status, next)}>
            <SubmitButton size="lg" full pendingText="Atualizando…" variant={next === "delivered" ? "success" : "primary"}>
              {ACTION_LABEL[next]}
            </SubmitButton>
          </ActionForm>
        )}
        <a
          href={`/app/atendimentos/${a.id}/whatsapp?evento=${suggested}`}
          target="_blank"
          rel="noopener noreferrer"
          className={buttonClass("whatsapp", "lg", true)}
        >
          {a.status === "ready" ? "Avisar cliente" : "Abrir WhatsApp"}
        </a>
        <p className="rounded-xl bg-white p-3 text-sm text-slate-600 ring-1 ring-slate-200">
          <span className="block text-xs font-semibold uppercase text-slate-400">Prévia · {EVENT_LABEL[suggested]}</span>
          {msg.text}
        </p>
        <p className="text-xs text-slate-500">
          O WhatsApp abre com a mensagem pronta. Revise e toque em enviar lá; nada é marcado como enviado aqui.
        </p>
        <details className="text-sm">
          <summary className="cursor-pointer text-brand-700">Outras mensagens</summary>
          <ul className="mt-2 space-y-1">
            {(Object.keys(EVENT_LABEL) as MessageEvent[])
              .filter((e) => e !== suggested)
              .map((e) => (
                <li key={e}>
                  <a href={`/app/atendimentos/${a.id}/whatsapp?evento=${e}`} target="_blank" rel="noopener noreferrer" className="underline">
                    {EVENT_LABEL[e]}
                  </a>
                </li>
              ))}
          </ul>
        </details>
      </div>

      <Section title="Serviços" id="servicos">
        <Card>
          <ul className="space-y-1 text-sm">
            {d.items.map((i) => (
              <li key={i.id} className="flex justify-between">
                <span>
                  {i.name}
                  {i.kind === "extra" && <span className="ml-1 text-xs text-slate-500">(extra)</span>}
                </span>
                <span>{formatBRL(i.priceCents)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 flex justify-between border-t border-slate-100 pt-2 font-semibold">
            <span>Valor combinado</span>
            <span>{formatBRL(a.agreedTotalCents)}</span>
          </p>
        </Card>
      </Section>

      {ctx.canCash && d.payments && (
        <Section title="Pagamento" id="pagamento">
          <Card>
            <dl className="grid grid-cols-3 gap-2 text-center">
              <div>
                <dt className="text-xs text-slate-500">Combinado</dt>
                <dd className="font-bold">{formatBRL(a.agreedTotalCents)}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Recebido</dt>
                <dd className="font-bold text-emerald-700">{formatBRL(a.paidCents)}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Falta</dt>
                <dd className={balance > 0 ? "font-bold text-amber-700" : "font-bold"}>{formatBRL(Math.max(balance, 0))}</dd>
              </div>
            </dl>
            {balance <= 0 && a.agreedTotalCents > 0 && (
              <p className="mt-2 rounded-lg bg-emerald-50 py-1 text-center text-sm font-semibold text-emerald-800" role="status">
                ✓ Pago integralmente
              </p>
            )}
            {a.status === "delivered" && balance > 0 && (
              <p className="mt-2 text-center text-xs text-amber-700">Entregue, mas ainda não pago totalmente.</p>
            )}
            {balance > 0 && a.status !== "cancelled" && a.status !== "no_show" && (
              <ActionForm action={paymentAction.bind(null, a.id)} idempotent className="mt-4">
                <Field label="Valor recebido (R$)" htmlFor="amount" hint="Pode ser parcial. Não pode passar do que falta.">
                  <input id="amount" name="amount" inputMode="decimal" className="input text-lg" defaultValue={centsToInput(balance)} required />
                </Field>
                <fieldset className="mb-3">
                  <legend className="label">Forma de pagamento</legend>
                  <div className="grid grid-cols-3 gap-2">
                    {(["pix", "cash", "card"] as const).map((m, i) => (
                      <label key={m} className="flex min-h-12 cursor-pointer items-center justify-center rounded-xl border border-slate-200 bg-white text-sm font-semibold has-[:checked]:border-brand-600 has-[:checked]:bg-brand-50 has-[:checked]:text-brand-700">
                        <input type="radio" name="method" value={m} defaultChecked={i === 0} className="sr-only" />
                        {METHOD_LABEL[m]}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <Field label="Observação (opcional)" htmlFor="pay-note">
                  <input id="pay-note" name="note" className="input" maxLength={200} />
                </Field>
                <SubmitButton full variant="success" pendingText="Registrando…">
                  Registrar pagamento
                </SubmitButton>
              </ActionForm>
            )}
            {d.payments.length > 0 && (
              <ul className="mt-4 divide-y divide-slate-100 border-t border-slate-100 text-sm">
                {d.payments.map((p) => {
                  const left = p.kind === "payment" ? p.amountCents - refundedOf(p.id) : 0;
                  return (
                    <li key={p.id} className="py-2">
                      <div className="flex justify-between">
                        <span>
                          {p.kind === "refund" ? "Estorno" : METHOD_LABEL[p.method]} · {fmtDateTime(p.receivedAt, tz)}
                          <span className="block text-xs text-slate-500">
                            {p.byName ?? "—"}
                            {p.note && ` · ${p.note}`}
                          </span>
                        </span>
                        <span className={p.kind === "refund" ? "font-semibold text-red-700" : "font-semibold"}>
                          {p.kind === "refund" ? "−" : ""}
                          {formatBRL(p.amountCents)}
                        </span>
                      </div>
                      {p.kind === "payment" && left > 0 && (
                        <details className="mt-1">
                          <summary className="cursor-pointer text-xs text-red-700">Estornar</summary>
                          <ActionForm action={refundAction.bind(null, p.id)} idempotent confirm="Confirmar estorno? Ele fica registrado no histórico." className="mt-2">
                            <Field label="Valor do estorno (R$)" htmlFor={`rf-${p.id}`}>
                              <input id={`rf-${p.id}`} name="amount" className="input" inputMode="decimal" defaultValue={centsToInput(left)} required />
                            </Field>
                            <Field label="Motivo" htmlFor={`rr-${p.id}`}>
                              <input id={`rr-${p.id}`} name="reason" className="input" required minLength={3} />
                            </Field>
                            <SubmitButton variant="danger" size="sm">
                              Registrar estorno
                            </SubmitButton>
                          </ActionForm>
                        </details>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </Section>
      )}

      {(back || a.status === "scheduled" || a.status === "arrived") && (
        <Section title="Outras ações" id="acoes">
          <Card className="space-y-4">
            {a.status === "scheduled" && (
              <ActionForm action={rescheduleAction.bind(null, a.id)}>
                <p className="mb-2 font-medium">Remarcar</p>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Nova data" htmlFor="rs-date">
                    <input id="rs-date" type="date" name="date" className="input" min={localDateKey(new Date(), tz)} defaultValue={localDateKey(a.startsAt, tz)} required />
                  </Field>
                  <Field label="Novo horário" htmlFor="rs-time">
                    <input id="rs-time" type="time" name="time" className="input" step={300} defaultValue={fmtTime(a.startsAt, tz)} required />
                  </Field>
                </div>
                <SubmitButton variant="secondary">Remarcar</SubmitButton>
              </ActionForm>
            )}
            <div className="flex flex-wrap gap-2">
              {back && (
                <ActionForm action={changeStatusAction.bind(null, a.id, a.status, back)}>
                  <Button variant="secondary" size="sm">
                    Voltar para “{STATUS_LABEL[back]}”
                  </Button>
                </ActionForm>
              )}
              {a.status === "scheduled" && (
                <ActionForm action={changeStatusAction.bind(null, a.id, a.status, "no_show")} confirm="Marcar que o cliente não compareceu?">
                  <Button variant="secondary" size="sm">
                    Não compareceu
                  </Button>
                </ActionForm>
              )}
            </div>
            {(a.status === "scheduled" || a.status === "arrived") && (
              <details>
                <summary className="cursor-pointer text-sm font-medium text-red-700">Cancelar atendimento</summary>
                <ActionForm action={changeStatusAction.bind(null, a.id, a.status, "cancelled")} confirm="Cancelar este atendimento?" className="mt-2">
                  <Field label="Motivo (opcional)" htmlFor="cancel-note">
                    <input id="cancel-note" name="note" className="input" maxLength={300} />
                  </Field>
                  <SubmitButton variant="danger" size="sm">
                    Confirmar cancelamento
                  </SubmitButton>
                </ActionForm>
              </details>
            )}
          </Card>
        </Section>
      )}

      {d.jobs.length > 0 && (
        <Section title="Mensagens automáticas" id="automaticas">
          <Card className="divide-y divide-slate-100 p-0 text-sm">
            {d.jobs.map((j) => {
              const log = d.logs.find((l) => l.jobId === j.id);
              return (
                <div key={j.id} className="p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium">{EVENT_LABEL[j.event]}</span>
                    <Badge tone={log?.status === "failed" || j.status === "failed" ? "red" : j.status === "sent" ? "green" : j.status === "unknown" ? "amber" : "slate"}>
                      {log ? DELIVERY_STATUS_LABEL[log.status] : JOB_STATUS_LABEL[j.status]}
                    </Badge>
                  </div>
                  <p className="text-xs text-slate-500">
                    {j.status === "scheduled" ? `Agendada para ${fmtDateTime(j.scheduledFor, tz)}` : fmtDateTime(j.updatedAt, tz)}
                    {j.reason && ` · ${j.reason}`}
                    {log?.simulated && " · simulador"}
                  </p>
                  {isOwner && ["failed", "unknown", "skipped"].includes(j.status) && (
                    <ActionForm
                      action={retryJobAction.bind(null, j.id)}
                      className="mt-2"
                      confirm={j.status === "unknown" ? "O resultado é incerto: o cliente pode já ter recebido. Reenviar mesmo assim?" : undefined}
                    >
                      {j.status === "unknown" && <input type="hidden" name="confirmUnknown" value="1" />}
                      <Button size="sm" variant="secondary">
                        Tentar de novo
                      </Button>
                    </ActionForm>
                  )}
                  {simulator && log?.simulated && log.status !== "read" && log.status !== "failed" && (
                    <div className="mt-2 flex gap-2">
                      <ActionForm action={simulateStatusAction.bind(null, log.id, "delivered")}>
                        <Button size="sm" variant="ghost">Simular entregue</Button>
                      </ActionForm>
                      <ActionForm action={simulateStatusAction.bind(null, log.id, "read")}>
                        <Button size="sm" variant="ghost">Simular lida</Button>
                      </ActionForm>
                    </div>
                  )}
                </div>
              );
            })}
          </Card>
        </Section>
      )}

      <Section title="Histórico" id="historico">
        <ol className="space-y-2 border-l-2 border-slate-200 pl-4 text-sm">
          {d.history.map((h) => (
            <li key={h.id}>
              <span className="font-medium">
                {h.fromStatus === h.toStatus ? "Remarcado" : STATUS_LABEL[h.toStatus]}
              </span>
              <span className="text-slate-500">
                {" "}
                · {fmtDateTime(h.createdAt, tz)} · {h.byName ?? "sistema"}
              </span>
              {h.note && <p className="text-xs text-slate-500">{h.note}</p>}
            </li>
          ))}
        </ol>
      </Section>

      <Section title="Observação" id="obs">
        <ActionForm action={notesAction.bind(null, a.id)}>
          <label htmlFor="notes" className="sr-only">
            Observação
          </label>
          <textarea id="notes" name="notes" rows={2} className="input" maxLength={500} defaultValue={a.notes ?? ""} />
          <div className="mt-2">
            <SubmitButton variant="secondary" size="sm">
              Salvar observação
            </SubmitButton>
          </div>
        </ActionForm>
      </Section>
    </>
  );
}
