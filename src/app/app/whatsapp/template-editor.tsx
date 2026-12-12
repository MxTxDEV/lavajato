"use client";

import { useState } from "react";
import { ActionForm } from "@/components/action-form";
import { SubmitButton } from "@/components/submit-button";
import { renderTemplate, SAMPLE_VALUES, TEMPLATE_VARIABLES, unknownVariables } from "@/lib/message-template";
import type { ActionResult } from "@/server/action";

export function TemplateEditor({
  id,
  initial,
  action,
}: {
  id: string;
  initial: string;
  action: (prev: ActionResult | null, fd: FormData) => Promise<ActionResult>;
}) {
  const [body, setBody] = useState(initial);
  const unknown = unknownVariables(body);
  return (
    <ActionForm action={action}>
      <label htmlFor={id} className="sr-only">
        Texto do modelo
      </label>
      <textarea id={id} name="body" rows={3} className="input" value={body} onChange={(e) => setBody(e.target.value)} maxLength={1000} />
      <div className="mt-1 flex flex-wrap gap-1">
        {TEMPLATE_VARIABLES.map((v) => (
          <button
            key={v}
            type="button"
            className="rounded-full bg-slate-100 px-2 py-1 text-xs font-mono hover:bg-slate-200"
            onClick={() => setBody((b) => `${b}{{${v}}}`)}
          >
            {`{{${v}}}`}
          </button>
        ))}
      </div>
      {unknown.length > 0 && (
        <p role="alert" className="mt-1 text-xs text-red-700">
          Variável não permitida: {unknown.map((u) => `{{${u}}}`).join(", ")}
        </p>
      )}
      <div className="mt-2 rounded-xl bg-[#e7fbe1] p-3 text-sm" aria-live="polite">
        <span className="block text-xs font-semibold text-emerald-900">Prévia</span>
        {renderTemplate(body, SAMPLE_VALUES)}
      </div>
      <div className="mt-2">
        <SubmitButton size="sm" variant="secondary">
          Salvar modelo
        </SubmitButton>
      </div>
    </ActionForm>
  );
}
