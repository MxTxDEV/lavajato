import { EmptyState, PageHeader } from "./ui";

export function OwnerOnly({ title }: { title: string }) {
  return (
    <>
      <PageHeader title={title} />
      <EmptyState title="Apenas o dono do lava-jato acessa esta tela." />
    </>
  );
}
