import { cn } from "@/lib/utils";

type Props = {
  children: React.ReactNode;
  className?: string;
  maxWidth?: "max-w-3xl" | "max-w-5xl" | "max-w-7xl";
};

export function TenantPageShell({
  children,
  className,
  maxWidth = "max-w-7xl",
}: Props) {
  return (
    <main
      className={cn("min-h-screen bg-slate-50 p-4 md:p-6 lg:p-8", className)}
    >
      <div className={cn("mx-auto", maxWidth)}>{children}</div>
    </main>
  );
}
