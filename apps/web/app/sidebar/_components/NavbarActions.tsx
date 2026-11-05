"use client";

import NavbarUserAvatar, { type UserProps } from "./NavbarUserAvatar";

export function NavbarActions({ user }: { user: UserProps }) {
  return (
    <div className="flex items-center gap-3">
      <div className="hidden md:block">
        <NavbarUserAvatar user={user} variant="dark" />
      </div>
    </div>
  );
}
