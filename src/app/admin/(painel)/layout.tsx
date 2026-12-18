import Link from "next/link";
import { requirePlatformPage } from "@/server/session";
import { signOutAction } from "@/app/actions";

export const dynamic = "force-dynamic";

const menus = [
  ["/admin", "Lava-jatos", "M3 4h7v7H3zm11 0h7v7h-7zm0 10h7v7h-7zM3 14h7v7H3z"],
  ["/admin/empresas/nova", "Nova empresa", "M12 5v14M5 12h14"],
  ["/admin/super-admins/novo", "Novo Super Admin", "M15 10a3 3 0 1 0-6 0 3 3 0 0 0 6 0ZM5 20a7 7 0 0 1 14 0"],
  ["/admin/auditoria", "Auditoria interna", "M6 3h9l4 4v14H6zM9 11h7m-7 4h7"],
  ["/admin/seguranca", "Segurança", "m12 3 8 4v5c0 4-4 8-8 9-4-1-8-5-8-9V7zm-3 9 2 2 4-4"],
] as const;

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const admin = await requirePlatformPage();
  return (
    <div className="min-h-dvh bg-[#f2f5fa] text-slate-900 lg:grid lg:grid-cols-[242px_minmax(0,1fr)]">
      <aside className="bg-[#0c1425] text-slate-100 lg:sticky lg:top-0 lg:flex lg:h-dvh lg:flex-col lg:overflow-auto">
        <Link href="/admin" className="flex items-center gap-3 px-5 py-5 lg:py-7">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-cyan-300 font-bold text-slate-950">LJ</span>
          <span><strong className="block tracking-wide">LavaJato</strong><small className="text-slate-400">Administração da plataforma</small></span>
        </Link>
        <nav aria-label="Painel" className="flex gap-1 overflow-x-auto px-3 pb-3 lg:grid lg:overflow-visible lg:px-4">
          {menus.map(([href,label,path],i)=><Link key={href} href={href} className="flex shrink-0 items-center gap-2 rounded-xl px-3 py-2.5 text-sm text-slate-200 transition hover:bg-slate-700 focus-visible:bg-slate-700">
            <svg className="size-4 shrink-0 text-cyan-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d={path}/></svg>
            {label}{i===4&&!admin.twoFactorEnabled&&<span className="size-1.5 rounded-full bg-amber-400" title="Ative o 2FA"/>}
          </Link>)}
        </nav>
        <div className="flex items-center justify-between gap-3 border-t border-slate-700 px-5 py-3 lg:mt-auto lg:py-5">
          <div className="min-w-0"><p className="truncate text-sm font-medium">{admin.name}</p><p className="truncate text-xs text-slate-400">{admin.email}</p></div>
          <form action={signOutAction}><button className="rounded-lg px-2 py-2 text-xs text-slate-200 hover:bg-slate-700">Sair</button></form>
        </div>
      </aside>
      <main className="mx-auto w-full max-w-7xl px-4 py-5 md:px-8 lg:py-8">{children}</main>
    </div>
  );
}
