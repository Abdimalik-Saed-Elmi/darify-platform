import { cookies } from "next/headers";
import { SESSION_COOKIE_NAME } from "@/lib/auth/helper";
import { Session } from "@/lib/types";
import { encodeEdgeSync, decodeEdgeSync } from "./edge-session-auth";

// Server-side session functions using Edge-compatible JWT
export async function getServerSession(): Promise<Session | null> {
  try {
    const cookieStore = await cookies();
    const sessionCookie = cookieStore.get(SESSION_COOKIE_NAME);
    
    if (!sessionCookie?.value) {
      return null;
    }

    const session = decodeEdgeSync(sessionCookie.value);
    return session || null;
  } catch (error) {
    console.error("Server session error:", error);
    return null;
  }
}

// Export the encoding function for consistency
export const encode = encodeEdgeSync;
export const decode = decodeEdgeSync;
