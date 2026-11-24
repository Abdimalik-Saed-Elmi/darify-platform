"use client";

import NavbarUserAvatar, { type UserProps } from "./NavbarUserAvatar";
import { NavbarCompanyChip } from "./NavbarCompanyChip";
import { NavbarThemeSwitch } from "./NavbarThemeSwitch";
import { NavbarBell } from "./NavbarBell";
import { useSignedInUser } from "./useSignedInUser";

/** The four elements, in the ruled order: company, light/dark, bell, profile. Nothing else. */
export function NavbarActions({ user: serverUser }: { user: UserProps }) {
  // The same hook the sidebar footer reads; the server session only covers the moment before the client session loads.
  const user = useSignedInUser(serverUser) ?? serverUser;
  return (
    <div className="flex items-center gap-3">
      <NavbarCompanyChip userRole={user.role} />
      <NavbarThemeSwitch />
      <NavbarBell />
      <NavbarUserAvatar user={user} variant="dark" />
    </div>
  );
}
