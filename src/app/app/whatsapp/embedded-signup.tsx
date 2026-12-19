"use client";

import Script from "next/script";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui";
import { parseWhatsAppEmbeddedEvent } from "@/lib/whatsapp-embedded-event";
import { connectBusinessWhatsApp } from "./connect-actions";

type FacebookSdk = {
  init: (config: { appId: string; version: string; cookie: boolean; xfbml: boolean }) => void;
  login: (
    callback: (response: { authResponse?: { code?: string } }) => void,
    options: { config_id: string; response_type: "code"; override_default_response_type: boolean; extras: { version: "v5" } },
  ) => void;
};
type Ids = { wabaId: string; phoneNumberId?: string };
type Attempt = { code?: string; ids?: Ids; saving?: boolean; timeout?: number };

export function EmbeddedSignup({ appId, configId, graphVersion, companyId }: {
  appId: string; configId: string; graphVersion: string; companyId: string;
}) {
  const router = useRouter();
  const sdk = useRef<FacebookSdk | null>(null);
  const attempt = useRef<Attempt | null>(null);
  const [ready, setReady] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const advanceRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const close = (message: string | null) => {
      window.clearTimeout(attempt.current?.timeout);
      attempt.current = null;
      setPending(false);
      setError(message);
    };
    const advance = () => {
      const state = attempt.current;
      if (!state?.code || !state.ids || state.saving) return;
      state.saving = true;
      window.clearTimeout(state.timeout);
      void connectBusinessWhatsApp(companyId, { code: state.code, ...state.ids })
        .then((r) => {
          if (attempt.current !== state) return;
          close(r.ok ? null : r.error);
          if (r.ok) {
            // Não mostre conectado antes do servidor revalidar e atualizar a tela.
            setReady(false);
            router.refresh();
          }
        })
        .catch(() => {
          if (attempt.current === state) close("Não foi possível confirmar a conexão. Recarregue a página e confira o status.");
        });
    };
    advanceRef.current = advance;
    const onMessage = (ev: MessageEvent) => {
      const state = attempt.current;
      if (!state || state.saving) return;
      const result = parseWhatsAppEmbeddedEvent(ev.origin, ev.data);
      if (!result) return;
      if (result.status === "cancelled") close("A conexão foi cancelada ou não pôde ser concluída na Meta.");
      else if (result.status === "unsupported") close("Escolha a opção de conectar um número que já está no WhatsApp Business.");
      else {
        state.ids = { wabaId: result.wabaId, phoneNumberId: result.phoneNumberId };
        advance();
      }
    };
    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("message", onMessage);
      window.clearTimeout(attempt.current?.timeout);
      attempt.current = null;
      advanceRef.current = null;
    };
  }, [companyId, router]);

  function launch() {
    if (!sdk.current || !ready || attempt.current) return;
    setError(null);
    setPending(true);
    const state: Attempt = {};
    attempt.current = state;
    const fail = (message: string) => {
      if (attempt.current !== state || state.saving) return;
      window.clearTimeout(state.timeout);
      attempt.current = null;
      setPending(false);
      setError(message);
    };
    state.timeout = window.setTimeout(() => fail("A autorização expirou. Feche a janela da Meta e tente novamente."), 5 * 60 * 1000);
    try {
      sdk.current.login((response) => {
        if (attempt.current !== state) return;
        if (!response.authResponse?.code) {
          fail("A Meta não autorizou a conexão.");
          return;
        }
        state.code = response.authResponse.code;
        advanceRef.current?.();
      }, {
        config_id: configId,
        response_type: "code",
        override_default_response_type: true,
        extras: { version: "v5" },
      });
    } catch {
      fail("Não foi possível abrir a janela da Meta. Confira se o navegador permite pop-ups.");
    }
  }

  return (
    <div className="space-y-3">
      {enabled && <Script
        src="https://connect.facebook.net/pt_BR/sdk.js"
        strategy="afterInteractive"
        onReady={() => {
          const fb = (window as Window & { FB?: FacebookSdk }).FB;
          if (!fb) {
            setError("Não foi possível iniciar a conexão com a Meta.");
            return;
          }
          try {
            fb.init({ appId, version: graphVersion, cookie: true, xfbml: false });
            sdk.current = fb;
            setReady(true);
          } catch {
            setError("Não foi possível iniciar a conexão com a Meta.");
          }
        }}
        onError={() => setError("O navegador não conseguiu carregar a conexão da Meta.")}
      />}
      <p className="text-sm text-slate-600">Na janela da Meta, escolha seu número que já usa o WhatsApp Business. Siga a verificação no celular: a Meta pode pedir um código no próprio WhatsApp Business ou apresentar um QR Code. Nenhuma mensagem é enviada ao conectar.</p>
      {!enabled
        ? <Button type="button" variant="secondary" onClick={() => setEnabled(true)}>Preparar conexão com a Meta</Button>
        : <Button type="button" onClick={launch} disabled={!ready || pending}>{pending ? "Aguardando a Meta…" : ready ? "Conectar WhatsApp Business" : "Carregando conexão…"}</Button>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    </div>
  );
}
