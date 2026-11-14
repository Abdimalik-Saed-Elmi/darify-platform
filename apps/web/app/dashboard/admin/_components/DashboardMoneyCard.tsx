// Follows: app/dashboard/admin/_components/AdminDashboardView.tsx (catalogue row 4)
// The money card of the v2 dashboard (docs/ui/DESIGN-SPEC.md, "Money cards"): icon chip beside the label,
// 23px figure, a footer line, and an optional twelve-bar sparkline. The sparkline is drawn only when the
// caller passes a real series; a card with no series simply has none.
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { CHIP_TONE_CLASS, type ChipTone } from "./DashboardStatCard";

type Props = {
    label: string;
    value: string;
    footer: React.ReactNode;
    icon: React.ElementType;
    tone: ChipTone;
    loading?: boolean;
    /** Real per-month values, oldest first. Omit when no endpoint returns one for this figure. */
    series?: number[];
};

function Sparkline({ series }: { series: number[] }) {
    const max = Math.max(...series, 0);
    return (
        <div className="mt-2.5 flex h-[34px] items-end gap-[3.5px]" aria-hidden="true">
            {series.map((v, i) => (
                <i
                    key={i}
                    className={cn(
                        "min-h-[3px] flex-1 rounded-t-[2px] rounded-b-[1px]",
                        i === series.length - 1 ? "bg-[var(--navy)]" : "bg-[var(--spark-empty)]",
                    )}
                    style={{ height: `${max > 0 ? Math.max((v / max) * 100, 4) : 4}%` }}
                />
            ))}
        </div>
    );
}

export function DashboardMoneyCard({
    label,
    value,
    footer,
    icon: Icon,
    tone,
    loading,
    series,
}: Props) {
    return (
        <article className="rounded-[10px] border border-[color:var(--line)] bg-white px-3.5 py-[13px]">
            <div className="flex items-center gap-[9px]">
                <div
                    className={cn(
                        "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg",
                        CHIP_TONE_CLASS[tone],
                    )}
                >
                    <Icon className="h-3.5 w-3.5" />
                </div>
                <p className="text-[10px] font-bold tracking-[0.12em] text-[color:var(--ink-3)] uppercase">
                    {label}
                </p>
            </div>
            <div className="mt-[7px] mb-[3px]">
                {loading ? (
                    <Skeleton className="h-7 w-28 rounded-md" />
                ) : (
                    <span className="text-[23px] leading-[1.2] font-bold tracking-tight text-[color:var(--ink)] tabular-nums">
                        {value}
                    </span>
                )}
            </div>
            <p className="flex items-center gap-[7px] text-[11px] text-[color:var(--ink-3)]">{footer}</p>
            {series && series.length > 1 && !loading ? <Sparkline series={series} /> : null}
        </article>
    );
}
