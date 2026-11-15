"use client"

import SidebarUserAvatar from './SidebarUserAvatar';
import { useSidebarContext } from './SidebarContextProvider';
import { useSignedInUser } from './useSignedInUser';

/** The footer identity. Reads the signed-in user through useSignedInUser, the same hook as the top bar. */
const ClientUserAvatar = () => {
  const user = useSignedInUser();
  const { isCollapsed, isMobileOpen } = useSidebarContext();
  const showCollapsed = isCollapsed && !isMobileOpen;

  if (!user) {
    return null;
  }

  return <SidebarUserAvatar user={user} isCollapsed={showCollapsed} />;
};

export default ClientUserAvatar;
