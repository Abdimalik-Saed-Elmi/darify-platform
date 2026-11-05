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
    error: "border-red-400/30 bg-red-500/10 text-red-100 backdrop-blur-md",
    success: "border-emerald-400/30 bg-emerald-500/10 text-emerald-100 backdrop-blur-md",
    warning: "border-amber-400/30 bg-amber-500/10 text-amber-50 backdrop-blur-md",
    info: "border-orange-400/30 bg-orange-500/10 text-orange-50 backdrop-blur-md",
  };

  return (
    <div
      className={cn(
        "mb-4 rounded-xl border px-3.5 py-3 text-sm leading-relaxed",
        styles[variant],
        className,
      )}
      role="alert"
    >
      {title && <p className="font-semibold text-white">{title}</p>}
      <div className={cn(title && "mt-1 opacity-90")}>{children}</div>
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
      <label htmlFor={id} className="text-sm font-medium text-white/80">
        {label}
      </label>
      <div className="relative">
        {Icon && (
          <Icon className="pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 text-white/35" />
        )}
        {children}
      </div>
    </div>
  );
}

export const authInputClassName =
  "h-11 rounded-xl border-white/15 bg-white/[0.06] text-sm text-white shadow-none backdrop-blur-sm transition-all placeholder:text-white/30 focus-visible:border-orange-400/60 focus-visible:bg-white/[0.1] focus-visible:ring-2 focus-visible:ring-orange-400/20 disabled:bg-white/[0.03] disabled:text-white/40 disabled:opacity-70";

export const authPrimaryButtonClassName =
  "h-11 w-full rounded-xl bg-gradient-to-r from-orange-500 to-orange-600 text-sm font-semibold text-white shadow-lg shadow-orange-500/25 transition-all hover:from-orange-400 hover:to-orange-500 hover:shadow-xl hover:shadow-orange-500/30 disabled:opacity-50 disabled:shadow-none";
