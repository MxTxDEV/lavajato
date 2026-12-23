"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { evolutionConnectAction, evolutionStatusAction } from "@/app/app/actions";
import { Button } from "@/components/ui";

const POLL_MS = 3_000;
/** O WhatsApp troca o QR de tempos em tempos: buscamos um novo antes de vencer. */
const REFRESH_EVERY = 10;
const MAX_POLLS = 60;

export function EvolutionConnect({ reconnect }: { reconnect: boolean }) {
  const router = useRouter();
  const [image, setImage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const waiting = image !== null;

  function generate() {
    setError(null);
    start(async () => {
      const res = await evolutionConnectAction();
      if (!res.ok) return setError(res.error);
      if (res.data?.connected) return router.refresh();
      setImage(res.data?.image ?? null);
    });
  }

  useEffect(() => {
    if (!waiting) return;
    let stopped = false;
    let polls = 0;
    let timer: ReturnType<typeof setTimeout>;
    async function tick() {
      polls++;
      try {
        const status = await evolutionStatusAction();
        if (stopped) return;
        if (status.ok && status.data?.connected) {
          setImage(null);
          router.refresh();
          return;
        }
        if (polls >= MAX_POLLS) {
          setImage(null);
          setError("O QR Code venceu. Gere outro para continuar.");
          return;
        }
        if (polls % REFRESH_EVERY === 0) {
          const next = await evolutionConnectAction();
          if (stopped) return;
          if (next.ok && next.data?.image) setImage(next.data.image);
        }
      } catch {
        // falha de rede passageira: tenta na próxima volta
      }
      if (!stopped) timer = setTimeout(tick, POLL_MS);
    }
    timer = setTimeout(tick, POLL_MS);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [waiting, router]);

  return (
    <div>
      {!image && (
        <Button type="button" onClick={generate} disabled={pending} aria-busy={pending}>
          {pending ? "Gerando…" : reconnect ? "Gerar novo QR Code" : "Conectar com QR Code"}
        </Button>
      )}
      {image && (
        <div className="text-center">
          {/* eslint-disable-next-line @next/next/no-img-element -- imagem gerada na hora (data URL) */}
          <img src={image} alt="QR Code para conectar o WhatsApp" className="mx-auto h-64 w-64 rounded-xl border border-slate-200 bg-white p-2" />
          <p className="mt-3 text-sm text-slate-600" role="status">
            No celular do lava-jato: WhatsApp › Aparelhos conectados › Conectar um aparelho. Aponte para o código e aguarde.
          </p>
        </div>
      )}
      {error && (
        <p role="alert" className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
