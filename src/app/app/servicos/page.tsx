import type { Metadata } from "next";
import { requireTenantPage } from "@/server/session";
import { listServices } from "@/server/services/catalog";
import { ActionForm } from "@/components/action-form";
import { SubmitButton } from "@/components/submit-button";
import { OwnerOnly } from "@/components/owner-only";
import { Badge, Button, Card, EmptyState, Field, PageHeader, Section } from "@/components/ui";
import { createServiceAction, toggleServiceAction, updateServiceAction } from "@/app/app/actions";
import { centsToInput, formatBRL } from "@/lib/money";

export const metadata: Metadata = { title: "Serviços" };

type S = Awaited<ReturnType<typeof listServices>>[number];

function ServiceFields({ s, p }: { s?: S; p: string }) {
  return (
    <>
      <Field label="Nome" htmlFor={`${p}name`}>
        <input id={`${p}name`} name="name" className="input" required defaultValue={s?.name} />
      </Field>
      <div className="grid grid-cols-2 gap-x-3">
        <Field label="Tipo" htmlFor={`${p}kind`}>
          <select id={`${p}kind`} name="kind" className="input" defaultValue={s?.kind ?? "main"}>
            <option value="main">Serviço</option>
            <option value="extra">Extra</option>
          </select>
        </Field>
        <Field label="Duração (min)" htmlFor={`${p}dur`}>
          <input id={`${p}dur`} name="durationMinutes" type="number" min={0} max={600} step={5} className="input" required defaultValue={s?.durationMinutes ?? 60} />
        </Field>
      </div>
      <fieldset className="grid grid-cols-3 gap-x-2">
        <legend className="label">Preço por porte (R$)</legend>
        {(
          [
            ["priceSmall", "Pequeno", s?.priceSmallCents],
            ["priceMedium", "Médio", s?.priceMediumCents],
            ["priceLarge", "Grande", s?.priceLargeCents],
          ] as const
        ).map(([n, l, v]) => (
          <Field key={n} label={l} htmlFor={`${p}${n}`}>
            <input id={`${p}${n}`} name={n} inputMode="decimal" className="input" required defaultValue={v !== undefined ? centsToInput(v) : ""} placeholder="0,00" />
          </Field>
        ))}
      </fieldset>
    </>
  );
}

export default async function ServicesPage() {
  const ctx = await requireTenantPage();
  if (ctx.role !== "owner") return <OwnerOnly title="Serviços" />;
  const list = await listServices(ctx, { includeInactive: true });
  return (
    <>
      <PageHeader title="Serviços e preços" subtitle="Mudanças de preço valem para novos atendimentos; os já marcados mantêm o valor combinado." />
      <Section title="Cadastrados" id="lista">
        {list.length === 0 ? (
          <EmptyState title="Nenhum serviço ainda." />
        ) : (
          <div className="space-y-2">
            {list.map((s) => (
              <details key={s.id} className="rounded-2xl border border-slate-200 bg-white p-4">
                <summary className="cursor-pointer">
                  <span className="font-medium">{s.name}</span> {s.kind === "extra" && <Badge>Extra</Badge>}{" "}
                  {!s.active && <Badge tone="red">Desativado</Badge>}
                  <span className="block text-xs text-slate-500">
                    {s.durationMinutes} min · P {formatBRL(s.priceSmallCents)} · M {formatBRL(s.priceMediumCents)} · G {formatBRL(s.priceLargeCents)}
                  </span>
                </summary>
                <ActionForm action={updateServiceAction.bind(null, s.id)} className="mt-3">
                  <ServiceFields s={s} p={`s${s.id}-`} />
                  <SubmitButton variant="secondary" size="sm">
                    Salvar
                  </SubmitButton>
                </ActionForm>
                <ActionForm action={toggleServiceAction.bind(null, s.id, !s.active)} className="mt-2">
                  <Button variant="ghost" size="sm">
                    {s.active ? "Desativar serviço" : "Reativar serviço"}
                  </Button>
                </ActionForm>
              </details>
            ))}
          </div>
        )}
      </Section>
      <Card>
        <h2 className="mb-3 font-semibold">Novo serviço</h2>
        <ActionForm action={createServiceAction} resetOnSuccess>
          <ServiceFields p="new-" />
          <SubmitButton>Adicionar serviço</SubmitButton>
        </ActionForm>
      </Card>
    </>
  );
}
