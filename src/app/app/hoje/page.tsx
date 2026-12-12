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
      <div className="mb-4">
        <p className="text-sm capitalize text-slate-500">{fmtDateLong(board.todayKey, ctx.timezone)}</p>
        <h1 className="text-2xl font-bold">Hoje</h1>
      </div>
      <LinkButton href="/app/atendimentos/novo" size="lg" full className="mb-6 shadow-md">
        + Novo atendimento
      </LinkButton>

      <div className="mb-6 grid grid-cols-3 gap-2 text-center">
        {[
          ["Próximos", board.upcoming.length],
          ["Lavando", board.inProgress.length],
          ["Prontos", board.ready.length],
        ].map(([l, n]) => (
          <div key={l as string} className="rounded-xl bg-white p-3 ring-1 ring-slate-200">
            <p className="text-2xl font-bold">{n}</p>
            <p className="text-xs text-slate-500">{l}</p>
          </div>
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
