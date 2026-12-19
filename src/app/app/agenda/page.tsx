import type { Metadata } from "next";
import Link from "next/link";
import { and, eq, gt, lt } from "drizzle-orm";
import { requireTenantPage } from "@/server/session";
import { ActionForm } from "@/components/action-form";
import { SubmitButton } from "@/components/submit-button";
import { archiveBookingRequestAction } from "@/app/app/actions";
import { pendingBookingRequests } from "@/server/services/public-booking";
import { blockLabel } from "@/lib/agenda-blocks";
import { listDay, listWeek } from "@/server/services/appointments";
import { db } from "@/server/db";
import { businessHours, scheduleBlocks } from "@/server/db/schema";
import { AppointmentCard } from "@/components/appointment-card";
import { EmptyState, LinkButton, Notice, StatusBadge, buttonClass, cx } from "@/components/ui";
import { addDaysToKey, dayRangeUtc, fmtDateLong, fmtDateTime, fmtTime, isDateKey, localDateKey, minutesToHHMM, weekdayOfKey } from "@/lib/time";

export const metadata: Metadata = { title: "Agenda" };

const weekdays = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const stages = [
  { id: "marcados", label: "Agendados", statuses: ["scheduled"] },
  { id: "operacao", label: "Em atendimento", statuses: ["arrived", "washing", "ready"] },
  { id: "entregues", label: "Entregues", statuses: ["delivered"] },
  { id: "encerrados", label: "Cancelados e faltas", statuses: ["cancelled", "no_show"] },
] as const;
const excluded = (status: string) => status === "cancelled" || status === "no_show";

export default async function AgendaPage({ searchParams }: { searchParams: Promise<{ dia?: string; vista?: string; filtro?: string }> }) {
  const ctx = await requireTenantPage();
  const sp = await searchParams;
  const today = localDateKey(new Date(), ctx.timezone);
  const day = isDateKey(sp.dia) && sp.dia >= "2000-01-01" && sp.dia < "2200-01-01" ? sp.dia : today;
  const view = sp.vista === "semana" ? "semana" : sp.vista === "etapas" ? "etapas" : "dia";
  const first = addDaysToKey(day, -((weekdayOfKey(day) + 6) % 7));
  const endDay = addDaysToKey(first, 6);
  const week = Array.from({ length: 7 }, (_, i) => addDaysToKey(first, i));
  const href = (data: string, vista = view, filtro?: string) =>
    `/app/agenda?dia=${data}&vista=${vista}${filtro ? `&filtro=${filtro}` : ""}`;
  const { start, end } = dayRangeUtc(day, ctx.timezone);
  const [items, hours, blocks, pending] = await Promise.all([
    view === "semana" ? listWeek(ctx, first) : listDay(ctx, day),
    db.select().from(businessHours).where(eq(businessHours.companyId, ctx.companyId)),
    db.select().from(scheduleBlocks)
      .where(and(eq(scheduleBlocks.companyId, ctx.companyId), lt(scheduleBlocks.startsAt, view === "semana" ? dayRangeUtc(endDay, ctx.timezone).end : end), gt(scheduleBlocks.endsAt, view === "semana" ? dayRangeUtc(first, ctx.timezone).start : start))),
    pendingBookingRequests(ctx),
  ]);
  const openHours = hours.find((h) => h.weekday === weekdayOfKey(day));
  const live = items.filter(i => !excluded(i.status));
  const ended = items.filter(i => excluded(i.status));
  const stage = stages.find(i => i.id === sp.filtro);
  const matches = stage ? items.filter(i => (stage.statuses as readonly string[]).includes(i.status)) : live;
  const dayItems = (d: string) => items.filter(i => localDateKey(i.startsAt, ctx.timezone) === d && !excluded(i.status));
  const showAdd = day >= today;
  const tomorrow = addDaysToKey(today, 1);
  const thisWeek = addDaysToKey(today, -((weekdayOfKey(today)+6)%7));
  return (
    <div className="space-y-5">
      <header className="rounded-[1.6rem] border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><p className="mb-1 text-xs font-semibold uppercase tracking-widest text-brand-700">Operação</p>
            <h1 className="text-3xl font-bold tracking-tight">Agenda</h1>
            <p className="mt-1 text-sm text-slate-600">Organize horários, acompanhe a lavagem e veja o que falta fazer.</p></div>
          {showAdd && <LinkButton href={`/app/atendimentos/novo?dia=${day}&modo=agenda`} size="sm">+ Agendar</LinkButton>}
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link href={href(today,"dia")} className={buttonClass("secondary","sm")}>Hoje</Link>
          <Link href={href(tomorrow,"dia")} className={buttonClass("secondary","sm")}>Amanhã</Link>
          <Link href={href(thisWeek,"semana")} className={buttonClass("secondary","sm")}>Esta semana</Link>
          {ctx.role === "owner" && <Link href="/app/configuracoes#agenda-publica" className={buttonClass("secondary","sm")}>Link para clientes</Link>}
          {ctx.role === "owner" && <Link href="/app/configuracoes#bloqueios" className={buttonClass("secondary","sm")}>Configurar bloqueios</Link>}
        </div>
        <nav aria-label="Visualização da agenda" className="mt-4 grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1 sm:max-w-sm">
          {([["dia","Dia"],["semana","Semana"],["etapas","Por etapas"]] as const).map(([v,label]) =>
            <Link key={v} href={href(day,v)} aria-current={view===v ? "page" : undefined}
              className={cx("rounded-lg px-2 py-2 text-center text-sm font-semibold",view===v?"bg-white text-brand-700 shadow-sm":"text-slate-600 hover:text-slate-900")}>{label}</Link>)}
        </nav>
      </header>

      <section className="rounded-[1.6rem] border border-slate-200 bg-white p-4 sm:p-5" aria-label="Período e filtros">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div><h2 className="font-semibold capitalize">{view === "semana" ? `${first.slice(8)}/${first.slice(5,7)} a ${endDay.slice(8)}/${endDay.slice(5,7)}` : fmtDateLong(day,ctx.timezone)}</h2>
            <p className="text-sm text-slate-500">{view==="semana" ? "Selecione um dia para abrir os detalhes" : openHours?.isOpen ? `Aberto das ${minutesToHHMM(openHours.openMinute)} às ${minutesToHHMM(openHours.closeMinute)}` : "Fechado neste dia"}</p></div>
          <Link className={buttonClass("secondary","sm")} href={href(today)}>Hoje</Link>
        </div>
        <nav aria-label="Escolher dia" className="mt-3 flex items-center gap-2">
          <Link href={href(addDaysToKey(day,view==="semana"?-7:-1), view, stage?.id)} className={buttonClass("secondary","sm")} aria-label={view==="semana"?"Semana anterior":"Dia anterior"}>‹</Link>
          <form className="flex min-w-0 flex-1 gap-2">
            <input type="hidden" name="vista" value={view} />
            {stage && <input type="hidden" name="filtro" value={stage.id} />}
            <label className="sr-only" htmlFor="dia">Data</label>
            <input id="dia" type="date" name="dia" defaultValue={day} className="input min-w-0 flex-1" />
            <button className={buttonClass("secondary","sm")}>Ir</button>
          </form>
          <Link href={href(addDaysToKey(day,view==="semana"?7:1), view, stage?.id)} className={buttonClass("secondary","sm")} aria-label={view==="semana"?"Próxima semana":"Próximo dia"}>›</Link>
        </nav>
        {view==="dia" && <nav aria-label="Filtrar por status" className="mt-3 flex flex-wrap gap-2">
          <Link href={href(day)} aria-current={!stage?"page":undefined} className={cx("rounded-xl border px-3 py-1.5 text-xs font-semibold",!stage?"border-brand-500 bg-brand-50 text-brand-700":"border-slate-200")}>Ativos e entregues · {live.length}</Link>
          {stages.map(s=><Link key={s.id} href={href(day,"dia",s.id)} aria-current={stage?.id===s.id?"page":undefined}
           className={cx("rounded-xl border px-3 py-1.5 text-xs font-semibold",stage?.id===s.id?"border-brand-500 bg-brand-50 text-brand-700":"border-slate-200")}>{s.label} · {items.filter(i=>(s.statuses as readonly string[]).includes(i.status)).length}</Link>)}
        </nav>}
      </section>

      {view !== "semana" && blocks.length>0&&<div className="space-y-2">{blocks.map(b=><Notice key={b.id} tone="warn">
        {blockLabel(b.kind)}: {b.startsAt < start ? "desde o início do dia" : fmtTime(b.startsAt,ctx.timezone)} até {b.endsAt >= end ? "o fim do dia" : fmtTime(b.endsAt,ctx.timezone)}{b.reason?` · ${b.reason}`:""}
      </Notice>)}</div>}

      {pending.length > 0 && <details className="rounded-2xl border border-slate-200 bg-white p-4">
        <summary className="cursor-pointer font-semibold">Solicitações pelo link · {pending.length}</summary>
        <p className="mt-2 text-sm text-slate-600">Pedidos não reservam vaga. Crie o agendamento para confirmar o horário e depois arquive o pedido.</p>
        <ul className="mt-3 grid gap-2 sm:grid-cols-2">{pending.map(r=><li className="rounded-xl border border-slate-200 p-3" key={r.id}>
          <p className="font-semibold">{r.name} · {r.service}</p><p className="text-sm text-slate-600">{fmtDateTime(r.startsAt,ctx.timezone)} · {r.phone}</p>
          <div className="mt-2 flex flex-wrap gap-2"><Link href={`/app/atendimentos/novo?modo=agenda&pedido=${r.id}`} className={buttonClass("secondary","sm")}>Criar agendamento</Link>
            <ActionForm action={archiveBookingRequestAction.bind(null,r.id)}><SubmitButton variant="secondary">Arquivar</SubmitButton></ActionForm></div>
        </li>)}</ul>
      </details>}

      {view==="semana" ? (
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4 2xl:grid-cols-7">
          {week.map(d=>{
            const upcoming=dayItems(d);
            const h=hours.find(x=>x.weekday===weekdayOfKey(d));
            const range=dayRangeUtc(d,ctx.timezone);
            const labels=[...new Set(blocks.filter(b=>b.startsAt<range.end&&b.endsAt>range.start).map(b=>blockLabel(b.kind)))];
            return <section key={d} className={cx("min-w-0 rounded-2xl border bg-white p-3",d===today?"border-brand-500":"border-slate-200")}>
              <Link href={href(d,"dia")} className="flex items-center justify-between gap-2 font-semibold text-brand-700 hover:underline">
                <span>{weekdays[weekdayOfKey(d)]} · {d.slice(8)}/{d.slice(5,7)}</span><span className="text-xs">{d===today?"Hoje":upcoming.length}</span>
              </Link>
              <p className="mt-1 text-xs text-slate-500">{h?.isOpen?`${minutesToHHMM(h.openMinute)}–${minutesToHHMM(h.closeMinute)}`:"Fechado"}</p>
              {labels.length > 0 && <p className="mt-2 rounded-md bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-800">{labels.join(" · ")}</p>}
              <ul className="mt-3 space-y-2">{upcoming.slice(0,4).map(a=><li key={a.id}>
                <Link href={`/app/atendimentos/${a.id}`} className="block rounded-lg bg-slate-50 p-2 text-sm hover:bg-brand-50">
                  <span className="block break-words font-medium">{fmtTime(a.startsAt,ctx.timezone)} · {a.vehicleModel}</span>
                  <span className="mt-1 block"><StatusBadge status={a.status}/></span>
                </Link>
              </li>)}</ul>
              {upcoming.length===0 ? <p className="mt-2 text-sm text-slate-500">Sem atendimentos</p> : upcoming.length>4 && <Link href={href(d,"dia")} className="mt-2 block text-sm font-semibold text-brand-700">Ver mais {upcoming.length-4}</Link>}
            </section>;
          })}
        </div>
      ) : view==="etapas" ? (
        <div className="grid gap-3 xl:grid-cols-2">
          {stages.map(s=>{
            const list=items.filter(i=>(s.statuses as readonly string[]).includes(i.status));
            return <section key={s.id} className="min-w-0 space-y-2 rounded-2xl border border-slate-200 bg-slate-100/70 p-3">
              <h2 className="flex justify-between gap-2 text-sm font-bold">{s.label}<span className="font-medium text-slate-500">{list.length}</span></h2>
              {list.length?list.map(a=><AppointmentCard key={a.id} a={a} tz={ctx.timezone} showAction={day===today||a.status==="ready"||a.status==="washing"||a.status==="arrived"} showPay={ctx.canCash}/>):<p className="text-sm text-slate-500">Nenhum atendimento nesta etapa.</p>}
            </section>;
          })}
        </div>
      ) : <>
        {matches.length ? <div className="grid gap-3 xl:grid-cols-2">{matches.map(a=><AppointmentCard key={a.id} a={a} tz={ctx.timezone}
          showAction={day===today||a.status==="ready"||a.status==="washing"||a.status==="arrived"} showPay={ctx.canCash}/>)}</div>:
          <EmptyState title={stage?"Nenhum atendimento neste filtro.":"Nenhum atendimento neste dia."}>{showAdd?"Use Agendar para marcar um horário.":undefined}</EmptyState>}
        {!stage&&ended.length>0&&<details className="rounded-xl border border-slate-200 bg-white p-3">
          <summary className="cursor-pointer text-sm font-semibold text-slate-600">Cancelados e faltas ({ended.length})</summary>
          <div className="mt-3 grid gap-3 xl:grid-cols-2">{ended.map(a=><AppointmentCard key={a.id} a={a} tz={ctx.timezone} showAction={false}/>)}</div>
        </details>}
      </>}
    </div>
  );
}
