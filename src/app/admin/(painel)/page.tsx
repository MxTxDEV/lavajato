import type { Metadata } from "next";
import Link from "next/link";
import { requirePlatformPage } from "@/server/session";
import { listCompanies, platformTotals } from "@/server/services/platform";
import { Badge, EmptyState, LinkButton } from "@/components/ui";
import { fmtDateTime } from "@/lib/time";

export const metadata: Metadata = { title: "Lava-jatos" };
const numero = new Intl.NumberFormat("pt-BR");

export default async function AdminHome({ searchParams }: { searchParams: Promise<{ q?: string; status?: string }> }) {
  const ctx = await requirePlatformPage();
  const { q, status } = await searchParams;
  const filtro = status === "active" || status === "suspended" ? status : undefined;
  const [companies, totals] = await Promise.all([listCompanies(ctx, q, filtro), platformTotals(ctx)]);
  return (
    <>
      <header className="mb-5 flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-slate-800 bg-gradient-to-br from-[#0e192d] to-[#194260] p-5 text-white shadow-lg shadow-slate-900/10 md:p-7">
        <div><p className="mb-2 text-xs font-semibold tracking-[.15em] text-cyan-200 uppercase">Super Admin</p><h1 className="text-3xl font-bold tracking-tight">Lava-jatos</h1><p className="mt-1.5 text-sm text-slate-200">Crie empresas, libere acessos e acompanhe a operação.</p></div>
        <LinkButton href="/admin/empresas/nova">Cadastrar lava-jato</LinkButton>
      </header>
      <div className="mb-6 grid grid-cols-2 gap-2 md:gap-3 xl:grid-cols-4">
        {[
          {label:"Empresas", value:totals.companies, hint:"Total na plataforma", tone:"text-sky-700", icon:"◫"},
          {label:"Ativas", value:totals.active, hint:"Operação liberada", tone:"text-emerald-700", icon:"●"},
          {label:"Suspensas", value:totals.suspended, hint:"Operação pausada", tone:"text-amber-700", icon:"◧"},
          {label:"Atendimentos", value:totals.appointments30d, hint:"Últimos 30 dias", tone:"text-indigo-700", icon:"↗"},
        ].map(({label,value,hint,tone,icon}) => (
          <article key={label} className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm md:p-4">
            <div className="flex items-start justify-between gap-1"><p className="font-medium text-slate-700">{label}</p><span aria-hidden="true" className={tone}>{icon}</span></div>
            <p className="my-1 text-2xl font-semibold tracking-tight tabular-nums md:text-3xl">{numero.format(value)}</p><p className="text-xs text-slate-500">{hint}</p>
          </article>
        ))}
      </div>
      <section className="rounded-3xl border border-slate-200 bg-white p-3 shadow-sm md:p-5" aria-labelledby="lista-empresas">
        <h2 id="lista-empresas" className="mb-3 text-lg font-semibold">Empresas cadastradas</h2>
        <form className="mb-4 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto_auto]" role="search">
          <label htmlFor="q" className="sr-only">Pesquisar</label>
          <input id="q" name="q" defaultValue={q} placeholder="Pesquisar por nome ou slug" className="input" />
          <label htmlFor="status" className="sr-only">Situação</label>
          <select id="status" name="status" defaultValue={filtro??""} className="input">
            <option value="">Todas as situações</option><option value="active">Ativas</option><option value="suspended">Suspensas</option>
          </select>
          <button className="rounded-xl bg-slate-900 px-4 py-3 font-semibold text-white">Buscar</button>
        </form>
        {companies.length === 0 ? <EmptyState title={q||filtro ? "Nenhum lava-jato encontrado." : "Nenhum lava-jato cadastrado ainda."} /> : <>
          <div className="space-y-2 xl:hidden">
            {companies.map(c=><article key={c.id} className="rounded-xl border border-slate-200 px-3 py-3">
              <div className="flex items-center justify-between gap-2"><Link href={`/admin/empresas/${c.id}`} className="break-words font-semibold text-brand-700 hover:underline">{c.name}</Link>{c.status==="active"?<Badge tone="green">Ativa</Badge>:<Badge tone="red">Suspensa</Badge>}</div>
              <p className="mt-1 text-xs text-slate-500">{c.slug}</p>
              <p className="mt-2 text-sm text-slate-700">{c.members} na equipe · {c.customers} clientes · {c.appointments30d} atend. em 30 dias</p>
              <p className="mt-1 text-xs text-slate-500">{c.pendingInvites} convite(s) pendente(s){c.lastActivityAt?` · Última atividade: ${fmtDateTime(c.lastActivityAt,"America/Sao_Paulo")}`:""}</p>
            </article>)}
          </div>
          <div className="hidden overflow-x-auto rounded-2xl border border-slate-200 xl:block">
            <table className="w-full min-w-[680px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-600"><tr>
              {["Lava-jato","Situação","Equipe","Clientes","Atend. 30d","Última atividade","Convites"].map(t=><th key={t} scope="col" className="p-3">{t}</th>)}
            </tr></thead><tbody>{companies.map(c=><tr key={c.id} className="border-t border-slate-100 transition hover:bg-slate-50">
              <td className="p-3"><Link href={`/admin/empresas/${c.id}`} className="font-semibold text-brand-700 hover:underline">{c.name}</Link><div className="text-xs text-slate-500">{c.slug}</div></td>
              <td className="p-3">{c.status==="active"?<Badge tone="green">Ativa</Badge>:<Badge tone="red">Suspensa</Badge>}</td>
              <td className="p-3">{c.members}</td><td className="p-3">{c.customers}</td><td className="p-3">{c.appointments30d}</td>
              <td className="p-3">{c.lastActivityAt?fmtDateTime(c.lastActivityAt,"America/Sao_Paulo"):"—"}</td>
              <td className="p-3">{c.pendingInvites>0?<Badge tone="amber">{c.pendingInvites} pendente(s)</Badge>:"—"}</td>
            </tr>)}</tbody></table>
          </div>
        </>}
      </section>
    </>
  );
}
