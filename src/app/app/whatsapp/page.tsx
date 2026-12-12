import type { Metadata } from "next";
import Link from "next/link";
import { requireTenantPage } from "@/server/session";
import { getWhatsAppSettings, listManualTemplates, messageHistory } from "@/server/services/whatsapp";
import { ActionForm } from "@/components/action-form";
import { SubmitButton } from "@/components/submit-button";
import { OwnerOnly } from "@/components/owner-only";
import { Badge, Button, Card, EmptyState, Field, Notice, PageHeader, Section } from "@/components/ui";
import {
  automationAction,
  credentialsAction,
  disconnectAction,
  manualTemplateAction,
  reminderLeadAction,
  syncTemplatesAction,
  verifyAction,
} from "@/app/app/actions";
import { DELIVERY_STATUS_LABEL, EVENT_LABEL, JOB_STATUS_LABEL, type MessageEvent } from "@/lib/labels";
import { TEMPLATE_VARIABLES } from "@/lib/message-template";
import { fmtDateTime } from "@/lib/time";
import { TemplateEditor } from "./template-editor";

export const metadata: Metadata = { title: "WhatsApp" };

const STATUS_TEXT = {
  not_configured: ["Não configurado", "slate"],
  pending: ["Aguardando validação", "amber"],
  connected: ["Conectado", "green"],
  error: ["Erro na conexão", "red"],
} as const;

export default async function WhatsAppPage() {
  const ctx = await requireTenantPage();
  if (ctx.role !== "owner") return <OwnerOnly title="WhatsApp" />;
  const [settings, manual, history] = await Promise.all([getWhatsAppSettings(ctx), listManualTemplates(ctx), messageHistory(ctx, 50)]);
  const cfg = settings.config;
  const status = STATUS_TEXT[cfg?.status ?? "not_configured"];
  const approved = settings.templates.filter((t) => t.status === "APPROVED");
  const connected = cfg?.status === "connected";

  return (
    <>
      <PageHeader title="WhatsApp" subtitle="Manual funciona sempre. Automático é opcional e usa a API oficial da Meta." />

      <Section title="Mensagens manuais (Abrir WhatsApp)" id="manual">
        <p className="mb-3 text-sm text-slate-600">
          Usadas no botão “Abrir WhatsApp”: o app abre a conversa com o texto pronto e você revisa antes de enviar.
        </p>
        <div className="space-y-3">
          {manual.map((m) => (
            <Card key={m.event}>
              <h3 className="mb-2 font-medium">{EVENT_LABEL[m.event]}</h3>
              <TemplateEditor id={`tpl-${m.event}`} initial={m.body} action={manualTemplateAction.bind(null, m.event)} />
            </Card>
          ))}
        </div>
      </Section>

      <Section title="Integração automática (Cloud API da Meta)" id="integracao">
        <Card>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <Badge tone={status[1]}>{status[0]}</Badge>
            {settings.providerMode === "simulator" && <Badge tone="amber">Simulador: nenhuma mensagem real é enviada</Badge>}
            {settings.providerMode === "disabled" && <Badge>Envio automático desativado no servidor</Badge>}
          </div>
          {cfg?.displayPhoneNumber && (
            <p className="mb-2 text-sm">
              Número: <strong>{cfg.displayPhoneNumber}</strong> {cfg.verifiedName && `· ${cfg.verifiedName}`}
              {cfg.verifiedAt && <span className="text-slate-500"> · validado em {fmtDateTime(cfg.verifiedAt, ctx.timezone)}</span>}
            </p>
          )}
          {cfg?.lastError && (
            <div className="mb-3">
              <Notice tone="error">{cfg.lastError}</Notice>
            </div>
          )}
          {!settings.encryptionReady && (
            <div className="mb-3">
              <Notice tone="warn">O servidor não tem chave de criptografia configurada; não é possível salvar o token.</Notice>
            </div>
          )}
          <ActionForm action={credentialsAction}>
            <div className="grid gap-x-3 md:grid-cols-2">
              <Field label="Phone Number ID" htmlFor="pnid">
                <input id="pnid" name="phoneNumberId" inputMode="numeric" className="input" defaultValue={cfg?.phoneNumberId ?? ""} required />
              </Field>
              <Field label="ID da conta comercial (WABA)" htmlFor="waba">
                <input id="waba" name="wabaId" inputMode="numeric" className="input" defaultValue={cfg?.wabaId ?? ""} required />
              </Field>
            </div>
            <Field
              label="Token de acesso"
              htmlFor="token"
              hint={cfg?.hasToken ? `Token salvo (termina em …${cfg.tokenLast4}). Deixe em branco para manter.` : "Guardado cifrado no servidor. Nunca é exibido de volta."}
            >
              <input id="token" name="accessToken" type="password" autoComplete="off" className="input" required={!cfg?.hasToken} />
            </Field>
            <SubmitButton variant="secondary">Salvar credenciais</SubmitButton>
          </ActionForm>
          <div className="mt-3 flex flex-wrap gap-2">
            {cfg?.hasToken && (
              <ActionForm action={verifyAction}>
                <SubmitButton pendingText="Validando…">Validar conexão</SubmitButton>
              </ActionForm>
            )}
            {connected && (
              <ActionForm action={syncTemplatesAction}>
                <SubmitButton variant="secondary" pendingText="Buscando…">
                  Atualizar templates
                </SubmitButton>
              </ActionForm>
            )}
            {cfg?.hasToken && (
              <ActionForm action={disconnectAction} confirm="Desconectar? O token será apagado e todas as automações desligadas.">
                <Button variant="ghost">Desconectar</Button>
              </ActionForm>
            )}
          </div>
          <p className="mt-3 text-xs text-slate-500">
            Como obter: no Gerenciador do WhatsApp da Meta, copie o Phone Number ID e o ID da conta, e gere um token de usuário do sistema com permissão
            whatsapp_business_messaging. Veja o README.
          </p>
        </Card>
      </Section>

      <Section title="Automações" id="automacoes">
        {!connected && (
          <div className="mb-3">
            <Notice tone="info">Conecte e valide o WhatsApp para ligar automações. Todas começam desligadas.</Notice>
          </div>
        )}
        <Card className="mb-3">
          <ActionForm action={reminderLeadAction}>
            <Field label="Lembrete: quanto tempo antes do horário?" htmlFor="lead">
              <select id="lead" name="minutes" className="input" defaultValue={cfg?.reminderLeadMinutes ?? 120}>
                {[30, 60, 120, 180, 360, 720, 1440].map((m) => (
                  <option key={m} value={m}>
                    {m < 60 ? `${m} min` : `${m / 60} h`}
                  </option>
                ))}
              </select>
            </Field>
            <SubmitButton size="sm" variant="secondary">
              Salvar
            </SubmitButton>
          </ActionForm>
        </Card>
        <div className="space-y-3">
          {settings.automations.map((a) => {
            const current = settings.templates.find((t) => t.name === a.templateName && t.language === a.templateLanguage);
            const slots = Math.max(current?.bodyParamCount ?? 0, a.bodyParams.length);
            return (
              <Card key={a.event}>
                <ActionForm action={automationAction.bind(null, a.event as MessageEvent)}>
                  <div className="mb-2 flex items-center justify-between">
                    <h3 className="font-medium">{EVENT_LABEL[a.event as MessageEvent]}</h3>
                    {a.enabled ? <Badge tone="green">Ligada</Badge> : <Badge>Desligada</Badge>}
                  </div>
                  <Field label="Template aprovado pela Meta" htmlFor={`t-${a.event}`}>
                    <select
                      id={`t-${a.event}`}
                      name="template"
                      className="input"
                      defaultValue={a.templateName ? `${a.templateName}|${a.templateLanguage}` : ""}
                      disabled={!connected}
                    >
                      <option value="">— escolha —</option>
                      {settings.templates.map((t) => (
                        <option key={t.id} value={`${t.name}|${t.language}`} disabled={t.status !== "APPROVED"}>
                          {t.name} ({t.language}) {t.status !== "APPROVED" ? `· ${t.status}` : `· ${t.bodyParamCount} variáveis`}
                        </option>
                      ))}
                    </select>
                  </Field>
                  {current?.bodyText && <p className="mb-2 rounded-lg bg-slate-50 p-2 text-xs text-slate-600">{current.bodyText}</p>}
                  {slots > 0 && (
                    <fieldset className="mb-2">
                      <legend className="label">Variáveis do template</legend>
                      <div className="grid grid-cols-2 gap-2">
                        {Array.from({ length: slots }).map((_, i) => (
                          <label key={i} className="text-xs">
                            {`{{${i + 1}}}`}
                            <select name="param" className="input mt-1 py-2" defaultValue={a.bodyParams[i] ?? ""} disabled={!connected}>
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
                      <p className="mt-1 text-xs text-slate-500">Ao trocar de template, salve uma vez para ver as variáveis dele.</p>
                    </fieldset>
                  )}
                  <label className="mb-3 flex items-center gap-3 text-sm">
                    <input type="checkbox" name="enabled" defaultChecked={a.enabled} disabled={!connected} className="h-5 w-5 accent-brand-600" />
                    Enviar automaticamente
                  </label>
                  <SubmitButton size="sm" variant="secondary">
                    Salvar automação
                  </SubmitButton>
                </ActionForm>
              </Card>
            );
          })}
        </div>
        {connected && approved.length === 0 && (
          <p className="mt-2 text-sm text-amber-700">Nenhum template aprovado encontrado na sua conta Meta.</p>
        )}
        <p className="mt-3 text-xs text-slate-500">
          Mensagens automáticas usam somente templates aprovados pela Meta e só vão para clientes que autorizaram. Para mudar o texto de um template,
          edite e reenvie para aprovação no Gerenciador do WhatsApp; a edição local não substitui a aprovação.
        </p>
      </Section>

      <Section title="Histórico de envios automáticos" id="historico">
        {history.length === 0 ? (
          <EmptyState title="Nenhum envio automático ainda." />
        ) : (
          <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white text-sm">
            {history.map((h) => (
              <li key={h.id}>
                <Link href={`/app/atendimentos/${h.appointmentId}#automaticas`} className="flex items-center justify-between gap-2 px-4 py-3">
                  <span>
                    <span className="font-medium">{EVENT_LABEL[h.event]}</span> · {h.customerName}
                    <span className="block text-xs text-slate-500">
                      {fmtDateTime(h.status === "scheduled" ? h.scheduledFor : h.updatedAt, ctx.timezone)}
                      {h.reason && ` · ${h.reason}`}
                      {h.log?.simulated && " · simulador"}
                    </span>
                  </span>
                  <Badge tone={h.log?.status === "failed" || h.status === "failed" ? "red" : h.status === "sent" ? "green" : h.status === "unknown" ? "amber" : "slate"}>
                    {h.log ? DELIVERY_STATUS_LABEL[h.log.status] : JOB_STATUS_LABEL[h.status]}
                  </Badge>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </>
  );
}
