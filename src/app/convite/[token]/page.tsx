import type { Metadata } from "next";
import Link from "next/link";
import { getInvitationByToken } from "@/server/services/invitations";
import { getSession } from "@/server/session";
import { ActionForm } from "@/components/action-form";
import { SubmitButton } from "@/components/submit-button";
import { Field, Notice, buttonClass } from "@/components/ui";
import { ROLE_LABEL } from "@/lib/labels";
import { acceptExistingAction, acceptNewAccountAction } from "./actions";

export const metadata: Metadata = { title: "Convite", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const inv = await getInvitationByToken(token);
  const session = await getSession();

  let body: React.ReactNode;
  if (!inv) {
    body = <Notice tone="error">Convite não encontrado. Confira o link ou peça um novo convite.</Notice>;
  } else if (inv.state !== "valid") {
    const msg = {
      expired: "Este convite expirou. Peça um novo convite.",
      revoked: "Este convite foi cancelado ou substituído por um mais recente.",
      accepted: "Este convite já foi usado.",
    }[inv.state];
    body = (
      <>
        <Notice tone="warn">{msg}</Notice>
        <Link href="/entrar" className={buttonClass("secondary", "md", true) + " mt-4"}>
          Ir para o login
        </Link>
      </>
    );
  } else if (inv.companyStatus !== "active") {
    body = <Notice tone="warn">Este lava-jato está suspenso no momento.</Notice>;
  } else if (inv.hasAccount) {
    const sameUser = session?.user.email?.toLowerCase() === inv.email;
    body = sameUser ? (
      <ActionForm action={acceptExistingAction.bind(null, token)}>
        <p className="mb-4 text-sm text-slate-600">Você já tem conta com {inv.email}. Confirme para entrar na equipe.</p>
        <SubmitButton full size="lg" pendingText="Aceitando…">
          Aceitar convite
        </SubmitButton>
      </ActionForm>
    ) : (
      <>
        <Notice>
          Já existe uma conta com <strong>{inv.email}</strong>. Entre com ela e abra este link novamente.
        </Notice>
        <Link href="/entrar" className={buttonClass("primary", "lg", true) + " mt-4"}>
          Entrar
        </Link>
      </>
    );
  } else {
    body = (
      <ActionForm action={acceptNewAccountAction.bind(null, token)}>
        <Field label="E-mail" htmlFor="email">
          <input id="email" className="input" value={inv.email} readOnly disabled />
        </Field>
        <Field label="Seu nome" htmlFor="name">
          <input id="name" name="name" className="input" autoComplete="name" required minLength={2} />
        </Field>
        <Field label="Crie uma senha" htmlFor="password" hint="Mínimo de 10 caracteres.">
          <input id="password" name="password" type="password" className="input" autoComplete="new-password" required minLength={10} />
        </Field>
        <Field label="Repita a senha" htmlFor="confirm">
          <input id="confirm" name="confirm" type="password" className="input" autoComplete="new-password" required minLength={10} />
        </Field>
        <SubmitButton full size="lg" pendingText="Criando acesso…">
          Criar meu acesso
        </SubmitButton>
      </ActionForm>
    );
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5 py-10">
      <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-slate-200">
        {inv && (
          <div className="mb-5">
            <p className="text-sm text-slate-500">Convite para</p>
            <h1 className="text-2xl font-bold">{inv.companyName}</h1>
            <p className="text-sm text-slate-600">Função: {ROLE_LABEL[inv.role]}</p>
          </div>
        )}
        {body}
      </div>
    </main>
  );
}
