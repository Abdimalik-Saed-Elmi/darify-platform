"use client";

import NavbarUserAvatar, { type UserProps } from "./NavbarUserAvatar";
import { NavbarCompanyChip } from "./NavbarCompanyChip";
import { NavbarThemeSwitch } from "./NavbarThemeSwitch";
import { NavbarBell } from "./NavbarBell";

/** The four elements, in the ruled order: company, light/dark, bell, profile. Nothing else. */
export function NavbarActions({ user }: { user: UserProps }) {
  return (
    <div className="flex items-center gap-3">
      <NavbarCompanyChip userRole={user.role} />
      <NavbarThemeSwitch />
      <NavbarBell />
      <NavbarUserAvatar user={user} variant="dark" />
    </div>
  );
}
