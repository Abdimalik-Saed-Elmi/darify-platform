"use client";

import { useParams } from "next/navigation";
import Link from "next/link";
import {
    CheckCircle2,
    XCircle,
    ChevronLeft,
    Mail,
    Phone,
    MapPin,
    Globe,
    UserCircle,
    Pencil,
    Clock,
    Shield,
    Hash,
    LockOpen,
    Smartphone,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { apiFetch } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";

type UserDetail = {
    id: string;
    name: string;
    email: string;
    role: string;
    createdAt: string;
    updatedAt: string;
    isActive: boolean;
    phone?: string | null;
    userPhone?: string | null;
    userEmail?: string | null;
    userName?: string | null;
    address?: string | null;
    domain?: string | null;
    userCode?: string | null;
    manager?: string | null;
    type?: string | null;
};

function formatDate(dateString: string) {
    return new Date(dateString).toLocaleDateString("en-US", {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
    });
}

function formatRole(role: string) {
    if (role === "globalAdmin") return "Global Admin";
    return role.charAt(0).toUpperCase() + role.slice(1);
}

function getInitials(name: string) {
    return name
        .split(/\s+/)
        .filter(Boolean)
        .map((w) => w[0])
        .join("")
        .toUpperCase()
        .slice(0, 2);
}

function MetricCard({
    label,
    value,
    color,
}: {
    label: string;
    value: string;
    color: "blue" | "green" | "amber" | "purple";
}) {
    const colors = {
        blue: "text-blue-600",
        green: "text-emerald-600",
        amber: "text-amber-600",
        purple: "text-violet-600",
    };
    return (
        <div className="rounded-xl border border-slate-200/80 bg-white px-5 py-4 shadow-sm">
            <p className="text-xs font-medium text-slate-500 uppercase tracking-wide">
                {label}
            </p>
            <p className={cn("text-lg font-bold mt-1 truncate", colors[color])}>{value}</p>
        </div>
    );
}

function ContactTile({
    icon: Icon,
    label,
    value,
    href,
    iconBg,
    iconColor,
}: {
    icon: React.ElementType;
    label: string;
    value: string;
    href?: string;
    iconBg: string;
    iconColor: string;
}) {
    const inner = (
        <div className="flex items-center gap-3 rounded-xl border border-slate-100 bg-slate-50/50 px-4 py-3.5 h-full">
            <div className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-lg", iconBg)}>
                <Icon className={cn("h-5 w-5", iconColor)} />
            </div>
            <div className="min-w-0">
                <p className="text-xs text-slate-500">{label}</p>
                <p className="text-sm font-medium text-slate-900 truncate mt-0.5">{value}</p>
            </div>
        </div>
    );

    if (href) {
        return (
            <a href={href} className="block hover:opacity-90 transition-opacity">
                {inner}
            </a>
        );
    }
    return inner;
}

function Panel({
    title,
    icon: Icon,
    children,
    headerClass,
}: {
    title: string;
    icon?: React.ElementType;
    children: React.ReactNode;
    headerClass?: string;
}) {
    return (
        <div className="rounded-xl border border-slate-200/80 bg-white shadow-sm overflow-hidden">
            <div
                className={cn(
                    "flex items-center gap-2 px-5 py-3.5 border-b border-slate-100",
                    headerClass
                )}
            >
                {Icon && <Icon className="h-4 w-4 opacity-80" />}
                <h2 className="text-sm font-semibold">{title}</h2>
            </div>
            <div className="p-5">{children}</div>
        </div>
    );
}

export default function UserDetailsPage() {
    const params = useParams();
    const userId = params.view as string;

    // Ends the lock after five wrong passwords (and the count of wrong tries) at once, instead of in 15 minutes.
    const unlock = useMutation({
        mutationFn: async () => {
            const response = await apiFetch<{ wasLocked: boolean }>(`/api/v1/global/user/unlock/${userId}`, { method: "POST" });
            if (!response.success) throw new Error(response.error || "Failed to unlock sign-in");
            return response.data;
        },
        onSuccess: (data) => toast.success(data?.wasLocked ? "Sign-in unlocked" : "Sign-in was not locked; the count of wrong passwords is cleared"),
        onError: (e: Error) => toast.error(e.message),
    });

    // A lost phone: the login's authenticator app is reset and every session of it ends; a new one is set up at the next sign-in.
    const resetApp = useMutation({
        mutationFn: async () => {
            const response = await apiFetch<{ hadApp: boolean }>(`/api/v1/global/user/reset-app/${userId}`, { method: "POST" });
            if (!response.success) throw new Error(response.error || "Failed to reset the authenticator app");
            return response.data;
        },
        onSuccess: (data) => toast.success(data?.hadApp ? "Authenticator app reset; the login is signed out everywhere" : "No authenticator app to reset; the login is signed out everywhere"),
        onError: (e: Error) => toast.error(e.message),
    });

    const { data: user, isLoading, error } = useQuery({
        queryKey: ["user", userId],
        queryFn: async () => {
            const response = await apiFetch(`/api/v1/global/user/get-by-id/${userId}`);
            if (!response.success || !response.data) {
                throw new Error(response.error || "Failed to fetch user details");
            }
            return response.data as UserDetail;
        },
        enabled: !!userId,
    });

    if (isLoading) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[50vh] gap-3">
                <div className="h-8 w-8 animate-spin rounded-full border-2 border-indigo-200 border-t-indigo-600" />
                <p className="text-sm text-slate-500">Loading user profile...</p>
            </div>
        );
    }

    if (error || !user) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[50vh] text-center px-4">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-red-50 mb-4">
                    <XCircle className="h-6 w-6 text-red-500" />
                </div>
                <h2 className="text-lg font-semibold text-slate-900">User not found</h2>
                <p className="text-sm text-slate-500 mt-1 max-w-sm">
                    {error instanceof Error ? error.message : "This user does not exist."}
                </p>
                <Button variant="outline" className="mt-5" asChild>
                    <Link href="/dashboard/global/user">
                        <ChevronLeft className="mr-1.5 h-4 w-4" />
                        Back to list
                    </Link>
                </Button>
            </div>
        );
    }

    const displayName = user.name || user.userName || "Unknown user";
    const displayEmail = user.email || user.userEmail || "—";
    const displayPhone = user.phone || user.userPhone || "—";
    const displayCode = user.userCode || user.id.slice(0, 8).toUpperCase();

    return (
        <div className="space-y-6 pb-8">
            <nav className="text-sm text-slate-500">
                <Link href="/dashboard/global/user" className="hover:text-indigo-600 transition-colors">
                    Users
                </Link>
                <span className="mx-2 text-slate-300">/</span>
                <span className="text-slate-900 font-medium">{displayName}</span>
            </nav>

            <div className="rounded-xl border border-slate-200/80 bg-white p-6 shadow-sm">
                <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
                    <div className="flex items-start gap-4">
                        <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl bg-violet-100 text-violet-700 text-xl font-bold">
                            {getInitials(displayName)}
                        </div>
                        <div>
                            <div className="flex flex-wrap items-center gap-2">
                                <h1 className="text-2xl font-bold text-slate-900">{displayName}</h1>
                                <Badge variant={user.isActive ? "success" : "destructive"}>
                                    {user.isActive ? "Active" : "Inactive"}
                                </Badge>
                                <Badge variant="secondary" className="capitalize">
                                    {formatRole(user.role)}
                                </Badge>
                            </div>
                            <p className="text-sm text-slate-500 mt-1 flex items-center gap-1.5">
                                <Hash className="h-3.5 w-3.5" />
                                {displayCode}
                            </p>
                        </div>
                    </div>
                    <div className="flex shrink-0 gap-2">
                        <Button variant="outline" size="sm" onClick={() => unlock.mutate()} disabled={unlock.isPending}>
                            <LockOpen className="h-4 w-4 mr-2" />
                            Unlock sign-in
                        </Button>
                        {user.role === "GLOBAL_ADMIN" && (
                            <Button
                                variant="outline"
                                size="sm"
                                disabled={resetApp.isPending}
                                onClick={() => {
                                    if (window.confirm("Reset this login's authenticator app? It is signed out everywhere, and a new app is set up at the next sign-in.")) resetApp.mutate();
                                }}
                            >
                                <Smartphone className="h-4 w-4 mr-2" />
                                Reset authenticator app
                            </Button>
                        )}
                        <Button variant="outline" size="sm" asChild className="shrink-0">
                            <Link href={`/dashboard/global/user/edit/${user.id}`}>
                                <Pencil className="h-4 w-4 mr-2" />
                                Edit user
                            </Link>
                        </Button>
                    </div>
                </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <MetricCard label="Role" value={formatRole(user.role)} color="purple" />
                <MetricCard
                    label="Status"
                    value={user.isActive ? "Active" : "Inactive"}
                    color={user.isActive ? "green" : "amber"}
                />
                <MetricCard label="Member since" value={formatDate(user.createdAt).split(",")[0]} color="blue" />
                <MetricCard label="Last updated" value={formatDate(user.updatedAt).split(",")[0]} color="blue" />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div className="lg:col-span-2 space-y-6">
                    <Panel title="Contact information" icon={UserCircle}>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <ContactTile
                                icon={Mail}
                                label="Email"
                                value={displayEmail}
                                href={displayEmail !== "—" ? `mailto:${displayEmail}` : undefined}
                                iconBg="bg-blue-50"
                                iconColor="text-blue-600"
                            />
                            <ContactTile
                                icon={Phone}
                                label="Phone"
                                value={displayPhone}
                                href={displayPhone !== "—" ? `tel:${displayPhone}` : undefined}
                                iconBg="bg-emerald-50"
                                iconColor="text-emerald-600"
                            />
                            {user.domain && (
                                <ContactTile
                                    icon={Globe}
                                    label="Domain"
                                    value={user.domain}
                                    href={user.domain.startsWith("http") ? user.domain : `https://${user.domain}`}
                                    iconBg="bg-violet-50"
                                    iconColor="text-violet-600"
                                />
                            )}
                            {user.address && (
                                <ContactTile
                                    icon={MapPin}
                                    label="Address"
                                    value={user.address}
                                    iconBg="bg-amber-50"
                                    iconColor="text-amber-600"
                                />
                            )}
                        </div>
                    </Panel>

                    {(user.manager || user.type) && (
                        <Panel title="Organization" icon={Shield}>
                            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                                {user.manager && (
                                    <div>
                                        <dt className="text-slate-500">Manager</dt>
                                        <dd className="font-medium text-slate-900 mt-0.5">{user.manager}</dd>
                                    </div>
                                )}
                                {user.type && (
                                    <div>
                                        <dt className="text-slate-500">Account type</dt>
                                        <dd className="font-medium text-slate-900 mt-0.5 capitalize">{user.type}</dd>
                                    </div>
                                )}
                            </dl>
                        </Panel>
                    )}
                </div>

                <Panel title="System information" icon={Clock} headerClass="bg-slate-50/80">
                    <dl className="space-y-4 text-sm">
                        <div>
                            <dt className="text-slate-500">User ID</dt>
                            <dd className="font-mono text-xs text-slate-700 mt-1 break-all">{user.id}</dd>
                        </div>
                        <div>
                            <dt className="text-slate-500">Created</dt>
                            <dd className="font-medium text-slate-900 mt-0.5">{formatDate(user.createdAt)}</dd>
                        </div>
                        <div>
                            <dt className="text-slate-500">Last updated</dt>
                            <dd className="font-medium text-slate-900 mt-0.5">{formatDate(user.updatedAt)}</dd>
                        </div>
                        <div className="flex items-center gap-2 pt-1">
                            {user.isActive ? (
                                <CheckCircle2 className="h-5 w-5 text-emerald-500" />
                            ) : (
                                <XCircle className="h-5 w-5 text-red-500" />
                            )}
                            <span className="font-medium text-slate-900">
                                {user.isActive ? "Account is active" : "Account is inactive"}
                            </span>
                        </div>
                    </dl>
                </Panel>
            </div>
        </div>
    );
}
