import Link from "next/link";
import { requireTenantPage, listMyCompanies } from "@/server/session";
import { BottomNav, SideNav } from "@/components/app-nav";
import { exitSupportAction, signOutAction, switchCompanyAction } from "@/app/actions";
import { buttonClass } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function TenantLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireTenantPage();
  const support = !!ctx.supportSessionId;
  const companies = support ? [] : await listMyCompanies(ctx.userId);
  return (
    <>
    {support && (
      <div role="status" className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 bg-amber-100 px-4 py-2 text-center text-sm font-medium text-amber-900 ring-1 ring-amber-300">
        <span>Modo suporte: você está dentro de {ctx.companyName} como Super Admin. Ações sensíveis ficam no histórico interno da plataforma.</span>
        <form action={exitSupportAction}>
          <button className="underline underline-offset-2 hover:no-underline">Voltar ao painel da plataforma</button>
        </form>
      </div>
    )}
    <div className="min-h-dvh bg-slate-50 md:flex">
      <aside className="hidden w-60 shrink-0 border-r border-slate-200 bg-white p-4 md:sticky md:top-0 md:block md:h-dvh md:overflow-auto">
        <p className="mb-2 w-fit rounded-md bg-brand-50 px-2 py-1 text-xs font-semibold text-brand-700">{ctx.role === "owner" ? "Gestão do lava-jato" : "Painel do atendente"}</p>
        <p className="mb-4 font-bold">{ctx.companyName}</p>
        <Link href="/app/atendimentos/novo" className={buttonClass("primary", "md", true) + " mb-4"}>
          + Novo atendimento
        </Link>
        <SideNav isOwner={ctx.role === "owner"} canCash={ctx.canCash} />
        {companies.length > 1 && (
          <form action={switchCompanyAction} className="mt-6">
            <label htmlFor="sw" className="label">
              Trocar de empresa
            </label>
            <select id="sw" name="companyId" className="input" defaultValue={ctx.companyId}>
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <button className="mt-2 text-sm text-brand-700 underline">Trocar</button>
          </form>
        )}
        {support ? (
          <form action={exitSupportAction} className="mt-6">
            <button className="text-sm text-slate-500 hover:underline">Sair do modo suporte</button>
          </form>
        ) : (
          <form action={signOutAction} className="mt-6">
            <button className="text-sm text-slate-500 hover:underline">Sair</button>
          </form>
        )}
      </aside>
      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 px-4 py-3 backdrop-blur md:hidden">
          <p className="truncate text-sm font-semibold">{ctx.companyName}</p>
          <p className="text-xs text-slate-500">{ctx.role === "owner" ? "Gestão do lava-jato" : "Painel do atendente"}</p>
        </header>
        <main className="mx-auto max-w-7xl px-4 pb-28 pt-4 md:pb-10 md:pt-8">{children}</main>
      </div>
      <BottomNav canCash={ctx.canCash} />
    </div>
    </>
  );
}
