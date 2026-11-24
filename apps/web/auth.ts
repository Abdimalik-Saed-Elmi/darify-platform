import NextAuth from "next-auth"
import { authConfig } from "./app/api/auth/[...nextauth]/AuthOptions"

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  secret: process.env.AUTH_SECRET,
  trustHost: true,
  logger: {
    error: (error: Error) => {
      // Only log error message, not full stack trace
      const errorObj = error as any;
      const status = errorObj?.status || errorObj?.statusCode || 'N/A';
      const errorMessage = errorObj?.message || error.message || 'Unknown error';
      console.error(`[Auth Error] Status: ${status}, Message: ${errorMessage}`);
    },
    warn: (message: string) => {
      console.warn(`[Auth Warning] ${message}`);
    },
    debug: () => {
      // Suppress debug logs
    },
  },
})

