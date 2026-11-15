"use client";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";
import { displayNameOf, initialsOf, roleLabelOf, type SignedInUser } from "./useSignedInUser";

export type UserProps = SignedInUser;

/**
 * The sidebar footer: who is signed in, and nothing to click. The owner's note of 15 November 05:20 puts the profile
 * in both places; Sign out and My account live in the top-right menu only, so this is a plain block (no button, no
 * menu). Its user comes from useSignedInUser through ClientUserAvatar, the same hook the top bar reads.
 */
const SidebarUserAvatar = ({
    user,
    isCollapsed = false,
}: {
    user: UserProps;
    isCollapsed?: boolean;
}) => {
    const name = displayNameOf(user?.name);
    const role = roleLabelOf(user?.role);

    const avatar = (
        <Avatar className="h-[26px] w-[26px] shrink-0">
            <AvatarImage src={user?.image ?? undefined} />
            <AvatarFallback className="bg-[linear-gradient(145deg,#F2AE33,#DE8E09)] text-[11px] font-extrabold text-[#3A2600]">
                {initialsOf(user?.name)}
            </AvatarFallback>
        </Avatar>
    );

    return (
        <div
            className={cn(
                "border-t border-white/[0.09]",
                isCollapsed ? "flex justify-center p-2" : "flex min-w-0 items-center gap-2.5 p-3"
            )}
            title={isCollapsed ? `${name}, ${role}` : undefined}
        >
            {avatar}
            {!isCollapsed && (
                <div className="min-w-0 flex-1">
                    <p className="truncate text-[11.5px] font-semibold leading-tight text-white">{name}</p>
                    <p className="mt-0.5 truncate text-[9.5px] leading-tight text-white/50">{role}</p>
                </div>
            )}
        </div>
    );
};

export default SidebarUserAvatar;
