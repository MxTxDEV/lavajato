import Link from "next/link";
import { requireTenantPage, listMyCompanies } from "@/server/session";
import { BottomNav, SideNav } from "@/components/app-nav";
import { signOutAction, switchCompanyAction } from "@/app/actions";
import { buttonClass } from "@/components/ui";

export const dynamic = "force-dynamic";

export default async function TenantLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireTenantPage();
  const companies = await listMyCompanies(ctx.userId);
  return (
    <div className="min-h-dvh md:flex">
      <aside className="hidden w-60 shrink-0 border-r border-slate-200 bg-white p-4 md:block">
        <p className="mb-1 text-xs uppercase text-slate-400">Lava-jato</p>
        <p className="mb-4 font-bold">{ctx.companyName}</p>
        <Link href="/app/atendimentos/novo" className={buttonClass("primary", "md", true) + " mb-4"}>
          + Novo atendimento
        </Link>
        <SideNav isOwner={ctx.role === "owner"} />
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
        <form action={signOutAction} className="mt-6">
          <button className="text-sm text-slate-500 hover:underline">Sair</button>
        </form>
      </aside>
      <div className="flex-1">
        <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 px-4 py-3 backdrop-blur md:hidden">
          <p className="truncate text-sm font-semibold">{ctx.companyName}</p>
        </header>
        <main className="mx-auto max-w-3xl px-4 pb-28 pt-4 md:pb-10 md:pt-8">{children}</main>
      </div>
      <BottomNav />
    </div>
  );
}
