import jwt from 'jsonwebtoken';
import logger from './logger';

type BlacklistEntry = {
  expiresAt: Date;
  userId?: string;
};

/**
 * In-memory token blacklist.
 * This keeps build/runtime independent from removed Prisma models.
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

  async expireUserTokens(userId: string): Promise<void> {
    const now = new Date();
    for (const entry of this.entries.values()) {
      if (entry.userId === userId) {
        entry.expiresAt = now;
      }
    }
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

export async function blacklistAllUserTokens(userId: string): Promise<void> {
  try {
    await tokenBlacklist.expireUserTokens(userId);
    logger.info(`Invalidating all sessions for user ${userId} due to password change`);
  } catch (error) {
    logger.error('Error blacklisting all user tokens:', error);
  }
}
