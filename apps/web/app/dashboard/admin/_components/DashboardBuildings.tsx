// Follows: app/dashboard/admin/_components/AdminDashboardView.tsx (catalogue row 4)
// The building cards of the v2 dashboard (docs/ui/DESIGN-SPEC.md, "Building cards").
// The three illustrations are markup lifted unchanged from docs/ui/dashboard-mockup.html; only the SVG
// ids are made unique per instance (useId) so two cards on one page cannot collide.
//
// The rule this file exists to keep: a building WITH a photograph shows the photograph and a camera chip;
// a building WITHOUT one shows the illustrated empty state and a struck-through camera chip. Never both.
// Nothing meaningful may sit above y=36 in an artwork viewBox: preserveAspectRatio="xMidYMax slice"
// crops about 24px off the top of a 152px panel.
"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { ChevronRight, FolderOpen, MapPin, Building2 } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/** One row of `buildingsOverview` in GET /api/v1/admin/dashboard. */
export type BuildingOverviewRow = {
    id: string;
    name: string;
    unitCount: number;
    maintenanceCount: number;
    occupiedCount: number;
    occupancyRate: number;
};

/** The fields of GET /api/v1/admin/buildings (the read the dashboard already makes) the card uses. */
export type BuildingProfile = {
    id: string;
    name: string;
    address?: string | null;
    streetAddress?: string | null;
    city?: string | null;
    location?: string | null;
    floors?: number | null;
    imageUrl?: string | null;
    isActive?: boolean;
};

type ArtProps = { uid: string };

/** A five-floor block with balconies. Lifted from the mockup. */
function BlockArt({ uid }: ArtProps) {
    const sky = `${uid}sky`;
    const fac = `${uid}fac`;
    return (
        <svg
            aria-hidden="true"
            className="absolute inset-0 h-full w-full"
            viewBox="0 0 320 152"
            preserveAspectRatio="xMidYMax slice"
        >
            <defs>
                <linearGradient id={sky} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stopColor="#9FD2F2" />
                    <stop offset=".55" stopColor="#CDE7F7" />
                    <stop offset="1" stopColor="#F3E9D8" />
                </linearGradient>
                <linearGradient id={fac} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stopColor="#FFFFFF" />
                    <stop offset="1" stopColor="#E6EDF3" />
                </linearGradient>
            </defs>
            <rect width="320" height="152" fill={`url(#${sky})`} />
            <circle cx="246" cy="62" r="26" fill="#F7D79A" fillOpacity=".4" />
            <circle cx="246" cy="62" r="13" fill="#F2B63F" />
            <g fill="#A8C9E2" fillOpacity=".7">
                <rect x="-6" y="72" width="54" height="68" rx="2" />
                <rect x="232" y="66" width="52" height="74" rx="2" />
                <rect x="286" y="84" width="40" height="56" rx="2" />
            </g>
            <rect x="150" y="56" width="72" height="84" rx="2" fill="#D9E6EF" />
            <rect x="150" y="56" width="72" height="7" fill="#B9CEDE" />
            <g fill="#86B6DB">
                <rect x="158" y="70" width="13" height="14" rx="1.5" />
                <rect x="176" y="70" width="13" height="14" rx="1.5" />
                <rect x="194" y="70" width="13" height="14" rx="1.5" />
                <rect x="158" y="92" width="13" height="14" rx="1.5" />
                <rect x="194" y="92" width="13" height="14" rx="1.5" />
                <rect x="158" y="114" width="13" height="14" rx="1.5" />
                <rect x="176" y="114" width="13" height="14" rx="1.5" />
            </g>
            <rect x="176" y="92" width="13" height="14" rx="1.5" fill="#EFAE3A" />
            <rect x="52" y="40" width="96" height="100" rx="3" fill={`url(#${fac})`} />
            <rect x="52" y="40" width="96" height="9" rx="1" fill="#0E5B98" />
            <rect x="52" y="49" width="96" height="3" fill="#C9D8E4" />
            <g fill="#6FA8D4">
                <rect x="61" y="60" width="15" height="16" rx="2" />
                <rect x="82" y="60" width="15" height="16" rx="2" />
                <rect x="103" y="60" width="15" height="16" rx="2" />
                <rect x="124" y="60" width="15" height="16" rx="2" />
                <rect x="61" y="84" width="15" height="16" rx="2" />
                <rect x="82" y="84" width="15" height="16" rx="2" />
                <rect x="124" y="84" width="15" height="16" rx="2" />
                <rect x="61" y="108" width="15" height="16" rx="2" />
                <rect x="103" y="108" width="15" height="16" rx="2" />
                <rect x="124" y="108" width="15" height="16" rx="2" />
                <rect x="61" y="132" width="15" height="16" rx="2" />
                <rect x="103" y="132" width="15" height="16" rx="2" />
            </g>
            <g fill="#EFAE3A">
                <rect x="103" y="84" width="15" height="16" rx="2" />
                <rect x="82" y="108" width="15" height="16" rx="2" />
                <rect x="82" y="132" width="15" height="16" rx="2" />
            </g>
            <g fill="#B9CEDE" fillOpacity=".9">
                <rect x="58" y="76" width="88" height="2.5" rx="1" />
                <rect x="58" y="100" width="88" height="2.5" rx="1" />
                <rect x="58" y="124" width="88" height="2.5" rx="1" />
            </g>
            <rect x="124" y="118" width="15" height="22" rx="2" fill="#0E5B98" fillOpacity=".8" />
            <rect x="0" y="138" width="320" height="14" fill="#CBB99A" />
            <rect x="0" y="138" width="320" height="3" fill="#B9A88B" />
            <ellipse cx="100" cy="142" rx="54" ry="5" fill="#000" fillOpacity=".07" />
            <g>
                <rect x="30" y="124" width="4" height="16" fill="#7E6B4F" />
                <circle cx="32" cy="118" r="13" fill="#6FA86E" />
                <circle cx="24" cy="124" r="9" fill="#5E9A5E" />
                <circle cx="41" cy="124" r="9" fill="#7FB87E" />
            </g>
            <g>
                <rect x="236" y="128" width="3" height="12" fill="#7E6B4F" />
                <circle cx="237" cy="124" r="9" fill="#6FA86E" />
                <circle cx="245" cy="129" r="7" fill="#7FB87E" />
            </g>
        </svg>
    );
}

/** A single-storey villa with a terracotta roof and a palm. Lifted from the mockup. */
function VillaArt({ uid }: ArtProps) {
    const sky = `${uid}sky`;
    return (
        <svg
            aria-hidden="true"
            className="absolute inset-0 h-full w-full"
            viewBox="0 0 320 152"
            preserveAspectRatio="xMidYMax slice"
        >
            <defs>
                <linearGradient id={sky} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stopColor="#8FCDEF" />
                    <stop offset=".6" stopColor="#C8E6F6" />
                    <stop offset="1" stopColor="#F6EAD5" />
                </linearGradient>
            </defs>
            <rect width="320" height="152" fill={`url(#${sky})`} />
            <circle cx="54" cy="56" r="24" fill="#F7D79A" fillOpacity=".4" />
            <circle cx="54" cy="56" r="13" fill="#F2B63F" />
            <g fill="#A8C9E2" fillOpacity=".55">
                <rect x="-8" y="86" width="46" height="54" rx="2" />
                <rect x="284" y="78" width="44" height="62" rx="2" />
            </g>
            <rect x="96" y="86" width="128" height="54" rx="3" fill="#FBFCFD" />
            <path d="M88 86 160 60l72 26H88Z" fill="#C96A46" />
            <path d="M88 86 160 60l72 26H88Z" fill="#000" fillOpacity=".05" />
            <rect x="86" y="84" width="148" height="5" rx="2" fill="#B35C3C" />
            <g fill="#6FA8D4">
                <rect x="108" y="98" width="20" height="18" rx="2" />
                <rect x="136" y="98" width="20" height="18" rx="2" />
                <rect x="192" y="98" width="20" height="18" rx="2" />
            </g>
            <rect x="164" y="98" width="20" height="18" rx="2" fill="#EFAE3A" />
            <rect x="150" y="116" width="22" height="24" rx="2" fill="#0E5B98" fillOpacity=".8" />
            <g fill="#DCE6EE">
                <rect x="104" y="120" width="40" height="3" rx="1.5" />
                <rect x="188" y="120" width="34" height="3" rx="1.5" />
            </g>
            <rect x="226" y="98" width="52" height="42" rx="3" fill="#E9EFF4" />
            <rect x="226" y="98" width="52" height="5" fill="#CBD9E4" />
            <g fill="#86B6DB">
                <rect x="234" y="110" width="14" height="14" rx="1.5" />
                <rect x="254" y="110" width="14" height="14" rx="1.5" />
            </g>
            <rect x="0" y="138" width="320" height="14" fill="#E2CFA8" />
            <rect x="0" y="138" width="320" height="3" fill="#D0BC94" />
            <ellipse cx="160" cy="142" rx="74" ry="5" fill="#000" fillOpacity=".06" />
            <g>
                <path d="M58 140V112" stroke="#8A7350" strokeWidth="4" strokeLinecap="round" />
                <path d="M58 112c-10-7-20-6-25 1 9-2 16-1 21 3Z" fill="#5E9A5E" />
                <path d="M58 112c10-7 20-6 25 1-9-2-16-1-21 3Z" fill="#6FA86E" />
                <path d="M58 112c-5-11-2-20 6-24-2 9-3 16-1 22Z" fill="#7FB87E" />
                <path d="M58 112c7-9 16-11 23-6-8 1-15 4-19 9Z" fill="#5E9A5E" />
            </g>
            <g>
                <rect x="292" y="126" width="3" height="14" fill="#7E6B4F" />
                <circle cx="293" cy="122" r="10" fill="#6FA86E" />
            </g>
        </svg>
    );
}

/** The empty state proper: a faint survey grid and a house outline. Lifted from the mockup. */
function EmptyArt({ uid }: ArtProps) {
    const grid = `${uid}grid`;
    return (
        <>
            <svg
                aria-hidden="true"
                className="absolute inset-0 h-full w-full opacity-[0.55]"
                viewBox="0 0 320 152"
                preserveAspectRatio="xMidYMax slice"
            >
                <defs>
                    <pattern id={grid} width="20" height="20" patternUnits="userSpaceOnUse">
                        <path d="M20 0H0v20" fill="none" stroke="#D6E2EC" strokeWidth="1" />
                    </pattern>
                </defs>
                <rect width="320" height="124" fill={`url(#${grid})`} />
            </svg>
            <div className="absolute inset-0 z-[2] flex items-center justify-center">
                <svg
                    aria-hidden="true"
                    width="46"
                    height="46"
                    viewBox="0 0 16 16"
                    fill="none"
                    stroke="#9CB5CB"
                    strokeWidth="1.05"
                >
                    <path d="M2.6 13.8V5.8L8 3l5.4 2.8v8" strokeLinejoin="round" />
                    <path d="M6.3 13.8v-3.6h3.4v3.6M1.5 13.8h13" strokeLinecap="round" />
                    <path d="M4.9 6.9h1.5M9.6 6.9h1.5M4.9 9h1.5M9.6 9h1.5" strokeLinecap="round" />
                </svg>
            </div>
        </>
    );
}

// The drawing is chosen by a hash of the building id (sum of char codes, modulo the variant count), so it
// is stable: the same building gets the same picture on every render, screen and filter, whatever the
// order or length of the list. None of these drawings is a claim about the real building; the
// "No photo yet" chip is what carries the meaning.
const ART_VARIANTS = ["block", "villa", "empty"] as const;

function artVariantFor(buildingId: string) {
    let sum = 0;
    for (let i = 0; i < buildingId.length; i++) sum += buildingId.charCodeAt(i);
    return ART_VARIANTS[sum % ART_VARIANTS.length];
}

function CameraIcon({ struck }: { struck: boolean }) {
    return (
        <svg width="10" height="10" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <rect x="1.8" y="4.4" width="12.4" height="9" rx="2" stroke="currentColor" strokeWidth="1.5" />
            {struck ? null : <circle cx="8" cy="8.9" r="2.5" stroke="currentColor" strokeWidth="1.5" />}
            <path d="M5.6 4.4 6.6 2.6h2.8l1 1.8" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
            {struck ? <path d="m3 3 10 10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /> : null}
        </svg>
    );
}

function BuildingCard({
    row,
    profile,
}: {
    row: BuildingOverviewRow;
    profile?: BuildingProfile;
}) {
    const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
    const [photoFailed, setPhotoFailed] = useState(false);
    // One boolean decides the panel, the chip and nothing else, so the two states cannot both show.
    const hasPhoto = Boolean(profile?.imageUrl) && !photoFailed;
    const variant = artVariantFor(row.id);

    const place = [profile?.streetAddress ?? profile?.address, profile?.city].filter(Boolean).join(", ") || profile?.location;
    const floors = profile?.floors ? `${profile.floors} ${profile.floors === 1 ? "floor" : "floors"}` : null;
    const addressLine = [place, floors].filter(Boolean).join(" · ");

    return (
        <article className="relative flex flex-col rounded-[10px] border border-[color:var(--line)] bg-white">
            <div
                className={cn(
                    "relative h-[152px] overflow-hidden rounded-t-[10px] border-b border-[color:var(--line-soft)]",
                    !hasPhoto && "bg-[linear-gradient(140deg,#EEF4F9_0%,#E0EAF3_100%)]",
                )}
            >
                {hasPhoto ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                        src={profile!.imageUrl!}
                        alt={row.name}
                        className="absolute inset-0 h-full w-full object-cover"
                        onError={() => setPhotoFailed(true)}
                    />
                ) : variant === "block" ? (
                    <BlockArt uid={uid} />
                ) : variant === "villa" ? (
                    <VillaArt uid={uid} />
                ) : (
                    <EmptyArt uid={uid} />
                )}

                {profile?.isActive !== undefined ? (
                    <span
                        className={cn(
                            "absolute top-[11px] right-[11px] z-[3] rounded-full border border-black/5 bg-white/95 px-[9px] py-[3.5px] text-[9.5px] font-bold tracking-[0.07em] uppercase shadow-[0_1px_3px_rgba(11,39,64,0.12)]",
                            profile.isActive ? "text-[color:var(--good)]" : "text-[#7A8A99]",
                        )}
                    >
                        {profile.isActive ? "Active" : "Inactive"}
                    </span>
                ) : null}

                <span className="absolute bottom-[11px] left-[11px] z-[3] flex items-center gap-[5px] rounded-full border border-black/5 bg-white/95 px-2 py-[3px] text-[9.5px] font-bold tracking-[0.07em] text-[#5E7488] uppercase backdrop-blur-[3px]">
                    <CameraIcon struck={!hasPhoto} />
                    {hasPhoto ? "Photo" : "No photo yet"}
                </span>
            </div>

            {/* On the boundary between panel and body, half over each. The card, not the panel, is its
                positioning context, otherwise the panel's overflow clips the lower half. */}
            <Link
                href={`/dashboard/admin/buildings/${row.id}`}
                aria-label={`Open ${row.name}`}
                className="absolute top-[136px] right-[13px] z-[6] flex h-[34px] w-[34px] items-center justify-center rounded-full border-2 border-white bg-[var(--company-primary)] text-white shadow-[0_2px_6px_color-mix(in_srgb,var(--company-primary)_30%,transparent)] transition hover:bg-[var(--company-primary-lift)]"
            >
                <ChevronRight className="h-[13px] w-[13px]" strokeWidth={2.5} />
            </Link>

            <div className="px-3.5 pt-4 pb-[13px]">
                <h3 className="truncate pr-9 text-sm leading-tight font-bold text-[color:var(--ink)]">{row.name}</h3>
                {addressLine ? (
                    <p className="mt-0.5 flex items-center gap-[5px] text-[11px] text-[color:var(--ink-3)]">
                        <MapPin className="h-[11px] w-[11px] shrink-0" />
                        <span className="truncate">{addressLine}</span>
                    </p>
                ) : null}
                <div className="mt-[11px] flex border-t border-[color:var(--line-soft)] pt-[11px]">
                    <div className="flex-1">
                        <p className="text-[9.5px] font-bold tracking-[0.09em] text-[color:var(--ink-3)] uppercase">Managed units</p>
                        <p className="mt-0.5 text-sm font-bold text-[color:var(--ink)] tabular-nums">{row.unitCount}</p>
                    </div>
                    <div className="flex-1">
                        <p className="text-[9.5px] font-bold tracking-[0.09em] text-[color:var(--ink-3)] uppercase">Occupied</p>
                        <p className="mt-0.5 text-sm font-bold text-[color:var(--ink)] tabular-nums">
                            {row.occupiedCount}{" "}
                            <small className="text-[11px] font-semibold text-[color:var(--ink-3)]">/ {row.unitCount}</small>
                        </p>
                    </div>
                </div>
            </div>
        </article>
    );
}

type Props = {
    overview: BuildingOverviewRow[];
    profiles: BuildingProfile[];
    loading?: boolean;
    viewAllHref?: string;
};

export function DashboardBuildings({
    overview,
    profiles,
    loading = false,
    viewAllHref = "/dashboard/admin/buildings",
}: Props) {
    const profileById = new Map(profiles.map((p) => [p.id, p]));
    return (
        <>
            <div className="mt-[3px] flex items-center gap-[9px]">
                <div className="flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-lg bg-[var(--company-primary-tint)] text-[color:var(--company-primary-text)]">
                    <Building2 className="h-[15px] w-[15px]" />
                </div>
                <h2 className="text-[15px] font-bold text-[color:var(--ink)]">Buildings</h2>
                {!loading ? (
                    <span className="text-[11.5px] text-[color:var(--ink-3)]">{overview.length} shown</span>
                ) : null}
                <Link
                    href={viewAllHref}
                    className="ml-auto flex items-center gap-[5px] text-xs font-[650] text-[color:var(--company-primary-text)] hover:underline"
                >
                    View all
                    <ChevronRight className="h-3 w-3" strokeWidth={2.5} />
                </Link>
            </div>

            {loading ? (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {[0, 1, 2].map((i) => (
                        <Skeleton key={i} className="h-[285px] rounded-[10px]" />
                    ))}
                </div>
            ) : overview.length > 0 ? (
                <div
                    className={cn(
                        "grid grid-cols-1 gap-3",
                        // Below three buildings a three-column grid leaves two thirds empty and reads as cards
                        // that failed to load, so one or two buildings get wider columns.
                        overview.length >= 3
                            ? "sm:grid-cols-2 xl:grid-cols-3"
                            : overview.length === 2
                              ? "sm:grid-cols-2"
                              : "max-w-[640px]",
                    )}
                >
                    {overview.map((row) => (
                        <BuildingCard key={row.id} row={row} profile={profileById.get(row.id)} />
                    ))}
                </div>
            ) : (
                <div className="flex flex-col items-center justify-center rounded-[10px] border border-[color:var(--line)] bg-white py-10 text-sm text-slate-500">
                    <FolderOpen className="mb-2 h-10 w-10 text-slate-300" />
                    No buildings registered yet
                </div>
            )}
        </>
    );
}
