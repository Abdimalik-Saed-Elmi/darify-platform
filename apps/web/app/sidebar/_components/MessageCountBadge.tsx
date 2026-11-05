"use client";

import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { getMessages } from "@/lib/api/notifications";
import { usePathname } from "next/navigation";

interface MessageCountBadgeProps {
  userRole?: string;
}

export default function MessageCountBadge({ userRole }: MessageCountBadgeProps) {
  const [unreadCount, setUnreadCount] = useState(0);
  const pathname = usePathname();

  // Determine userType from pathname
  const getUserType = () => {
    if (pathname?.includes("/global/")) return "global";
    if (pathname?.includes("/satta/")) return "satta";
    if (pathname?.includes("/airline/")) return "airline";
    if (pathname?.includes("/gov/")) return "government";
    return "agency";
  };

  useEffect(() => {
    let isMounted = true;
    let intervalId: NodeJS.Timeout | null = null;

    const fetchUnreadCount = async () => {
      try {
        const userType = getUserType();
        const adminRoles = ["GLOBAL_ADMIN", "ADMIN", "MANAGER", "PROPERTY_OWNER"];

        if (!userRole || !adminRoles.includes(userRole)) {
          return;
        }

        const response = await getMessages(
          { read: "false", limit: 100 }, // Get all unread messages
          userType
        );

        if (!isMounted) return;

        if (response.success && response.data) {
          // Filter to only received messages (not sent)
          const receivedUnread = response.data.filter(
            (thread) => thread.isReceived && !thread.isRead
          );
          setUnreadCount(receivedUnread.length);
        }
      } catch (error) {
        console.error("Error fetching unread message count:", error);
      }
    };

    // Initial fetch
    fetchUnreadCount();

    // Refresh every 2 minutes (increased from 30 seconds to avoid 429 errors)
    intervalId = setInterval(fetchUnreadCount, 2 * 60 * 1000);

    // Fetch on window focus (when user returns to tab)
    const handleFocus = () => {
      fetchUnreadCount();
    };
    window.addEventListener('focus', handleFocus);

    return () => {
      isMounted = false;
      if (intervalId) clearInterval(intervalId);
      window.removeEventListener('focus', handleFocus);
    };
  }, [userRole, pathname]);

  if (unreadCount === 0) {
    return null;
  }

  return (
    <Badge
      variant="destructive"
      className="ml-auto h-5 min-w-5 flex items-center justify-center px-1.5 text-xs font-bold"
    >
      {unreadCount > 99 ? "99+" : unreadCount}
    </Badge>
  );
}

