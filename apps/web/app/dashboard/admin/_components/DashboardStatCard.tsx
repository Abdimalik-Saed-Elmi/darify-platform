// Follows: app/dashboard/admin/_components/AdminDashboardView.tsx (catalogue row 4)
// The white stat card of the v2 dashboard (docs/ui/DESIGN-SPEC.md, "Stat cards"): a coloured icon chip,
// label, 26px figure and one line of context. The ring is drawn only on the Occupied card.
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export type ChipTone = "brand" | "good" | "grey" | "amber";

/** Colour lives in the icon chip only; the card itself stays white. */
export const CHIP_TONE_CLASS: Record<ChipTone, string> = {
    brand: "bg-[var(--company-primary-tint)] text-[color:var(--company-primary-text)]",
    good: "bg-[color:var(--good-bg)] text-[color:var(--good)]",
    grey: "bg-[#EFF2F5] text-[#64798C]",
    amber: "bg-[color:var(--warn-bg)] text-[color:var(--warn)]",
};

type Props = {
    label: string;
    value: string | number;
    /** One line of context. Never omitted: it is what makes the number mean something. */
    context: React.ReactNode;
    icon: React.ElementType;
    tone: ChipTone;
    loading?: boolean;
    /** 0 to 100. Pass only for a figure that is a proportion (Occupied). */
    ringPercent?: number;
};

const RING_RADIUS = 18;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function Ring({ percent }: { percent: number }) {
    const clamped = Math.min(Math.max(percent, 0), 100);
    return (
        <div className="relative ml-auto h-[46px] w-[46px] shrink-0">
            <svg width="46" height="46" viewBox="0 0 46 46" aria-hidden="true">
                <circle cx="23" cy="23" r={RING_RADIUS} fill="none" stroke="#E7EDF3" strokeWidth="5" />
                <circle
                    cx="23"
                    cy="23"
                    r={RING_RADIUS}
                    fill="none"
                    stroke="var(--meaning-occupied)"
                    strokeWidth="5"
                    strokeLinecap="round"
                    strokeDasharray={RING_CIRCUMFERENCE}
                    strokeDashoffset={RING_CIRCUMFERENCE * (1 - clamped / 100)}
                    transform="rotate(-90 23 23)"
                />
            </svg>
            <div className="absolute inset-0 flex items-center justify-center text-[11px] font-bold text-[color:var(--meaning-occupied)] tabular-nums">
                {clamped.toFixed(0)}%
            </div>
        </div>
    );
}

export function DashboardStatCard({
    label,
    value,
    context,
    icon: Icon,
    tone,
    loading,
    ringPercent,
}: Props) {
    return (
        <article className="relative flex items-start gap-[11px] overflow-hidden rounded-[10px] border border-[color:var(--line)] bg-white px-3.5 py-[13px]">
            <div
                className={cn(
                    "flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px]",
                    CHIP_TONE_CLASS[tone],
                )}
            >
                <Icon className="h-4 w-4" />
            </div>
            <div className="min-w-0">
                <p className="text-[10px] font-bold tracking-[0.12em] text-[color:var(--ink-3)] uppercase">
                    {label}
                </p>
                <div className="mt-0.5 mb-px">
                    {loading ? (
                        <Skeleton className="h-[29px] w-16 rounded-md" />
                    ) : (
                        <span className="text-[26px] leading-[1.12] font-bold tracking-tight text-[color:var(--ink)] tabular-nums">
                            {value}
                        </span>
                    )}
                </div>
                <p className="text-[11px] text-[color:var(--ink-3)]">{context}</p>
            </div>
            {ringPercent !== undefined && !loading ? <Ring percent={ringPercent} /> : null}
        </article>
    );
}
