import type { Metadata } from "next";
import Link from "next/link";
import { requireTenantPage, listMyCompanies } from "@/server/session";
import { exitSupportAction, signOutAction, switchCompanyAction } from "@/app/actions";
import { Button, Card, PageHeader } from "@/components/ui";
import { ROLE_LABEL } from "@/lib/labels";

export const metadata: Metadata = { title: "Mais" };

export default async function MorePage() {
  const ctx = await requireTenantPage();
  const support = !!ctx.supportSessionId;
  const companies = support ? [] : await listMyCompanies(ctx.userId);
  const ownerLinks = [
    ["/app/servicos", "Serviços e preços", "Lavagens, extras, duração e preço por porte"],
    ["/app/equipe", "Equipe", "Convidar e remover atendentes, acesso ao caixa"],
    ["/app/whatsapp", "WhatsApp", "Modelos de mensagem, integração e automações"],
    ["/app/configuracoes", "Configurações", "Horários, bloqueios e capacidade"],
  ];
  return (
    <>
      <PageHeader title="Mais" subtitle={`${ctx.companyName} · ${support ? "Super Admin (modo suporte)" : ROLE_LABEL[ctx.role]}`} />
      {ctx.role === "owner" ? (
        <ul className="mb-6 divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white">
          {ownerLinks.map(([href, title, desc]) => (
            <li key={href}>
              <Link href={href} className="flex min-h-16 flex-col justify-center px-4 py-2">
                <span className="font-medium">{title}</span>
                <span className="text-xs text-slate-500">{desc}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <Card className="mb-6 text-sm text-slate-600">Serviços, equipe e configurações são gerenciados pelo dono do lava-jato.</Card>
      )}
      {companies.length > 1 && (
        <Card className="mb-6">
          <form action={switchCompanyAction}>
            <label htmlFor="sw" className="label">
              Trocar de empresa
            </label>
            <select id="sw" name="companyId" className="input mb-2" defaultValue={ctx.companyId}>
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <Button variant="secondary" size="sm">
              Trocar
            </Button>
          </form>
        </Card>
      )}
      <form action={support ? exitSupportAction : signOutAction}>
        <Button variant="secondary" full>
          {support ? "Sair do modo suporte" : "Sair"}
        </Button>
      </form>
    </>
  );
}
