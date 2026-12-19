import type { Metadata } from "next";
import Link from "next/link";
import { requireTenantPage } from "@/server/session";
import { getCustomer } from "@/server/services/customers";
import { orNotFound } from "@/server/page-helpers";
import { ActionForm } from "@/components/action-form";
import { SubmitButton } from "@/components/submit-button";
import { VehicleFields } from "@/components/customer-form-fields";
import { Badge, Card, EmptyState, Field, LinkButton, PageHeader, Section, StatusBadge } from "@/components/ui";
import { addVehicleAction, consentAction, updateCustomerAction, updateVehicleAction } from "@/app/app/actions";
import { formatBRL } from "@/lib/money";
import { formatPhoneBR } from "@/lib/phone";
import { SIZE_LABEL } from "@/lib/labels";
import { fmtDateTime } from "@/lib/time";

export const metadata: Metadata = { title: "Cliente" };

export default async function CustomerPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireTenantPage();
  const { id } = await params;
  const { customer, vehicles, history, consent, consentHistory } = await orNotFound(getCustomer(ctx, id));
  const granted = consent?.status === "granted";
  return (
    <>
      <PageHeader
        title={customer.name}
        subtitle={formatPhoneBR(customer.phoneE164)}
        action={<LinkButton href={`/app/atendimentos/novo?cliente=${customer.id}`} size="sm">+ Atendimento</LinkButton>}
      />

      <Section title="Veículos" id="veiculos">
        <div className="space-y-2">
          {vehicles.map((v) => (
            <details key={v.id} className="rounded-2xl border border-slate-200 bg-white p-4">
              <summary className="cursor-pointer">
                <span className="font-medium">{v.model}</span>{" "}
                <span className="text-sm text-slate-500">
                  · {SIZE_LABEL[v.size]}
                  {v.plate && ` · ${v.plate}`}
                </span>
              </summary>
              <ActionForm action={updateVehicleAction.bind(null, customer.id, v.id)} className="mt-3">
                <VehicleFields d={v} prefix={`v${v.id}-`} />
                <SubmitButton variant="secondary" size="sm">
                  Salvar veículo
                </SubmitButton>
              </ActionForm>
            </details>
          ))}
          <details className="rounded-2xl border border-dashed border-slate-300 bg-white p-4">
            <summary className="cursor-pointer text-brand-700">+ Adicionar veículo</summary>
            <ActionForm action={addVehicleAction.bind(null, customer.id)} className="mt-3" resetOnSuccess>
              <VehicleFields prefix="new-" />
              <SubmitButton size="sm">Adicionar</SubmitButton>
            </ActionForm>
          </details>
        </div>
      </Section>

      <Section title="Mensagens automáticas" id="consentimento">
        <Card>
          <div className="mb-2 flex items-center gap-2">
            {granted ? <Badge tone="green">Autorizado</Badge> : <Badge tone="slate">Sem autorização</Badge>}
            {consent && (
              <span className="text-xs text-slate-500">
                desde {fmtDateTime(consent.createdAt, ctx.timezone)} · {consent.source}
              </span>
            )}
          </div>
          <p className="mb-3 text-sm text-slate-600">
            Sem autorização, o sistema não envia mensagens automáticas. O botão manual “Abrir WhatsApp” continua disponível.
          </p>
          <ActionForm action={consentAction.bind(null, customer.id, granted ? "revoked" : "granted")}>
            <Field label={granted ? "Motivo da revogação" : "Como o cliente autorizou?"} htmlFor="source">
              <input id="source" name="source" className="input" placeholder={granted ? "Ex.: pediu para parar" : "Ex.: falou no balcão em 12/12"} maxLength={200} />
            </Field>
            <SubmitButton variant={granted ? "danger" : "primary"} size="sm">
              {granted ? "Revogar autorização" : "Registrar autorização"}
            </SubmitButton>
          </ActionForm>
          {consentHistory.length > 1 && (
            <details className="mt-3 text-xs text-slate-500">
              <summary className="cursor-pointer">Histórico de autorizações</summary>
              <ul className="mt-1 space-y-1">
                {consentHistory.map((c) => (
                  <li key={c.id}>
                    {c.status === "granted" ? "Autorizou" : "Revogou"} · {fmtDateTime(c.createdAt, ctx.timezone)} · {c.source}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </Card>
      </Section>

      <Section title="Histórico de atendimentos" id="historico">
        {history.length === 0 ? (
          <EmptyState title="Nenhum atendimento ainda." />
        ) : (
          <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white">
            {history.map((h) => (
              <li key={h.id}>
                <Link href={`/app/atendimentos/${h.id}`} className="flex min-h-14 items-center justify-between gap-2 px-4 py-2">
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">{fmtDateTime(h.startsAt, ctx.timezone)}</span>
                    <span className="block truncate text-xs text-slate-500">
                      {vehicles.find((v) => v.id === h.vehicleId)?.model} · {h.services}
                    </span>
                  </span>
                  <span className="flex flex-col items-end gap-1">
                    <StatusBadge status={h.status} />
                    <span className="text-xs">{formatBRL(h.agreedTotalCents)}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Dados do cliente" id="dados">
        <Card>
          <ActionForm action={updateCustomerAction.bind(null, customer.id)}>
            <Field label="Nome" htmlFor="name">
              <input id="name" name="name" className="input" defaultValue={customer.name} required />
            </Field>
            <Field label="WhatsApp" htmlFor="phone">
              <input id="phone" name="phone" type="tel" className="input" defaultValue={formatPhoneBR(customer.phoneE164)} required />
            </Field>
            <Field label="Endereço (opcional)" htmlFor="address">
              <input id="address" name="address" className="input" maxLength={250} defaultValue={customer.address ?? ""} />
            </Field>
            <Field label="Observações" htmlFor="notes">
              <textarea id="notes" name="notes" className="input" rows={2} defaultValue={customer.notes ?? ""} />
            </Field>
            <SubmitButton variant="secondary">Salvar</SubmitButton>
          </ActionForm>
        </Card>
      </Section>
    </>
  );
}
