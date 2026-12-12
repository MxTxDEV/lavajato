import type { Metadata } from "next";
import { requirePlatformPage } from "@/server/session";
import { ActionForm } from "@/components/action-form";
import { SubmitButton } from "@/components/submit-button";
import { Card, Field, PageHeader } from "@/components/ui";
import { createSuperAdminAction } from "../../actions";

export const metadata: Metadata = { title: "Novo Super Admin" };

export default async function NewSuperAdminPage() {
  await requirePlatformPage();
  return (
    <>
      <PageHeader title="Novo Super Admin" subtitle="Esta conta terá acesso administrativo a toda a plataforma." />
      <Card className="max-w-lg">
        <ActionForm action={createSuperAdminAction} className="space-y-4" resetOnSuccess>
          <Field label="Nome" htmlFor="name">
            <input id="name" name="name" autoComplete="off" className="input" maxLength={120} required />
          </Field>
          <Field label="E-mail" htmlFor="email">
            <input id="email" name="email" type="email" autoComplete="off" className="input" required />
          </Field>
          <Field label="Senha" htmlFor="password" hint="Use de 12 a 128 caracteres.">
            <input id="password" name="password" type="password" autoComplete="new-password" className="input" minLength={12} maxLength={128} required />
          </Field>
          <Field label="Confirmar senha" htmlFor="confirmation">
            <input id="confirmation" name="confirmation" type="password" autoComplete="new-password" className="input" required />
          </Field>
          <SubmitButton>Criar Super Admin</SubmitButton>
        </ActionForm>
      </Card>
    </>
  );
}
