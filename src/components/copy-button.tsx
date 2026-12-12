"use client";

import { useState } from "react";
import { Button } from "./ui";

export function CopyButton({ text, label = "Copiar link" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 2000);
        } catch {
          window.prompt("Copie o link:", text);
        }
      }}
    >
      <span aria-live="polite">{done ? "Copiado!" : label}</span>
    </Button>
  );
}
