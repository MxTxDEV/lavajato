"use client";

import { Button } from "@/components/ui";

export default function AppError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-6 text-center">
      <p className="font-semibold text-red-800">Não foi possível carregar esta tela.</p>
      <p className="mt-1 text-sm text-red-700">Verifique a conexão e tente novamente.</p>
      <Button className="mt-4" variant="secondary" onClick={reset}>
        Tentar de novo
      </Button>
    </div>
  );
}
