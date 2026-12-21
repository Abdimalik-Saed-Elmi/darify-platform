import jwt from 'jsonwebtoken';
import logger from './logger';
import { usePostgres } from './db-provider';

type BlacklistEntry = {
  expiresAt: Date;
  userId?: string;
};

/**
 * Token blacklist, held in process memory: the tokens signed out or replaced by a refresh. Ending every session of a
 * login does not use it: that is the login's session version.
 */
class TokenBlacklist {
  private cleanupInterval: NodeJS.Timeout | null = null;
  private readonly entries = new Map<string, BlacklistEntry>();

  constructor() {
    this.startCleanupInterval();
  }

  private startCleanupInterval(): void {
    this.cleanupInterval = setInterval(() => {
      this.cleanupExpiredTokens().catch((error) => {
        logger.error('Error during token blacklist cleanup:', error);
      });
    }, 60 * 60 * 1000);
  }

  async addToken(token: string, userId?: string): Promise<void> {
    try {
      const decoded = jwt.decode(token) as { exp?: number; id?: string } | null;
      if (!decoded) {
        logger.warn('Could not decode token for blacklisting');
        return;
      }

      const expiresAt = decoded.exp
        ? new Date(decoded.exp * 1000)
        : new Date(Date.now() + 24 * 60 * 60 * 1000);

      if (expiresAt <= new Date()) {
        return;
      }

      this.entries.set(token, {
        expiresAt,
        userId: userId || decoded.id,
      });
    } catch (error) {
      logger.error('Error in addToken:', error);
    }
  }

  async isBlacklisted(token: string): Promise<boolean> {
    try {
      const entry = this.entries.get(token);
      if (!entry) {
        return false;
      }

      if (entry.expiresAt < new Date()) {
        this.entries.delete(token);
        return false;
      }

      return true;
    } catch (error) {
      logger.error('Error checking token blacklist:', error);
      return false;
    }
  }

  async removeToken(token: string): Promise<void> {
    this.entries.delete(token);
  }

  async cleanupExpiredTokens(): Promise<void> {
    const now = new Date();
    let removed = 0;

    for (const [token, entry] of this.entries.entries()) {
      if (entry.expiresAt < now) {
        this.entries.delete(token);
        removed += 1;
      }
    }

    if (removed > 0) {
      logger.info(`Cleaned up ${removed} expired blacklisted tokens`);
    }
  }

  async clear(): Promise<void> {
    this.entries.clear();
    logger.info('All blacklisted tokens cleared');
  }

  async size(): Promise<number> {
    await this.cleanupExpiredTokens();
    return this.entries.size;
  }

  /**
   * Revokes the token unless it is revoked already, in one step (nothing is awaited between the check and the mark).
   * True for the request that revoked it; false for any other that holds the same token at the same moment.
   */
  revokeOnce(token: string, userId?: string): boolean {
    const decoded = jwt.decode(token) as { exp?: number; id?: string } | null;
    const expiresAt = decoded?.exp ? new Date(decoded.exp * 1000) : new Date(Date.now() + 24 * 60 * 60 * 1000);
    const held = this.entries.get(token);
    if (held && held.expiresAt >= new Date()) return false;
    this.entries.set(token, { expiresAt, userId: userId || decoded?.id });
    return true;
  }

  destroy(): void {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }
  }
}

export const tokenBlacklist = new TokenBlacklist();

export async function checkTokenBlacklist(token: string): Promise<boolean> {
  return tokenBlacklist.isBlacklisted(token);
}

export async function blacklistToken(token: string, userId?: string): Promise<void> {
  await tokenBlacklist.addToken(token, userId);
}

type SessionReader = { user: { findUnique(args: { where: { id: string }; select: { sessionVersion: true } }): Promise<{ sessionVersion: number | null } | null> } };

/**
 * The value of `sessionVersion` in the same write that sets a login's password or switches it off: the login's session
 * version goes up by one, so every token signed before the write is refused by the sign-in check (middlewares/auth.ts),
 * on every device. Written as the key itself (`sessionVersion: await nextSession(db, id)`), so the address sweep reads
 * every key the write names. Signed-out tokens stay revoked: an entry above is kept until its token's own expiry.
 *
 * PostgreSQL: an increment in the write itself (the column is NOT NULL DEFAULT 0). MongoDB: the field is optional and
 * an increment of a missing field writes null, so the value is read (missing counts as 0) and the next one is written.
 * Pass the transaction client where the write is inside one.
 */
export async function nextSession(db: unknown, userId: string): Promise<{ increment: 1 } | number> {
  if (usePostgres) return { increment: 1 };
  const row = await (db as SessionReader).user.findUnique({ where: { id: userId }, select: { sessionVersion: true } });
  return (row?.sessionVersion ?? 0) + 1;
}

/** The session version a token carries; a token signed before versions existed carries none and is at 0. */
export function sessionVersionOf(decoded: { sv?: unknown }): number {
  return typeof decoded.sv === "number" && Number.isInteger(decoded.sv) ? decoded.sv : 0;
}
