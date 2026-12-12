"use client";

import { useActionState, type ReactNode } from "react";
import type { ActionResult } from "@/server/action";
import { CopyButton } from "./copy-button";

/** Formulário cujo resultado é um link de convite para copiar/compartilhar. */
export function LinkResultForm({
  action,
  children,
  confirm,
  className,
}: {
  action: (prev: ActionResult<{ url: string }> | null, fd: FormData) => Promise<ActionResult<{ url: string }>>;
  children: ReactNode;
  confirm?: string;
  className?: string;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  return (
    <div className={className}>
      <form
        action={formAction}
        onSubmit={(e) => {
          if (confirm && !window.confirm(confirm)) e.preventDefault();
        }}
      >
        <fieldset disabled={pending} className="contents">
          {children}
        </fieldset>
      </form>
      <div aria-live="polite">
        {state && !state.ok && <p role="alert" className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{state.error}</p>}
        {state?.ok && state.data?.url && (
          <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm">
            <p className="font-medium text-emerald-900">{state.message}</p>
            <p className="mt-2 break-all rounded bg-white p-2 font-mono text-xs">{state.data.url}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <CopyButton text={state.data.url} />
              <a
                className="inline-flex min-h-10 items-center rounded-xl bg-[#1f9d55] px-3 text-sm font-semibold text-white"
                href={`https://wa.me/?text=${encodeURIComponent(`Seu convite para o LavaJato: ${state.data.url}`)}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                Enviar pelo WhatsApp
              </a>
            </div>
            <p className="mt-2 text-xs text-emerald-800">Uso único, válido por 7 dias. O link não fica salvo: copie agora.</p>
          </div>
        )}
      </div>
    </div>
  );
}
