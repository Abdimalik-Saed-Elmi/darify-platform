// Follows: app/dashboard/admin/_components/AdminDashboardView.tsx (catalogue row 4)
// The two charts of the v2 dashboard (docs/ui/DESIGN-SPEC.md, "The two charts"), drawn as markup with no
// chart library, the way the mockup draws them.
//
// Left: money collected per month. The dashboard's only monthly series (incomeLast12Months) is collected
// income, with no billed figure beside it, so this draws collected only and the word "billed" appears
// nowhere, as the spec instructs.
// Right: where the units stand, from counts the dashboard already holds. The centre shows counts, not a
// percentage (the Occupied stat card's percentage is over managed units, the donut is over all units), and
// the green arc is drawn from the very numbers the centre and legend print: occupied over `sum`.
import { FolderOpen } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";

const CARD = "rounded-[10px] border border-[color:var(--line)] bg-white px-4 pt-3.5 pb-3";

function monthLabel(key: string): string {
    const m = /^(\d{4})-(\d{2})$/.exec(key);
    if (!m) return key;
    return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 1)).toLocaleDateString(undefined, {
        month: "short",
        timeZone: "UTC",
    });
}

export function CollectedChart({
    data,
    periodLabel,
    loading,
    formatValue,
}: {
    /** `name` is the API's YYYY-MM month key, oldest first. */
    data: Array<{ name: string; value: number }>;
    periodLabel: string;
    loading?: boolean;
    formatValue: (n: number) => string;
}) {
    const max = Math.max(...data.map((d) => d.value), 0);
    const showLabels = data.length <= 14;
    return (
        <article className={CARD}>
            <div className="mb-1">
                <h3 className="text-[14.5px] leading-tight font-bold text-[color:var(--ink)]">Income collected</h3>
                <p className="mt-px text-[11px] text-[color:var(--ink-3)]">Monthly · {periodLabel}</p>
            </div>
            {loading ? (
                <Skeleton className="mt-3.5 h-[150px] w-full rounded-lg" />
            ) : data.length > 0 ? (
                <div className="mt-3.5 flex h-[124px] items-end gap-1 sm:gap-[11px]">
                    {data.map((d) => (
                        <div
                            key={d.name}
                            className="flex h-full flex-1 flex-col items-center gap-1.5"
                            title={`${monthLabel(d.name)} ${d.name.slice(0, 4)}: ${formatValue(d.value)}`}
                        >
                            <div className="flex w-full flex-1 items-end">
                                <div
                                    className="w-full rounded-t-[4px] rounded-b-[2px] bg-[var(--company-primary-text)]"
                                    style={{ height: `${max > 0 ? Math.max((d.value / max) * 100, d.value > 0 ? 3 : 0) : 0}%` }}
                                />
                            </div>
                            {showLabels ? (
                                <span className="text-[9.5px] font-[650] tracking-[0.04em] text-[color:var(--ink-3)]">
                                    {monthLabel(d.name)}
                                </span>
                            ) : null}
                        </div>
                    ))}
                </div>
            ) : (
                <div className="flex h-[150px] flex-col items-center justify-center text-sm text-slate-500">
                    <FolderOpen className="mb-2 h-10 w-10 text-slate-300" />
                    No income data for this period
                </div>
            )}
        </article>
    );
}

const DONUT_RADIUS = 52;
const DONUT_CIRCUMFERENCE = 2 * Math.PI * DONUT_RADIUS;

export function UnitsDonut({
    totalUnits,
    occupiedUnits,
    vacantUnits,
    loading,
}: {
    totalUnits: number;
    occupiedUnits: number;
    vacantUnits: number;
    loading?: boolean;
}) {
    // Units that are neither let nor available: owned but not in property management. A residual,
    // because the dashboard payload carries no count for them.
    const notManaged = Math.max(totalUnits - occupiedUnits - vacantUnits, 0);
    const slices = [
        { name: "Occupied", value: occupiedUnits, color: "var(--meaning-occupied)" },
        { name: "Vacant, available to let", value: vacantUnits, color: "var(--chart-vacant-to-let)" },
        { name: "Not in property management", value: notManaged, color: "#CBD6E0" },
    ];
    const sum = slices.reduce((a, s) => a + s.value, 0);
    let offset = 0;

    return (
        <article className={CARD}>
            <div className="mb-1">
                <h3 className="text-[14.5px] leading-tight font-bold text-[color:var(--ink)]">Where the units stand</h3>
                <p className="mt-px text-[11px] text-[color:var(--ink-3)]">All {totalUnits} units</p>
            </div>
            {loading ? (
                <Skeleton className="mt-3.5 h-[260px] w-full rounded-lg" />
            ) : sum > 0 ? (
                <>
                    <div className="relative mx-auto mt-3.5 mb-0.5 h-[150px] w-[150px]">
                        <svg width="150" height="150" viewBox="0 0 150 150" aria-hidden="true">
                            <circle cx="75" cy="75" r={DONUT_RADIUS} fill="none" stroke="#EFF3F7" strokeWidth="20" />
                            {slices
                                .filter((s) => s.value > 0)
                                .map((s) => {
                                    const len = (s.value / sum) * DONUT_CIRCUMFERENCE;
                                    const el = (
                                        <circle
                                            key={s.name}
                                            cx="75"
                                            cy="75"
                                            r={DONUT_RADIUS}
                                            fill="none"
                                            stroke={s.color}
                                            strokeWidth="20"
                                            strokeDasharray={`${len} ${DONUT_CIRCUMFERENCE - len}`}
                                            strokeDashoffset={-offset}
                                            transform="rotate(-90 75 75)"
                                        />
                                    );
                                    offset += len;
                                    return el;
                                })}
                        </svg>
                        <div className="absolute inset-0 flex flex-col items-center justify-center">
                            <b className="text-[28px] leading-none font-bold tracking-tight text-[color:var(--ink)] tabular-nums">
                                {occupiedUnits}
                            </b>
                            <span className="mt-[3px] text-[9.5px] font-bold tracking-[0.14em] text-[color:var(--ink-3)] uppercase">
                                of {sum} units
                            </span>
                        </div>
                    </div>
                    <div className="mt-2.5 flex flex-col gap-[7px]">
                        {slices.map((s) => (
                            <div key={s.name} className="flex items-center gap-2 text-[11.5px]">
                                <em
                                    className="block h-[9px] w-[9px] shrink-0 rounded-[2.5px]"
                                    style={{ background: s.color }}
                                />
                                <span className="font-semibold text-[color:var(--ink-2)]">{s.name}</span>
                                <span className="ml-auto font-bold text-[color:var(--ink)] tabular-nums">{s.value}</span>
                            </div>
                        ))}
                    </div>
                    {notManaged > 0 ? (
                        <p className="mt-2.5 border-t border-[color:var(--line-soft)] pt-[9px] text-[10.5px] leading-normal text-[color:var(--ink-3)]">
                            The grey units are owned but not managed by the company, so they are neither let nor
                            available.
                        </p>
                    ) : null}
                </>
            ) : (
                <div className="flex h-[260px] flex-col items-center justify-center text-sm text-slate-500">
                    <FolderOpen className="mb-2 h-10 w-10 text-slate-300" />
                    No units registered yet
                </div>
            )}
        </article>
    );
}
