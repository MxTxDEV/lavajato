import { signOutAction } from "@/app/actions";
import { Button } from "@/components/ui";

const MESSAGES: Record<string, { title: string; text: string }> = {
  SUSPENDED: {
    title: "Lava-jato suspenso",
    text: "O acesso está pausado pela plataforma. Seus dados estão preservados. Fale com o suporte para reativar.",
  },
  FORBIDDEN: { title: "Sem acesso", text: "Sua conta não tem vínculo ativo com nenhum lava-jato. Peça um novo convite ao dono." },
};

export default async function NoAccess({ searchParams }: { searchParams: Promise<{ motivo?: string }> }) {
  const { motivo } = await searchParams;
  const m = MESSAGES[motivo ?? ""] ?? MESSAGES.FORBIDDEN;
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5 text-center">
      <p className="text-5xl" aria-hidden>
        🔒
      </p>
      <h1 className="mt-3 text-2xl font-bold">{m.title}</h1>
      <p className="mt-2 text-slate-600">{m.text}</p>
      <form action={signOutAction} className="mt-6">
        <Button type="submit" variant="secondary" full>
          Sair
        </Button>
      </form>
    </main>
  );
}
