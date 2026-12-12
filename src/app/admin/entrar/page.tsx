import type { Metadata } from "next";
import { LoginForm } from "@/app/entrar/login-form";
import { demoEnabled } from "@/server/env";
import { DEMO_ADMIN, DEMO_PASSWORD } from "@/lib/demo";

export const metadata: Metadata = { title: "Super Admin" };
export const dynamic = "force-dynamic";

export default function AdminLoginPage() {
  const demo = demoEnabled() ? [{ ...DEMO_ADMIN, password: DEMO_PASSWORD }] : [];
  return (
    <main className="flex min-h-dvh items-center justify-center bg-slate-900 px-5 py-10">
      <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
        <h1 className="text-2xl font-bold">Painel da plataforma</h1>
        <p className="mb-6 mt-1 text-sm text-slate-600">Acesso restrito ao Super Admin, com verificação em duas etapas.</p>
        <LoginForm admin demoAccounts={demo} />
      </div>
    </main>
  );
}
