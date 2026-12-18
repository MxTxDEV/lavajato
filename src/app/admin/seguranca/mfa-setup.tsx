"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import QRCode from "qrcode";
import { authClient } from "@/server/auth/client";
import { Button, Notice } from "@/components/ui";

export function MfaSetup({ enabled }: { enabled: boolean }) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [qr, setQr] = useState<string | null>(null);
  const [secretUri, setSecretUri] = useState<string | null>(null);
  const [backup, setBackup] = useState<string[]>([]);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  if (enabled && !qr) {
    return (
      <div className="space-y-3">
        <Notice tone="success">A verificação em duas etapas está ativa.</Notice>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!window.confirm("Desativar a verificação em duas etapas?")) return;
            setPending(true);
            const { error } = await authClient.twoFactor.disable({ password });
            setPending(false);
            if (error) return setError("Senha incorreta ou erro ao desativar.");
            router.refresh();
          }}
          className="space-y-2"
        >
          <label htmlFor="pw-off" className="label">
            Senha (para desativar)
          </label>
          <input id="pw-off" type="password" className="input" required value={password} onChange={(e) => setPassword(e.target.value)} />
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          <Button variant="secondary" disabled={pending}>
            Desativar 2FA
          </Button>
        </form>
      </div>
    );
  }

  if (!qr) {
    return (
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setPending(true);
          setError(null);
          const { data, error } = await authClient.twoFactor.enable({ password });
          setPending(false);
          if (error || !data || !("totpURI" in data)) return setError("Senha incorreta.");
          setSecretUri(data.totpURI);
          setBackup(data.backupCodes ?? []);
          setQr(await QRCode.toDataURL(data.totpURI, { margin: 1, width: 220 }));
        }}
      >
        <label htmlFor="pw" className="label">
          Confirme sua senha
        </label>
        <input id="pw" type="password" className="input" required value={password} onChange={(e) => setPassword(e.target.value)} />
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <Button disabled={pending}>{pending ? "Gerando…" : "Configurar app autenticador"}</Button>
      </form>
    );
  }

  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setPending(true);
        setError(null);
        const { error } = await authClient.twoFactor.verifyTotp({ code: code.replace(/\s/g, "") });
        setPending(false);
        if (error) return setError("Código inválido. Tente de novo.");
        router.refresh();
        setQr(null);
      }}
    >
      <p className="text-sm">1. Escaneie no app autenticador (Google Authenticator, 1Password, Authy…).</p>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={qr} alt="QR Code para configurar o autenticador" width={220} height={220} className="rounded-lg border" />
      <details className="text-xs text-slate-500">
        <summary>Não consegue escanear?</summary>
        <p className="mt-1 break-all font-mono">{secretUri}</p>
      </details>
      {backup.length > 0 && (
        <div className="rounded-xl bg-slate-50 p-3 text-sm">
          <p className="font-medium">Códigos de recuperação (guarde em local seguro):</p>
          <p className="mt-1 font-mono text-xs">{backup.join("  ")}</p>
        </div>
      )}
      <label htmlFor="totp" className="label">
        2. Digite o código de 6 dígitos
      </label>
      <input id="totp" className="input text-center text-xl tracking-[0.4em]" inputMode="numeric" autoComplete="one-time-code" required value={code} onChange={(e) => setCode(e.target.value)} />
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <Button disabled={pending}>{pending ? "Verificando…" : "Ativar"}</Button>
    </form>
  );
}
