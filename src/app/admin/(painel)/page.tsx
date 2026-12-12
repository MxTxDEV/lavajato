import type { Metadata } from "next";
import Link from "next/link";
import { requirePlatformPage } from "@/server/session";
import { listCompanies, platformTotals } from "@/server/services/platform";
import { Badge, Card, EmptyState, LinkButton, PageHeader } from "@/components/ui";
import { fmtDateTime } from "@/lib/time";

export const metadata: Metadata = { title: "Lava-jatos" };

export default async function AdminHome({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const ctx = await requirePlatformPage();
  const { q } = await searchParams;
  const [companies, totals] = await Promise.all([listCompanies(ctx, q), platformTotals(ctx)]);
  return (
    <>
      <PageHeader title="Lava-jatos" action={<LinkButton href="/admin/empresas/nova">Cadastrar lava-jato</LinkButton>} />
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          ["Empresas", totals.companies],
          ["Ativas", totals.active],
          ["Suspensas", totals.suspended],
          ["Atendimentos (30 dias)", totals.appointments30d],
        ].map(([label, value]) => (
          <Card key={label as string}>
            <p className="text-xs text-slate-500">{label}</p>
            <p className="text-2xl font-bold">{value}</p>
          </Card>
        ))}
      </div>
      <form className="mb-4 flex gap-2" role="search">
        <label htmlFor="q" className="sr-only">
          Pesquisar
        </label>
        <input id="q" name="q" defaultValue={q} placeholder="Pesquisar por nome ou slug" className="input" />
        <button className="rounded-xl bg-slate-800 px-4 font-semibold text-white">Buscar</button>
      </form>
      {companies.length === 0 ? (
        <EmptyState title={q ? "Nenhum lava-jato encontrado." : "Nenhum lava-jato cadastrado ainda."} />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="p-3">Lava-jato</th>
                <th className="p-3">Situação</th>
                <th className="p-3">Equipe</th>
                <th className="p-3">Clientes</th>
                <th className="p-3">Atend. 30d</th>
                <th className="p-3">Última atividade</th>
                <th className="p-3">Convites</th>
              </tr>
            </thead>
            <tbody>
              {companies.map((c) => (
                <tr key={c.id} className="border-t border-slate-100">
                  <td className="p-3">
                    <Link href={`/admin/empresas/${c.id}`} className="font-semibold text-brand-700 hover:underline">
                      {c.name}
                    </Link>
                    <div className="text-xs text-slate-500">{c.slug}</div>
                  </td>
                  <td className="p-3">
                    {c.status === "active" ? <Badge tone="green">Ativa</Badge> : <Badge tone="red">Suspensa</Badge>}
                  </td>
                  <td className="p-3">{c.members}</td>
                  <td className="p-3">{c.customers}</td>
                  <td className="p-3">{c.appointments30d}</td>
                  <td className="p-3">{c.lastActivityAt ? fmtDateTime(c.lastActivityAt, "America/Sao_Paulo") : "—"}</td>
                  <td className="p-3">{c.pendingInvites > 0 ? <Badge tone="amber">{c.pendingInvites} pendente(s)</Badge> : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
