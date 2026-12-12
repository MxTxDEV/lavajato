import type { Metadata } from "next";
import Link from "next/link";
import { LoginForm } from "./login-form";
import { demoEnabled } from "@/server/env";
import { DEMO_ACCOUNTS, DEMO_PASSWORD } from "@/lib/demo";

export const metadata: Metadata = { title: "Entrar" };
export const dynamic = "force-dynamic";

export default function LoginPage() {
  const demo = demoEnabled() ? DEMO_ACCOUNTS.map((a) => ({ ...a, password: DEMO_PASSWORD })) : [];
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5 py-10">
      <div className="mb-8 text-center">
        <p className="text-4xl" aria-hidden>
          🚿
        </p>
        <h1 className="mt-2 text-3xl font-bold">LavaJato</h1>
        <p className="mt-1 text-slate-600">Entre para ver os carros de hoje.</p>
      </div>
      <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
        <LoginForm demoAccounts={demo} />
      </div>
      <p className="mt-6 text-center text-sm text-slate-500">
        Recebeu um convite? Abra o link que chegou para você.
        <br />
        <Link href="/admin/entrar" className="text-slate-400 underline">
          Acesso da plataforma
        </Link>
      </p>
    </main>
  );
}
