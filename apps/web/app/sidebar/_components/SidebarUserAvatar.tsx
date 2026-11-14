"use client";

import { useState } from "react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { LogOut } from "lucide-react";
import { signOut } from "next-auth/react";
import { cn } from "@/lib/utils";
import {
    Tooltip,
    TooltipContent,
    TooltipProvider,
    TooltipTrigger,
} from "@/components/ui/tooltip";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";

export interface UserProps {
    id?: string;
    name?: string | null;
    email?: string | null;
    image?: string | null;
    role?: string;
}

const getInitials = (name: string | null | undefined): string => {
    if (!name || typeof name !== "string" || name.trim().length === 0) return "U";
    const nameParts = name.trim().split(/\s+/).filter(Boolean);
    if (nameParts.length >= 2) {
        return `${nameParts[0][0]}${nameParts[1][0]}`.toUpperCase();
    }
    return nameParts[0][0].toUpperCase();
};

function roleLabel(role?: string) {
    if (!role) return "User";
    if (role === "ADMIN") return "Admin";
    if (role === "GLOBAL_ADMIN") return "Global Admin";
    return role.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

const SidebarUserAvatar = ({
    user,
    isCollapsed = false,
}: {
    user: UserProps;
    isCollapsed?: boolean;
}) => {
    const [showSignOutDialog, setShowSignOutDialog] = useState(false);

    const displayName = (name: string | null | undefined): string => {
        if (!name) return "User";
        if (name.length > 18) return name.substring(0, 15) + "...";
        return name;
    };

    const handleSignOut = () => {
        setShowSignOutDialog(false);
        signOut({ callbackUrl: "/auth/sign-in" });
    };

    const avatar = (
        <Avatar className="h-9 w-9 border border-white/15 shrink-0">
            <AvatarImage src={user?.image ?? undefined} />
            <AvatarFallback className="bg-[linear-gradient(145deg,#F2AE33,#DE8E09)] text-[#3A2600] text-xs font-extrabold">
                {getInitials(user?.name)}
            </AvatarFallback>
        </Avatar>
    );

    const logoutBtn = (
        <button
            type="button"
            onClick={() => setShowSignOutDialog(true)}
            className={cn(
                "flex items-center justify-center rounded-md text-white/60 transition-colors hover:bg-white/10 hover:text-white",
                isCollapsed ? "h-8 w-8" : "h-8 w-8 shrink-0"
            )}
            aria-label="Sign out"
        >
            <LogOut className="h-4 w-4" />
        </button>
    );

    return (
        <>
            <div
                className={cn(
                    "border-t border-white/[0.09]",
                    isCollapsed ? "p-2" : "p-3"
                )}
            >
                {isCollapsed ? (
                    <TooltipProvider>
                        <Tooltip delayDuration={300}>
                            <TooltipTrigger asChild>
                                <div className="flex flex-col items-center gap-2">
                                    {avatar}
                                    {logoutBtn}
                                </div>
                            </TooltipTrigger>
                            <TooltipContent
                                side="right"
                                className="border border-white/10 bg-[var(--navy-ink)] text-white"
                            >
                                <p className="font-medium">{displayName(user.name)}</p>
                                <p className="text-xs text-white/60">{roleLabel(user.role)}</p>
                            </TooltipContent>
                        </Tooltip>
                    </TooltipProvider>
                ) : (
                    <div className="flex items-center gap-2.5 min-w-0">
                        {avatar}
                        <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium text-white truncate leading-tight">
                                {displayName(user.name)}
                            </p>
                            <p className="text-[11px] text-white/50 truncate mt-0.5">
                                {roleLabel(user.role)}
                            </p>
                        </div>
                        {logoutBtn}
                    </div>
                )}
            </div>

            <AlertDialog open={showSignOutDialog} onOpenChange={setShowSignOutDialog}>
                <AlertDialogContent className="max-w-sm bg-white border border-slate-200">
                    <AlertDialogHeader>
                        <AlertDialogTitle>Sign out?</AlertDialogTitle>
                        <AlertDialogDescription>
                            You will need to sign in again to access your account.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter className="gap-2 sm:gap-2">
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            onClick={handleSignOut}
                            className="bg-red-600 hover:bg-red-700 text-white"
                        >
                            Sign out
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
};

export default SidebarUserAvatar;
