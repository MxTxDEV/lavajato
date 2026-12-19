import type { Metadata } from "next";
import Link from "next/link";
import { requireTenantPage } from "@/server/session";
import { getCustomer, searchCustomers } from "@/server/services/customers";
import { getPendingBookingRequest } from "@/server/services/public-booking";
import { listServices } from "@/server/services/catalog";
import { notFound } from "@/server/errors";
import { orNotFound } from "@/server/page-helpers";
import { ActionForm } from "@/components/action-form";
import { SubmitButton } from "@/components/submit-button";
import { VehicleFields } from "@/components/customer-form-fields";
import { Card, EmptyState, PageHeader, buttonClass } from "@/components/ui";
import { addVehicleAction } from "@/app/app/actions";
import { formatPhoneBR } from "@/lib/phone";
import { fmtDateLong, fmtTime, isDateKey, localDateKey } from "@/lib/time";
import { AppointmentForm } from "./appointment-form";

export const metadata: Metadata = { title: "Novo atendimento" };

export default async function NewAppointment({ searchParams }: { searchParams: Promise<{ cliente?: string; q?: string; dia?: string; modo?: string; pedido?: string }> }) {
  const ctx = await requireTenantPage();
  const sp = await searchParams;
  const today = localDateKey(new Date(), ctx.timezone);
  const request = sp.pedido ? await orNotFound(getPendingBookingRequest(ctx,sp.pedido).then(r=>{ if (!r) throw notFound(); return r; })) : undefined;
  const requestedDay = request && localDateKey(request.startsAt,ctx.timezone);
  const day = requestedDay && requestedDay >= today ? requestedDay : isDateKey(sp.dia) && sp.dia >= today ? sp.dia : today;

  const booked = !!request || sp.modo === "agenda" || day !== today;
  const mode = booked ? "&modo=agenda" : "";

  const serviceOptions = (rows: Awaited<ReturnType<typeof listServices>>) => rows.map((s) => ({
    id: s.id, name: s.name, kind: s.kind, durationMinutes: s.durationMinutes,
    prices: { small: s.priceSmallCents, medium: s.priceMediumCents, large: s.priceLargeCents },
  }));

  if (sp.cliente) {
    const [{ customer, vehicles }, services] = await Promise.all([orNotFound(getCustomer(ctx, sp.cliente)), listServices(ctx)]);
    return (
      <>
        <PageHeader
          title="Novo atendimento"
          subtitle={
            <>
              {customer.name} · {formatPhoneBR(customer.phoneE164)} ·{" "}
              <Link href={`/app/atendimentos/novo?dia=${day}${mode}`} className="text-brand-700 underline">
                trocar cliente
              </Link>
            </>
          }
        />
        {vehicles.length === 0 ? (
          <Card>
            <p className="mb-3 font-semibold">Cadastre o veículo do cliente</p>
            <ActionForm action={addVehicleAction.bind(null, customer.id)}>
              <VehicleFields />
              <SubmitButton full>Adicionar veículo</SubmitButton>
            </ActionForm>
          </Card>
        ) : (
          <>
            <AppointmentForm
              customerId={customer.id}
              vehicles={vehicles.map((v) => ({ id: v.id, model: v.model, plate: v.plate, size: v.size }))}
              services={serviceOptions(services)}
              defaultDate={day}
              today={today}
              startScheduled={booked}
              canManageServices={ctx.role === "owner"}
            />
            <details className="mt-6">
              <summary className="cursor-pointer text-sm text-brand-700">Outro veículo deste cliente</summary>
              <Card className="mt-2">
                <ActionForm action={addVehicleAction.bind(null, customer.id)} resetOnSuccess>
                  <VehicleFields prefix="nv-" />
                  <SubmitButton variant="secondary">Adicionar veículo</SubmitButton>
                </ActionForm>
              </Card>
            </details>
          </>
        )}
      </>
    );
  }

  const q = sp.q?.trim();
  const [results, services] = await Promise.all([q ? searchCustomers(ctx,q) : Promise.resolve([]), listServices(ctx)]);
  const looksLikePhone = q && q.replace(/\D/g, "").length >= 8;
  return (
    <>
      <PageHeader title="Novo atendimento" subtitle={booked ? `Agendamento para ${fmtDateLong(day,ctx.timezone)}. Busque um cliente ou preencha o cadastro rápido abaixo.` : "Busque um cliente existente ou preencha nome e telefone no próprio atendimento."} />
      <form role="search" className="mb-4 flex gap-2">
        <input type="hidden" name="dia" value={day} />
        {booked && <input type="hidden" name="modo" value="agenda" />}
        <label htmlFor="q" className="sr-only">
          Buscar cliente
        </label>
        <input id="q" name="q" defaultValue={q} placeholder="Nome, WhatsApp ou placa" className="input" />
        <button className={buttonClass("primary", "md")}>Buscar</button>
      </form>
      {q && (
        <div className="mb-6">
          {results.length === 0 ? (
            <EmptyState title="Nenhum cliente encontrado.">Cadastre abaixo.</EmptyState>
          ) : (
            <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white">
              {results.map((c) => (
                <li key={c.id}>
                  <Link href={`/app/atendimentos/novo?cliente=${c.id}&dia=${day}${mode}`} className="flex min-h-14 flex-col justify-center px-4 py-2">
                    <span className="font-medium">{c.name}</span>
                    <span className="text-xs text-slate-500">
                      {formatPhoneBR(c.phoneE164)} {c.vehicles && `· ${c.vehicles}`}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <AppointmentForm key={sp.pedido} quickName={request?.name} quickPhone={request?.phone ?? (looksLikePhone ? q : undefined)}
        initialServiceId={request?.serviceId} initialTime={request && requestedDay === day ? fmtTime(request.startsAt,ctx.timezone) : undefined}
        vehicles={[]} services={serviceOptions(services)} defaultDate={day} today={today}
        startScheduled={booked} canManageServices={ctx.role === "owner"} />
    </>
  );
}
