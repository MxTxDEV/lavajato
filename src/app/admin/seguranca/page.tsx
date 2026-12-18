import Link from "next/link";
import type { Metadata } from "next";
import { requirePlatformPage } from "@/server/session";
import { superAdminRequiresMfa } from "@/server/env";
import { Card, Notice, PageHeader } from "@/components/ui";
import { MfaSetup } from "./mfa-setup";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Segurança" };

export default async function SecurityPage() {
  const admin = await requirePlatformPage({ allowWithoutMfa: true });
  return (
    <main className="mx-auto max-w-3xl px-4 py-8">
      {admin.twoFactorEnabled && <Link href="/admin" className="mb-5 inline-block text-sm font-semibold text-brand-700 hover:underline">‹ Voltar ao painel</Link>}
      <PageHeader title="Verificação em duas etapas" subtitle="Protege o acesso do Super Admin com um app autenticador (TOTP)." />
      {!admin.twoFactorEnabled && superAdminRequiresMfa() && (
        <div className="mb-4">
          <Notice tone="warn">Este ambiente exige 2FA para o Super Admin. Ative para liberar o painel.</Notice>
        </div>
      )}
      <Card className="max-w-xl">
        <MfaSetup enabled={admin.twoFactorEnabled} />
      </Card>
    </main>
  );
}
