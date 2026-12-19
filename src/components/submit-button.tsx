"use client";

import { useFormStatus } from "react-dom";
import { Button, type Variant } from "./ui";
import type { ReactNode } from "react";

export function SubmitButton({
  children,
  pendingText = "Salvando…",
  variant = "primary",
  size = "md",
  full,
  name,
  value,
  disabled,
}: {
  children: ReactNode;
  pendingText?: string;
  variant?: Variant;
  size?: "md" | "lg" | "sm";
  full?: boolean;
  name?: string;
  value?: string;
  disabled?: boolean;
}) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" variant={variant} size={size} full={full} disabled={pending || disabled} aria-busy={pending} name={name} value={value}>
      {pending ? pendingText : children}
    </Button>
  );
}
