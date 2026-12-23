import type { Metadata } from "next";
import Link from "next/link";
import { requireTenantPage } from "@/server/session";
import { getWhatsAppSettings, listManualTemplates, messageHistory } from "@/server/services/whatsapp";
import { refreshEvolution } from "@/server/services/evolution";
import { providerMode } from "@/server/whatsapp";
import { evolutionInstance } from "@/server/whatsapp/evolution-client";
import { ActionForm } from "@/components/action-form";
import { SubmitButton } from "@/components/submit-button";
import { OwnerOnly } from "@/components/owner-only";
import { Badge, Button, Card, EmptyState, Field, Notice, PageHeader, Section } from "@/components/ui";
import {
  automationAction,
  credentialsAction,
  disconnectAction,
  evolutionAutomationsAction,
  evolutionDisconnectAction,
  manualTemplateAction,
  reminderLeadAction,
  syncTemplatesAction,
  verifyAction,
} from "@/app/app/actions";
import { DELIVERY_STATUS_LABEL, EVENT_LABEL, JOB_STATUS_LABEL, type MessageEvent } from "@/lib/labels";
import { formatPhoneBR } from "@/lib/phone";
import { fmtDateTime } from "@/lib/time";
import { TemplateEditor } from "./template-editor";
import { AutomationForm } from "./automation-form";
import { EvolutionConnect } from "./evolution-connect";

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
  const evolution = providerMode() === "evolution";
  if (evolution) await refreshEvolution(ctx);
  const [settings, manual, history] = await Promise.all([getWhatsAppSettings(ctx), listManualTemplates(ctx), messageHistory(ctx, 50)]);
  // Credenciais salvas para a Meta não contam como conexão da Evolution.
  const cfg = evolution && settings.config?.phoneNumberId !== evolutionInstance(ctx.companyId) ? null : settings.config;
  const status = STATUS_TEXT[cfg?.status ?? "not_configured"];
  const approved = settings.templates.filter((t) => t.status === "APPROVED");
  const connected = cfg?.status === "connected";

  const reminderLead = (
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
  );

  return (
    <>
      <PageHeader
        title="WhatsApp"
        subtitle={
          evolution
            ? "Conecte o número do lava-jato e avise os clientes automaticamente."
            : "Manual funciona sempre. Automático é opcional e usa a API oficial da Meta."
        }
      />

      {evolution && (
        <>
          <Section title="Conexão" id="integracao">
            <Card>
              <div className="mb-3 flex flex-wrap items-center gap-2">
                <Badge tone={status[1]}>{cfg?.status === "pending" ? "Aguardando leitura do QR Code" : status[0]}</Badge>
                {connected && cfg?.displayPhoneNumber && <strong className="text-sm">{formatPhoneBR(cfg.displayPhoneNumber)}</strong>}
              </div>
              {cfg?.lastError && (
                <div className="mb-3">
                  <Notice tone="error">{cfg.lastError}</Notice>
                </div>
              )}
              {connected ? (
                <ActionForm
                  action={evolutionDisconnectAction}
                  confirm="Desconectar? As mensagens automáticas serão desligadas e os envios pendentes, cancelados."
                >
                  <Button variant="ghost">Desconectar</Button>
                </ActionForm>
              ) : (
                <EvolutionConnect reconnect={cfg?.status === "error"} />
              )}
            </Card>
          </Section>

          <Section title="Mensagens automáticas" id="automacoes">
            {reminderLead}
            <Card>
              <ActionForm action={evolutionAutomationsAction}>
                <div className="mb-3 divide-y divide-slate-100">
                  {settings.automations.map((a) => (
                    <label key={a.event} className="flex min-h-12 items-center gap-3 text-sm">
                      <input
                        type="checkbox"
                        name="event"
                        value={a.event}
                        defaultChecked={a.enabled}
                        disabled={!connected && !a.enabled}
                        className="h-5 w-5 accent-brand-600"
                      />
                      {EVENT_LABEL[a.event as MessageEvent]}
                    </label>
                  ))}
                </div>
                <SubmitButton>Salvar mensagens automáticas</SubmitButton>
              </ActionForm>
              <p className="mt-3 text-xs text-slate-500">
                {!connected && "Conecte o WhatsApp para ligar. "}
                Vale para agendamentos feitos depois de ligar. Só recebe o cliente com autorização marcada no cadastro.
              </p>
            </Card>
          </Section>
        </>
      )}

      <Section title={evolution ? "Textos das mensagens" : "Mensagens manuais (Abrir WhatsApp)"} id="manual">
        <p className="mb-3 text-sm text-slate-600">
          {evolution
            ? "Usados nos envios automáticos e no botão “Abrir WhatsApp” do atendimento."
            : "Usadas no botão “Abrir WhatsApp”: o app abre a conversa com o texto pronto e você revisa antes de enviar."}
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

      {!evolution && (
        <>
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
            {reminderLead}
            <div className="space-y-3">
              {settings.automations.map((a) => (
                <Card key={a.event}>
                  <AutomationForm
                    title={EVENT_LABEL[a.event as MessageEvent]}
                    eventId={a.event}
                    enabled={a.enabled}
                    current={a.templateName ? `${a.templateName}|${a.templateLanguage}` : ""}
                    params={a.bodyParams}
                    templates={settings.templates.map((t) => ({
                      id: t.id,
                      name: t.name,
                      language: t.language,
                      status: t.status,
                      bodyParamCount: t.bodyParamCount,
                      bodyText: t.bodyText,
                    }))}
                    connected={connected}
                    action={automationAction.bind(null, a.event as MessageEvent)}
                  />
                </Card>
              ))}
            </div>
            {connected && approved.length === 0 && (
              <p className="mt-2 text-sm text-amber-700">Nenhum template aprovado encontrado na sua conta Meta.</p>
            )}
            <p className="mt-3 text-xs text-slate-500">
              Mensagens automáticas usam somente templates aprovados pela Meta e só vão para clientes que autorizaram. Para mudar o texto de um template,
              edite e reenvie para aprovação no Gerenciador do WhatsApp; a edição local não substitui a aprovação.
            </p>
          </Section>
        </>
      )}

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
