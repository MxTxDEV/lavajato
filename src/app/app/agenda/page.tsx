import type { Metadata } from "next";
import Link from "next/link";
import { and, eq, gt, lt } from "drizzle-orm";
import { requireTenantPage } from "@/server/session";
import { listDay } from "@/server/services/appointments";
import { db } from "@/server/db";
import { businessHours, scheduleBlocks } from "@/server/db/schema";
import { AppointmentCard } from "@/components/appointment-card";
import { EmptyState, LinkButton, Notice, buttonClass } from "@/components/ui";
import { addDaysToKey, dayRangeUtc, fmtDateLong, fmtTime, localDateKey, minutesToHHMM, weekdayOfKey } from "@/lib/time";

export const metadata: Metadata = { title: "Agenda" };

export default async function AgendaPage({ searchParams }: { searchParams: Promise<{ dia?: string }> }) {
  const ctx = await requireTenantPage();
  const sp = await searchParams;
  const today = localDateKey(new Date(), ctx.timezone);
  const day = sp.dia && /^\d{4}-\d{2}-\d{2}$/.test(sp.dia) ? sp.dia : today;
  const { start, end } = dayRangeUtc(day, ctx.timezone);
  const [items, [hours], blocks] = await Promise.all([
    listDay(ctx, day),
    db
      .select()
      .from(businessHours)
      .where(and(eq(businessHours.companyId, ctx.companyId), eq(businessHours.weekday, weekdayOfKey(day)))),
    db
      .select()
      .from(scheduleBlocks)
      .where(and(eq(scheduleBlocks.companyId, ctx.companyId), lt(scheduleBlocks.startsAt, end), gt(scheduleBlocks.endsAt, start))),
  ]);
  const active = items.filter((i) => i.status !== "cancelled" && i.status !== "no_show");
  const closed = items.filter((i) => i.status === "cancelled" || i.status === "no_show");
  return (
    <>
      <div className="mb-3 flex items-center justify-between">
        <h1 className="text-2xl font-bold">Agenda</h1>
        <LinkButton href={`/app/atendimentos/novo?dia=${day}`} size="sm">
          + Agendar
        </LinkButton>
      </div>
      <nav aria-label="Escolher dia" className="mb-4 flex items-center gap-2">
        <Link href={`/app/agenda?dia=${addDaysToKey(day, -1)}`} className={buttonClass("secondary", "md")} aria-label="Dia anterior">
          ‹
        </Link>
        <form className="flex flex-1 gap-2">
          <label htmlFor="dia" className="sr-only">
            Data
          </label>
          <input id="dia" type="date" name="dia" defaultValue={day} className="input flex-1" />
          <button className={buttonClass("secondary", "md")}>Ir</button>
        </form>
        <Link href={`/app/agenda?dia=${addDaysToKey(day, 1)}`} className={buttonClass("secondary", "md")} aria-label="Próximo dia">
          ›
        </Link>
      </nav>
      <p className="mb-1 text-lg font-semibold capitalize">
        {fmtDateLong(day, ctx.timezone)}
        {day === today && <span className="ml-2 text-sm font-normal text-brand-700">(hoje)</span>}
      </p>
      <p className="mb-4 text-sm text-slate-500">
        {hours?.isOpen ? `Aberto ${minutesToHHMM(hours.openMinute)}–${minutesToHHMM(hours.closeMinute)}` : "Fechado neste dia"}
        {day !== today && (
          <>
            {" · "}
            <Link href="/app/agenda" className="text-brand-700 underline">
              voltar para hoje
            </Link>
          </>
        )}
      </p>
      {blocks.map((b) => (
        <div key={b.id} className="mb-3">
          <Notice tone="warn">
            Bloqueado {fmtTime(b.startsAt, ctx.timezone)}–{fmtTime(b.endsAt, ctx.timezone)}
            {b.reason && `: ${b.reason}`}
          </Notice>
        </div>
      ))}
      {active.length === 0 ? (
        <EmptyState title="Nenhum atendimento neste dia." />
      ) : (
        <div className="space-y-3">
          {active.map((a) => (
            <AppointmentCard key={a.id} a={a} tz={ctx.timezone} showAction={day === today} showPay={ctx.canCash} />
          ))}
        </div>
      )}
      {closed.length > 0 && (
        <details className="mt-6">
          <summary className="cursor-pointer text-sm font-semibold text-slate-500">Cancelados e faltas ({closed.length})</summary>
          <div className="mt-3 space-y-3 opacity-70">
            {closed.map((a) => (
              <AppointmentCard key={a.id} a={a} tz={ctx.timezone} showAction={false} />
            ))}
          </div>
        </details>
      )}
    </>
  );
}
