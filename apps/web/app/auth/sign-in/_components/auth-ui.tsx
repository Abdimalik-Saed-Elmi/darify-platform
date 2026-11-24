import { cn } from "@/lib/utils";
import type { LucideIcon } from "lucide-react";

export function AuthAlert({
  variant = "error",
  title,
  children,
  className,
}: {
  variant?: "error" | "success" | "warning" | "info";
  title?: string;
  children: React.ReactNode;
  className?: string;
}) {
  const styles = {
    error: "border-[color:var(--bad)]/30 bg-[var(--bad-bg)]",
    success: "border-[color:var(--good)]/30 bg-[var(--good-bg)]",
    warning: "border-[color:var(--warn)]/30 bg-[var(--warn-bg)]",
    info: "border-[color:var(--line)] bg-[var(--bg)]",
  };

  return (
    <div
      className={cn(
        "mb-4 rounded-lg border px-3.5 py-3 text-sm leading-relaxed text-[color:var(--ink-2)]",
        styles[variant],
        className,
      )}
      role="alert"
    >
      {title && <p className="font-semibold text-[color:var(--ink)]">{title}</p>}
      <div className={cn(title && "mt-1")}>{children}</div>
    </div>
  );
}

export function AuthField({
  id,
  label,
  icon: Icon,
  children,
  className,
}: {
  id: string;
  label: string;
  icon?: LucideIcon;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("space-y-2", className)}>
      <label htmlFor={id} className="text-sm font-medium text-[color:var(--ink-2)]">
        {label}
      </label>
      <div className="relative">
        {Icon && (
          <Icon className="pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 text-[color:var(--ink-3)]" />
        )}
        {children}
      </div>
    </div>
  );
}

export const authInputClassName =
  "h-11 w-full rounded-lg border border-[color:var(--line)] bg-[var(--bg)] px-3 text-sm text-[color:var(--ink)] shadow-none outline-none transition-all placeholder:text-[color:var(--ink-3)] focus-visible:border-primary focus-visible:ring-[3px] focus-visible:ring-primary/35 disabled:opacity-70";

export const authPrimaryButtonClassName =
  "h-11 w-full rounded-lg bg-primary text-sm font-semibold text-primary-foreground shadow-md shadow-primary/25 transition-all hover:bg-primary/90 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50 disabled:shadow-none";
