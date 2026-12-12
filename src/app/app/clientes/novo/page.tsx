import type { Metadata } from "next";
import { requireTenantPage } from "@/server/session";
import { ActionForm } from "@/components/action-form";
import { SubmitButton } from "@/components/submit-button";
import { NewCustomerFields } from "@/components/customer-form-fields";
import { Card, PageHeader } from "@/components/ui";
import { createCustomerAction } from "@/app/app/actions";

export const metadata: Metadata = { title: "Novo cliente" };

export default async function NewCustomerPage() {
  await requireTenantPage();
  return (
    <>
      <PageHeader title="Novo cliente" />
      <Card>
        <ActionForm action={createCustomerAction}>
          <NewCustomerFields />
          <SubmitButton full>Salvar cliente</SubmitButton>
        </ActionForm>
      </Card>
    </>
  );
}
