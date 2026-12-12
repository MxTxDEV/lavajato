"use client";

import { useState } from "react";
import { ActionForm } from "@/components/action-form";
import { SubmitButton } from "@/components/submit-button";
import { Badge } from "@/components/ui";
import { TEMPLATE_VARIABLES } from "@/lib/message-template";
import type { ActionResult } from "@/server/action";

type Tpl = { id: string; name: string; language: string; status: string; bodyParamCount: number; bodyText: string | null };

export function AutomationForm({
  title,
  eventId,
  enabled,
  current,
  params,
  templates,
  connected,
  action,
}: {
  title: string;
  eventId: string;
  enabled: boolean;
  current: string;
  params: string[];
  templates: Tpl[];
  connected: boolean;
  action: (prev: ActionResult | null, fd: FormData) => Promise<ActionResult>;
}) {
  const [value, setValue] = useState(current);
  const tpl = templates.find((t) => `${t.name}|${t.language}` === value);
  return (
    <ActionForm action={action}>
      <div className="mb-2 flex items-center justify-between">
        <h3 className="font-medium">{title}</h3>
        {enabled ? <Badge tone="green">Ligada</Badge> : <Badge>Desligada</Badge>}
      </div>
      <label htmlFor={`t-${eventId}`} className="label">
        Template aprovado pela Meta
      </label>
      <select id={`t-${eventId}`} name="template" className="input mb-2" value={value} onChange={(e) => setValue(e.target.value)} disabled={!connected}>
        <option value="">— escolha —</option>
        {templates.map((t) => (
          <option key={t.id} value={`${t.name}|${t.language}`} disabled={t.status !== "APPROVED"}>
            {t.name} ({t.language}) {t.status !== "APPROVED" ? `· ${t.status} (não aprovado)` : ""}
          </option>
        ))}
      </select>
      {tpl?.bodyText && <p className="mb-2 rounded-lg bg-slate-50 p-2 text-xs text-slate-600">{tpl.bodyText}</p>}
      {tpl && tpl.bodyParamCount > 0 && (
        <fieldset className="mb-2">
          <legend className="label">Preencha as variáveis do template</legend>
          <div className="grid grid-cols-2 gap-2">
            {Array.from({ length: tpl.bodyParamCount }).map((_, i) => (
              <label key={`${value}-${i}`} className="text-xs">
                {`{{${i + 1}}}`}
                <select name="param" className="input mt-1 py-2" defaultValue={value === current ? (params[i] ?? "") : ""} required>
                  <option value="">—</option>
                  {TEMPLATE_VARIABLES.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <label className="mb-3 flex items-center gap-3 text-sm">
        <input type="checkbox" name="enabled" defaultChecked={enabled} disabled={!connected} className="h-5 w-5 accent-brand-600" />
        Enviar automaticamente
      </label>
      <SubmitButton size="sm" variant="secondary">
        Salvar automação
      </SubmitButton>
    </ActionForm>
  );
}
