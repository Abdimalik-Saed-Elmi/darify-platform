"use client";

import { useSession } from "next-auth/react";

export interface SignedInUser {
    id?: string;
    name?: string | null;
    email?: string | null;
    image?: string | null;
    role?: string;
}

/**
 * The one source of "who is signed in" for the two places the profile appears: the top-right menu
 * (NavbarUserAvatar, via NavbarActions) and the sidebar footer (ClientUserAvatar). Both call this hook and both
 * draw their initials, name and role through the three helpers below, so a name, role or avatar cannot differ
 * between them. `initial` is only the server-read session, used while the client session is still loading.
 */
export function useSignedInUser(initial?: SignedInUser): SignedInUser | undefined {
    const { data: session } = useSession();
    return (session?.user as SignedInUser | undefined) ?? initial;
}

export const initialsOf = (name: string | null | undefined): string => {
    if (!name || typeof name !== "string" || name.trim().length === 0) return "U";
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    return parts[0][0].toUpperCase();
};

export const displayNameOf = (name: string | null | undefined): string => {
    if (!name) return "User";
    return name.length > 20 ? name.substring(0, 17) + "..." : name;
};

export const roleLabelOf = (role?: string): string => {
    if (!role) return "User";
    if (role === "ADMIN") return "Admin";
    if (role === "GLOBAL_ADMIN") return "Global Admin";
    return role.replace(/_/g, " ").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
};
