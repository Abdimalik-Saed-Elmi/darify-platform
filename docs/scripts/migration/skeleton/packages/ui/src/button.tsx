import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "./cn.js";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** `company` uses the client's palette; `platform` uses Darify's brand and belongs only on
   *  platform surfaces. There is deliberately no `meaning` variant: a meaning colour states a
   *  fact about data and a button is not data. */
  variant?: "company" | "platform" | "ghost";
  children?: ReactNode;
}

const VARIANTS: Record<NonNullable<ButtonProps["variant"]>, string> = {
  company: "bg-[var(--company-primary)] text-white hover:opacity-90",
  platform: "bg-[var(--brand-primary)] text-white hover:opacity-90",
  ghost: "bg-transparent text-[var(--company-primary)] hover:bg-black/5",
};

/** The first resident of @sukaan/ui. P6 moves the rest of apps/web's components in beside it. */
export function Button({ variant = "company", className, type = "button", ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      className={cn(
        "inline-flex min-h-11 items-center justify-center rounded-md px-4 text-sm font-medium",
        "disabled:pointer-events-none disabled:opacity-50",
        VARIANTS[variant],
        className,
      )}
      {...rest}
    />
  );
}
