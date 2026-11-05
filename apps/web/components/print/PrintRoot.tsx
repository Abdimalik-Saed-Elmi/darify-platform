"use client";

import { cn } from "@/lib/utils";

type Props = {
  children: React.ReactNode;
  className?: string;
};

/** Wraps content that should be the only thing visible when printing. */
export function PrintRoot({ children, className }: Props) {
  return (
    <div data-print-root className={cn("hidden print:block", className)}>
      {children}
    </div>
  );
}
