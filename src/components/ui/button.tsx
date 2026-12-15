"use client";

import type { ComponentPropsWithoutRef, ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { cn } from "@/lib/utils";

type ButtonVariant = "primary" | "secondary" | "ghost";

const variants: Record<ButtonVariant, string> = {
  primary: "bg-primary text-primary-foreground hover:bg-primary/90",
  secondary: "border border-border bg-card text-foreground hover:bg-muted",
  ghost: "text-muted-foreground hover:bg-muted hover:text-foreground",
};

export function Button({
  children,
  className,
  disabled,
  pendingLabel = "Working…",
  type,
  variant = "primary",
  ...props
}: ComponentPropsWithoutRef<"button"> & {
  pendingLabel?: ReactNode;
  variant?: ButtonVariant;
}) {
  const { pending } = useFormStatus();
  const isSubmitting = type === "submit" && pending;

  return (
    <button
      aria-busy={isSubmitting || undefined}
      className={cn(
        "inline-flex h-10 items-center justify-center rounded-md px-4 text-sm font-medium transition-colors disabled:pointer-events-none disabled:opacity-50",
        variants[variant],
        className,
      )}
      disabled={disabled || isSubmitting}
      type={type}
      {...props}
    >
      {isSubmitting ? pendingLabel : children}
    </button>
  );
}
