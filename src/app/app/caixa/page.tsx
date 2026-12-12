import type { Metadata } from "next";
import Link from "next/link";
import { requireTenantPage } from "@/server/session";
import { cashSummary, pendingBalances } from "@/server/services/cash";
import { Card, EmptyState, PageHeader, Section, StatusBadge, buttonClass } from "@/components/ui";
import { formatBRL } from "@/lib/money";
import { METHOD_LABEL } from "@/lib/labels";
import { addDaysToKey, fmtDate, fmtDateTime, localDateKey } from "@/lib/time";

export const metadata: Metadata = { title: "Caixa" };

export default async function CashPage({ searchParams }: { searchParams: Promise<{ de?: string; ate?: string }> }) {
  const ctx = await requireTenantPage();
  if (!ctx.canCash) {
    return (
      <>
        <PageHeader title="Caixa" />
        <EmptyState title="Sem permissão para o caixa.">Peça ao dono do lava-jato para liberar o seu acesso.</EmptyState>
      </>
    );
  }
  const sp = await searchParams;
  const today = localDateKey(new Date(), ctx.timezone);
  const valid = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : undefined);
  const from = valid(sp.de) ?? today;
  const to = valid(sp.ate) ?? from;
  const [summary, pending] = await Promise.all([cashSummary(ctx, from <= to ? from : to, from <= to ? to : from), pendingBalances(ctx)]);
  const label = from === to ? (from === today ? "Hoje" : fmtDate(new Date(from + "T12:00:00Z"), "UTC")) : `${fmtDate(new Date(from + "T12:00:00Z"), "UTC")} a ${fmtDate(new Date(to + "T12:00:00Z"), "UTC")}`;
  const quick = [
    ["Hoje", today, today],
    ["Ontem", addDaysToKey(today, -1), addDaysToKey(today, -1)],
    ["7 dias", addDaysToKey(today, -6), today],
    ["30 dias", addDaysToKey(today, -29), today],
  ] as const;
  return (
    <>
      <PageHeader title="Caixa" subtitle="Calculado pelo momento do recebimento." />
      <nav aria-label="Período" className="mb-3 flex flex-wrap gap-2">
        {quick.map(([l, f, t]) => (
          <Link
            key={l}
            href={`/app/caixa?de=${f}&ate=${t}`}
            aria-current={from === f && to === t ? "true" : undefined}
            className={buttonClass(from === f && to === t ? "primary" : "secondary", "sm")}
          >
            {l}
          </Link>
        ))}
      </nav>
      <form className="mb-5 grid grid-cols-[1fr_1fr_auto] items-end gap-2">
        <div>
          <label htmlFor="de" className="label">
            De
          </label>
          <input id="de" name="de" type="date" defaultValue={from} className="input" />
        </div>
        <div>
          <label htmlFor="ate" className="label">
            Até
          </label>
          <input id="ate" name="ate" type="date" defaultValue={to} className="input" />
        </div>
        <button className={buttonClass("secondary")}>Ver</button>
      </form>

      <Card className="mb-6">
        <p className="text-sm text-slate-500">{label} · saldo do caixa</p>
        <p className="text-3xl font-bold" data-testid="saldo-caixa">{formatBRL(summary.net)}</p>
        <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
          {(["pix", "cash", "card"] as const).map((m) => (
            <div key={m} className="rounded-xl bg-slate-50 p-2" data-testid={`caixa-${m}`}>
              <dt className="text-xs text-slate-500">{METHOD_LABEL[m]}</dt>
              <dd className="font-semibold">{formatBRL(summary.byMethod[m])}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-xs text-slate-500">
          Recebido {formatBRL(summary.received)} · Estornado {formatBRL(summary.refunded)}
        </p>
      </Card>

      <Section title="Pendências (a receber)" id="pendencias">
        {pending.length === 0 ? (
          <EmptyState title="Nada pendente." />
        ) : (
          <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white">
            {pending.map((p) => (
              <li key={p.id}>
                <Link href={`/app/atendimentos/${p.id}#pagamento`} className="flex min-h-14 items-center justify-between gap-2 px-4 py-2">
                  <span>
                    <span className="block font-medium">{p.customerName}</span>
                    <span className="text-xs text-slate-500">
                      {p.vehicleModel} · {fmtDateTime(p.startsAt, ctx.timezone)}
                    </span>
                  </span>
                  <span className="flex flex-col items-end gap-1">
                    <StatusBadge status={p.status} />
                    <span className="font-semibold text-amber-700">{formatBRL(p.agreedTotalCents - p.paidCents)}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title="Lançamentos do período" id="lancamentos">
        {summary.entries.length === 0 ? (
          <EmptyState title="Nenhum recebimento neste período." />
        ) : (
          <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white text-sm">
            {summary.entries.map((e) => (
              <li key={e.id}>
                <Link href={`/app/atendimentos/${e.appointmentId}`} className="flex min-h-14 items-center justify-between gap-2 px-4 py-2">
                  <span>
                    <span className="block font-medium">
                      {e.kind === "refund" ? "Estorno · " : ""}
                      {e.customerName} · {METHOD_LABEL[e.method]}
                    </span>
                    <span className="text-xs text-slate-500">
                      {fmtDateTime(e.receivedAt, ctx.timezone)} · {e.byName ?? "—"}
                      {e.note && ` · ${e.note}`}
                    </span>
                  </span>
                  <span className={e.kind === "refund" ? "font-semibold text-red-700" : "font-semibold"}>
                    {e.kind === "refund" ? "−" : ""}
                    {formatBRL(e.amountCents)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </>
  );
}
