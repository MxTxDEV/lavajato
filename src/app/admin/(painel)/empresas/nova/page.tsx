import type { Metadata } from "next";
import { requirePlatformPage } from "@/server/session";
import { ActionForm } from "@/components/action-form";
import { SubmitButton } from "@/components/submit-button";
import { CompanyFields } from "@/components/company-fields";
import { Card, Field, PageHeader } from "@/components/ui";
import { createCompanyAction } from "../../actions";

export const metadata: Metadata = { title: "Novo lava-jato" };

export default async function NewCompany() {
  await requirePlatformPage();
  return (
    <>
      <PageHeader title="Cadastrar lava-jato" />
      <Card className="max-w-3xl">
        <ActionForm action={createCompanyAction}>
          <CompanyFields />
          <Field label="E-mail do dono (opcional)" htmlFor="ownerEmail" hint="Gera um convite de uso único, válido por 7 dias.">
            <input id="ownerEmail" name="ownerEmail" type="email" className="input" />
          </Field>
          <SubmitButton>Cadastrar</SubmitButton>
        </ActionForm>
      </Card>
    </>
  );
}
