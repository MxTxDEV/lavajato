import { notFound } from "next/navigation";
import { ActionForm } from "@/components/action-form";
import { SubmitButton } from "@/components/submit-button";
import { Card, Field, Notice } from "@/components/ui";
import { getPublicBooking } from "@/server/services/public-booking";
import { submitRequestAction } from "./actions";
export const metadata = { title: "Solicitar agendamento", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function BookingPage({params,searchParams}: { params:Promise<{slug:string}>;searchParams:Promise<{dia?:string;servico?:string}> }) {
  const {slug}=await params;
  const {dia,servico}=await searchParams;
  const booking=await getPublicBooking(slug,dia,servico);
  if(!booking) notFound();
  return <main className="mx-auto max-w-lg space-y-4 px-4 py-10">
    <header><h1 className="text-3xl font-bold">{booking.name}</h1><p className="mt-2 text-sm text-slate-600">Escolha o serviço e o horário. O lava-jato ainda vai confirmar o seu pedido.</p></header>
    {!booking.service ? <Notice>Nenhum serviço está disponível para agendamento.</Notice> : <>
      <Card><form className="space-y-3">
        <h2 className="font-semibold">1. Escolha o serviço e o dia</h2>
        <Field label="Serviço" htmlFor="servico"><select name="servico" id="servico" className="input" defaultValue={booking.service.id}>{booking.catalog.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
        <Field label="Dia" htmlFor="dia"><input className="input" type="date" min={booking.today} max={booking.last} defaultValue={booking.day} name="dia" id="dia" required /></Field>
        <SubmitButton variant="secondary">Consultar horários</SubmitButton>
      </form></Card>
      {booking.labels.length > 0 && <Notice tone="warn">{booking.labels.join(" · ")}. {booking.slots.length>0 ? "Parte do dia indisponível." : "Sem horários para este dia."}</Notice>}
      {booking.slots.length === 0 ? <Notice>Não há horários disponíveis para {booking.service.name}. Tente outro dia.</Notice> :
        <Card><ActionForm action={submitRequestAction.bind(null,slug,booking.day,booking.service.id)} resetOnSuccess>
          <fieldset className="space-y-2">
            <legend className="font-semibold">2. Escolha um horário</legend>
            <p className="text-sm text-slate-600">{booking.service.name} · {booking.day.split("-").reverse().join("/")}</p>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
              {booking.slots.map(t=><label key={t} className="cursor-pointer rounded-xl border border-slate-200 p-2 text-center text-sm font-semibold has-checked:border-brand-600 has-checked:bg-brand-50 has-checked:text-brand-700 focus-within:ring-2 focus-within:ring-brand-600">
                <input type="radio" className="sr-only" name="time" value={t} required />{t}
              </label>)}
            </div>
          </fieldset>
          <h2 className="font-semibold">3. Deixe seu contato</h2>
          <Field label="Nome" htmlFor="name"><input id="name" name="name" autoComplete="name" className="input" required minLength={2} maxLength={100} /></Field>
          <Field label="WhatsApp com DDD" htmlFor="phone"><input id="phone" name="phone" type="tel" autoComplete="tel" className="input" required maxLength={30} /></Field>
          <p className="text-xs text-slate-500">Seu nome e telefone serão enviados a este lava-jato apenas para tratar deste pedido.</p>
          <SubmitButton>Solicitar horário</SubmitButton>
        </ActionForm></Card>}
    </>}
  </main>;
}
