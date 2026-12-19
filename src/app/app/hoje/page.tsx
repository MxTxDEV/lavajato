import type { Metadata } from "next";
import Link from "next/link";
import { requireTenantPage } from "@/server/session";
import { todayBoard } from "@/server/services/appointments";
import { AppointmentCard } from "@/components/appointment-card";
import { EmptyState, LinkButton, Section } from "@/components/ui";
import { fmtDateLong } from "@/lib/time";
import { formatBRL } from "@/lib/money";

export const metadata: Metadata = { title: "Hoje" };

export default async function TodayPage() {
  const ctx = await requireTenantPage();
  const board = await todayBoard(ctx);
  const nothing = !board.upcoming.length && !board.inProgress.length && !board.ready.length;
  return (
    <>
      <header className="mb-4 rounded-[1.6rem] bg-gradient-to-br from-slate-900 via-slate-800 to-sky-900 p-5 text-white shadow-sm sm:p-7">
        <p className="text-sm capitalize text-sky-100">{fmtDateLong(board.todayKey, ctx.timezone)}</p>
        <h1 className="mt-1 text-3xl font-bold tracking-tight">Hoje</h1>
        <p className="mt-1 text-sm text-slate-200">Acompanhe cada carro, da chegada à retirada.</p>
      </header>
      <LinkButton href="/app/atendimentos/novo" size="lg" full className="mb-6 shadow-md">
        + Novo atendimento
      </LinkButton>

      <div className="mb-6 grid grid-cols-3 gap-2 text-center">
        {[
          ["Agendados", board.upcoming.length, "#proximos"],
          ["Em atendimento", board.inProgress.length, "#lavando"],
          ["Prontos", board.ready.length, "#prontos"],
         ].map(([l, n, href]) => (
          <Link href={n ? String(href) : "/app/agenda"} key={l as string} className="rounded-xl bg-white p-3 ring-1 ring-slate-200 hover:bg-brand-50">
            <p className="text-2xl font-bold">{n}</p>
            <p className="text-xs text-slate-600">{l}</p>
          </Link>
        ))}
      </div>

      {nothing && (
        <div className="mb-6">
          <EmptyState title="Nenhum carro na fila agora.">
            Toque em <strong>Novo atendimento</strong> para agendar ou registrar quem chegou.
          </EmptyState>
        </div>
      )}

      {board.ready.length > 0 && (
        <Section title="Prontos para retirada" id="prontos">
          <div className="space-y-3">
            {board.ready.map((a) => (
              <AppointmentCard key={a.id} a={a} tz={ctx.timezone} showPay={ctx.canCash} />
            ))}
          </div>
        </Section>
      )}

      {board.inProgress.length > 0 && (
        <Section title="Em atendimento" id="lavando">
          <div className="space-y-3">
            {board.inProgress.map((a) => (
              <AppointmentCard key={a.id} a={a} tz={ctx.timezone} />
            ))}
          </div>
        </Section>
      )}

      {board.upcoming.length > 0 && (
        <Section title="Próximos horários" id="proximos" action={<Link href="/app/agenda" className="text-sm text-brand-700">Agenda</Link>}>
          <div className="space-y-3">
            {board.upcoming.map((a) => (
              <AppointmentCard key={a.id} a={a} tz={ctx.timezone} />
            ))}
          </div>
        </Section>
      )}

      {board.pendingPayment && board.pendingPayment.length > 0 && (
        <Section title="Pagamentos pendentes" id="pendentes" action={<Link href="/app/caixa" className="text-sm text-brand-700">Caixa</Link>}>
          <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white">
            {board.pendingPayment.map((a) => (
              <li key={a.id}>
                <Link href={`/app/atendimentos/${a.id}#pagamento`} className="flex min-h-14 items-center justify-between px-4 py-2">
                  <span>
                    <span className="font-medium">{a.customerName}</span>
                    <span className="block text-xs text-slate-500">{a.vehicleModel} · entregue</span>
                  </span>
                  <span className="font-semibold text-amber-700">{formatBRL(a.agreedTotalCents - a.paidCents)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </>
  );
}
