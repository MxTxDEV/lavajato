import type { Metadata } from "next";
import { requireTenantPage } from "@/server/session";
import { getCompanySettings } from "@/server/services/settings";
import { ActionForm } from "@/components/action-form";
import { SubmitButton } from "@/components/submit-button";
import { OwnerOnly } from "@/components/owner-only";
import { TIMEZONES } from "@/components/company-fields";
import { BookingShare } from "@/components/booking-share";
import { Button, Card, Field, LinkButton, PageHeader, Section } from "@/components/ui";
import { AGENDA_BLOCKS, blockLabel } from "@/lib/agenda-blocks";
import { addBlockAction, hoursAction, profileAction, publicBookingSettingsAction, removeBlockAction } from "@/app/app/actions";
import { fmtDateTime, localDateKey, minutesToHHMM } from "@/lib/time";

export const metadata: Metadata = { title: "Configurações" };

const DAYS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

export default async function SettingsPage() {
  const ctx = await requireTenantPage();
  if (ctx.role !== "owner") return <OwnerOnly title="Configurações" />;
  const { company, hours, blocks } = await getCompanySettings(ctx);
  const today = localDateKey(new Date(), ctx.timezone);
  return (
    <>
      <PageHeader title="Configurações" />
      <Section title="Empresa" id="empresa">
        <Card>
          <ActionForm action={profileAction}>
            <Field label="Nome do lava-jato" htmlFor="name">
              <input id="name" name="name" className="input" defaultValue={company.name} required />
            </Field>
            <div className="grid grid-cols-2 gap-x-3">
              <Field label="Carros ao mesmo tempo" htmlFor="capacity" hint="Padrão: 1 carro por vez.">
                <input id="capacity" name="capacity" type="number" min={1} max={20} className="input" defaultValue={company.capacity} required />
              </Field>
              <Field label="Intervalo da agenda" htmlFor="slotMinutes">
                <select id="slotMinutes" name="slotMinutes" className="input" defaultValue={company.slotMinutes}>
                  {[10, 15, 20, 30, 60].map((m) => (
                    <option key={m} value={m}>
                      {m} min
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <Field label="Fuso horário" htmlFor="timezone">
              <select id="timezone" name="timezone" className="input" defaultValue={company.timezone}>
                {TIMEZONES.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </Field>
            <SubmitButton>Salvar</SubmitButton>
          </ActionForm>
        </Card>
      </Section>

      <Section title="Horário de funcionamento" id="horarios">
        <Card>
          <ActionForm action={hoursAction}>
            <div className="space-y-2">
              {DAYS.map((label, d) => {
                const h = hours.find((x) => x.weekday === d);
                return (
                  <fieldset key={d} className="grid grid-cols-[1fr_auto_auto] items-center gap-2">
                    <legend className="sr-only">{label}</legend>
                    <label className="flex items-center gap-2 text-sm font-medium">
                      <input type="checkbox" name={`open-${d}`} defaultChecked={h?.isOpen ?? false} className="h-5 w-5 accent-brand-600" />
                      {label}
                    </label>
                    <input aria-label={`${label}: abre`} type="time" name={`start-${d}`} className="input w-28 py-2" defaultValue={minutesToHHMM(h?.openMinute ?? 480)} />
                    <input aria-label={`${label}: fecha`} type="time" name={`end-${d}`} className="input w-28 py-2" defaultValue={minutesToHHMM(h?.closeMinute ?? 1080)} />
                  </fieldset>
                );
              })}
            </div>
            <div className="mt-3">
              <SubmitButton>Salvar horários</SubmitButton>
            </div>
          </ActionForm>
        </Card>
      </Section>

      <Section title="Link de agendamento" id="agenda-publica">
        <Card>
          <ActionForm action={publicBookingSettingsAction}>
            <label className="flex gap-2"><input type="checkbox" name="enabled" defaultChecked={company.publicBookingEnabled} /> Permitir solicitações pelo link</label>
            <p className="text-sm text-slate-600">Os pedidos chegam à Agenda e só viram agendamento depois de confirmados pela equipe.</p>
            <SubmitButton>Salvar link</SubmitButton>
          </ActionForm>
          {company.publicBookingEnabled && <div className="mt-4 border-t border-slate-200 pt-4"><BookingShare slug={company.slug} name={company.name} /></div>}
        </Card>
      </Section>
      <Section title="WhatsApp da empresa" id="whatsapp">
        <Card className="space-y-2">
          <p className="text-sm text-slate-600">Gerencie o número do lava-jato e as mensagens de atendimento.</p>
          <LinkButton href="/app/whatsapp#integracao" variant="secondary" size="sm">Configurar WhatsApp</LinkButton>
        </Card>
      </Section>
      <Section title="Bloqueios da agenda" id="bloqueios">
        <Card>
          {blocks.length > 0 && (
            <ul className="mb-4 divide-y divide-slate-100 text-sm">
              {blocks.map((b) => (
                <li key={b.id} className="flex items-center justify-between gap-2 py-2">
                  <span>
                    <b>{blockLabel(b.kind)}</b> · {fmtDateTime(b.startsAt, ctx.timezone)} → {fmtDateTime(b.endsAt, ctx.timezone)}
                    {b.reason && <span className="block text-xs text-slate-500">{b.reason}</span>}
                  </span>
                  <ActionForm action={removeBlockAction.bind(null, b.id)}>
                    <Button size="sm" variant="ghost">
                      Remover
                    </Button>
                  </ActionForm>
                </li>
              ))}
            </ul>
          )}
          <ActionForm action={addBlockAction} resetOnSuccess>
            <Field label="Tipo do bloqueio" htmlFor="b-kind"><select name="kind" id="b-kind" className="input">{Object.entries(AGENDA_BLOCKS).map(([id,title])=><option key={id} value={id}>{title}</option>)}</select></Field>
            <label className="flex items-center gap-2"><input name="allDay" type="checkbox" defaultChecked /> Dia inteiro (ignora os horários abaixo)</label>
            <div className="grid grid-cols-2 gap-x-3">
              <Field label="Data início" htmlFor="b-date">
                <input id="b-date" name="date" type="date" min={today} className="input" required defaultValue={today} />
              </Field>
              <Field label="Hora início" htmlFor="b-start">
                <input id="b-start" name="start" type="time" className="input" required defaultValue="12:00" />
              </Field>
              <Field label="Data fim" htmlFor="b-end-date">
                <input id="b-end-date" name="endDate" type="date" min={today} className="input" />
              </Field>
              <Field label="Hora fim" htmlFor="b-end">
                <input id="b-end" name="end" type="time" className="input" required defaultValue="13:00" />
              </Field>
            </div>
            <Field label="Observação interna (opcional)" htmlFor="b-reason">
              <input id="b-reason" name="reason" className="input" maxLength={200} placeholder="Aparece só para a equipe" />
            </Field>
            <SubmitButton variant="secondary">Adicionar bloqueio</SubmitButton>
          </ActionForm>
        </Card>
      </Section>
    </>
  );
}
