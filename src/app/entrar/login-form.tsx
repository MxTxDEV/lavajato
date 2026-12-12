"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { authClient } from "@/server/auth/client";
import { Button } from "@/components/ui";

const ERRORS: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "E-mail ou senha incorretos.",
  INVALID_CODE: "Código inválido. Confira o app autenticador.",
  INVALID_TWO_FACTOR_COOKIE: "A verificação expirou. Entre novamente.",
  TOO_MANY_ATTEMPTS: "Muitas tentativas. Aguarde alguns minutos.",
};

function errMsg(e: { code?: string; message?: string; status?: number } | null | undefined) {
  if (!e) return "Não foi possível entrar.";
  if (e.status === 429) return ERRORS.TOO_MANY_ATTEMPTS;
  return (e.code && ERRORS[e.code]) || "Não foi possível entrar. Tente novamente.";
}

export function LoginForm({ admin = false, demoAccounts = [] }: { admin?: boolean; demoAccounts?: { label: string; email: string; password: string }[] }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"password" | "totp">("password");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submitPassword(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    const { data, error } = await authClient.signIn.email({ email, password });
    setPending(false);
    if (error) return setError(errMsg(error));
    if (data && "twoFactorRedirect" in data && data.twoFactorRedirect) {
      setStep("totp");
      return;
    }
    router.replace("/");
    router.refresh();
  }

  async function submitCode(e: React.FormEvent) {
    e.preventDefault();
    setPending(true);
    setError(null);
    const { error } = await authClient.twoFactor.verifyTotp({ code: code.replace(/\s/g, "") });
    setPending(false);
    if (error) return setError(errMsg(error));
    router.replace("/");
    router.refresh();
  }

  if (step === "totp") {
    return (
      <form onSubmit={submitCode} className="space-y-4">
        <p className="text-sm text-slate-600">Digite o código de 6 dígitos do seu app autenticador.</p>
        <div>
          <label htmlFor="code" className="label">
            Código de verificação
          </label>
          <input
            id="code"
            className="input text-center text-2xl tracking-[0.4em]"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9 ]{6,7}"
            maxLength={7}
            required
            autoFocus
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        </div>
        {error && (
          <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </p>
        )}
        <Button type="submit" full size="lg" disabled={pending}>
          {pending ? "Verificando…" : "Verificar"}
        </Button>
      </form>
    );
  }

  return (
    <form onSubmit={submitPassword} className="space-y-4">
      <div>
        <label htmlFor="email" className="label">
          E-mail
        </label>
        <input id="email" type="email" className="input" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </div>
      <div>
        <label htmlFor="password" className="label">
          Senha
        </label>
        <input
          id="password"
          type="password"
          className="input"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </div>
      {error && (
        <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </p>
      )}
      <Button type="submit" full size="lg" disabled={pending}>
        {pending ? "Entrando…" : admin ? "Entrar no painel" : "Entrar"}
      </Button>
      {demoAccounts.length > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm">
          <p className="mb-2 font-semibold text-amber-900">Modo demonstração (desativado em produção)</p>
          <div className="flex flex-wrap gap-2">
            {demoAccounts.map((a) => (
              <Button
                key={a.email}
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => {
                  setEmail(a.email);
                  setPassword(a.password);
                }}
              >
                {a.label}
              </Button>
            ))}
          </div>
        </div>
      )}
    </form>
  );
}
