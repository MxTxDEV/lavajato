"use client";

import { useState, useSyncExternalStore } from "react";
import { Button, Field, buttonClass } from "@/components/ui";
import { buildWaMeLink } from "@/lib/message-template";
import { normalizePhoneE164 } from "@/lib/phone";

const subscribe = () => () => {};
const getOrigin = () => window.location.origin;
const getServerOrigin = () => "";

export function BookingShare({ slug, name }: { slug: string; name: string }) {
  const origin = useSyncExternalStore(subscribe, getOrigin, getServerOrigin);
  const path = `/agendar/${encodeURIComponent(slug)}`;
  const url = origin ? new URL(path, origin).href : "";
  const [phone, setPhone] = useState("");
  const [draft, setDraft] = useState<string>();
  const [feedback, setFeedback] = useState("");
  const message = (draft ?? `Olá! Quer agendar a lavagem do seu carro na ${name}? Escolha o serviço, o dia e o horário pelo link abaixo. Assim que recebermos o pedido, confirmamos por aqui.`).trim();
  const invitation = message && url ? `${message}\n\n${url}` : "";
  const recipient = normalizePhoneE164(phone);
  const waLink = recipient && invitation ? buildWaMeLink(recipient, invitation) : null;

  async function copy(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      setFeedback(`${label} copiado.`);
    } catch {
      setFeedback("Não foi possível copiar automaticamente. Selecione o texto e copie manualmente.");
    }
  }

  return <div className="space-y-3">
    <Field label="Link para seus clientes" htmlFor="booking-url">
      <input id="booking-url" readOnly className="input" value={url} onFocus={e => e.target.select()} />
    </Field>
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant="secondary" size="sm" disabled={!url} onClick={() => copy(url, "Link")}>Copiar link</Button>
      <a href={path} target="_blank" rel="noopener noreferrer" className={buttonClass("secondary", "sm")}>Abrir agenda do cliente</a>
    </div>
    <Field label="Mensagem de convite" htmlFor="booking-invitation" hint="Edite o texto para esta conversa. O link é incluído automaticamente.">
      <textarea id="booking-invitation" className="input" rows={3} value={draft ?? message} onChange={e => setDraft(e.target.value)} maxLength={700} />
    </Field>
    <details className="text-sm">
      <summary className="cursor-pointer font-semibold">Prévia da mensagem completa</summary>
      <textarea readOnly aria-label="Mensagem completa com o link" className="input mt-2" rows={4} value={invitation} onFocus={e => e.target.select()} />
    </details>
    <Field label="WhatsApp do cliente com DDD" htmlFor="booking-phone" hint="Use para convidar um cliente por vez. Você confirma o envio no WhatsApp.">
      <input id="booking-phone" type="tel" autoComplete="off" className="input" maxLength={30} value={phone} onChange={e => setPhone(e.target.value)} placeholder="(31) 99999-9999" />
    </Field>
    {phone && !recipient && <p className="text-sm text-slate-600">Informe um telefone válido com DDD.</p>}
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant="secondary" size="sm" disabled={!invitation} onClick={() => copy(invitation, "Convite")}>Copiar convite</Button>
      {waLink ? <a href={waLink} target="_blank" rel="noopener noreferrer" className={buttonClass("primary", "sm")}>Abrir no WhatsApp</a> :
        <Button type="button" size="sm" disabled>Abrir no WhatsApp</Button>}
    </div>
    <p role="status" className="text-sm text-slate-600">{feedback}</p>
  </div>;
}
