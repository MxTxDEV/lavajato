import type { Metadata } from "next";
import Link from "next/link";
import { requireTenantPage } from "@/server/session";
import { searchCustomers } from "@/server/services/customers";
import { EmptyState, LinkButton, PageHeader, buttonClass } from "@/components/ui";
import { formatPhoneBR } from "@/lib/phone";

export const metadata: Metadata = { title: "Clientes" };

export default async function CustomersPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const ctx = await requireTenantPage();
  const { q } = await searchParams;
  const list = await searchCustomers(ctx, q);
  return (
    <>
      <PageHeader title="Clientes" action={<LinkButton href="/app/clientes/novo" size="sm">+ Cliente</LinkButton>} />
      <form role="search" className="mb-4 flex gap-2">
        <label htmlFor="q" className="sr-only">
          Buscar
        </label>
        <input id="q" name="q" defaultValue={q} placeholder="Nome, WhatsApp ou placa" className="input" />
        <button className={buttonClass("secondary")}>Buscar</button>
      </form>
      {list.length === 0 ? (
        <EmptyState title={q ? "Nenhum cliente encontrado." : "Nenhum cliente cadastrado ainda."}>
          <Link href="/app/clientes/novo" className="text-brand-700 underline">
            Cadastrar cliente
          </Link>
        </EmptyState>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white">
          {list.map((c) => (
            <li key={c.id}>
              <Link href={`/app/clientes/${c.id}`} className="flex min-h-14 flex-col justify-center px-4 py-2">
                <span className="font-medium">{c.name}</span>
                <span className="text-xs text-slate-500">
                  {formatPhoneBR(c.phoneE164)}
                  {c.vehicles && ` · ${c.vehicles}`}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
