"use client";

import { useActionState, useEffect, useRef, useState, type ReactNode } from "react";
import type { ActionResult } from "@/server/action";
import { cx } from "./ui";

type Action = (prev: ActionResult<unknown> | null, fd: FormData) => Promise<ActionResult<unknown>>;

/**
 * Formulário ligado a uma server action:
 * - desabilita enquanto envia (evita clique duplo);
 * - inclui chave de idempotência quando `idempotent`;
 * - anuncia erro/sucesso em região aria-live.
 */
export function ActionForm({
  action,
  children,
  className,
  confirm,
  idempotent,
  resetOnSuccess,
  showSuccess = true,
}: {
  action: Action;
  children: ReactNode;
  className?: string;
  confirm?: string;
  idempotent?: boolean;
  resetOnSuccess?: boolean;
  showSuccess?: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, null);
  const [key, setKey] = useState(() => (typeof crypto !== "undefined" ? crypto.randomUUID() : String(Date.now())));
  const formRef = useRef<HTMLFormElement>(null);
  const lastState = useRef(state);

  useEffect(() => {
    if (state === lastState.current) return;
    lastState.current = state;
    if (state?.ok) {
      // nova chave só depois de concluir: reenvio do mesmo formulário = nova operação
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setKey(crypto.randomUUID());
      if (resetOnSuccess) formRef.current?.reset();
    }
  }, [state, resetOnSuccess]);

  return (
    <form
      ref={formRef}
      action={formAction}
      className={className}
      onSubmit={(e) => {
        if (confirm && !window.confirm(confirm)) e.preventDefault();
      }}
    >
      {idempotent && <input type="hidden" name="idempotencyKey" value={key} />}
      <fieldset disabled={pending} className="contents">
        {children}
      </fieldset>
      <div aria-live="polite" className="empty:hidden">
        {state && !state.ok && (
          <p role="alert" className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            {state.error}
          </p>
        )}
        {state?.ok && showSuccess && state.message && (
          <p className={cx("mt-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800")}>{state.message}</p>
        )}
      </div>
    </form>
  );
}
