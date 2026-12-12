import Link from "next/link";
import { requirePlatformPage } from "@/server/session";
import { signOutAction } from "@/app/actions";

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const admin = await requirePlatformPage({ allowWithoutMfa: true });
  return (
    <div className="min-h-dvh">
      <header className="bg-slate-900 text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
          <Link href="/admin" className="text-lg font-bold">
            LavaJato · Plataforma
          </Link>
          <nav aria-label="Painel" className="flex flex-1 flex-wrap gap-4 text-sm">
            <Link href="/admin" className="hover:underline">
              Lava-jatos
            </Link>
            <Link href="/admin/auditoria" className="hover:underline">
              Auditoria
            </Link>
            <Link href="/admin/super-admins/novo" className="hover:underline">
              Novo Super Admin
            </Link>
            <Link href="/admin/seguranca" className="hover:underline">
              Segurança {admin.twoFactorEnabled ? "✓" : "(ative o 2FA)"}
            </Link>
          </nav>
          <span className="text-sm text-slate-300">{admin.email}</span>
          <form action={signOutAction}>
            <button className="rounded-lg px-2 py-1 text-sm text-slate-200 hover:bg-slate-800">Sair</button>
          </form>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
    </div>
  );
}
