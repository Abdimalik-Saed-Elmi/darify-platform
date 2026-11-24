import Redis from 'ioredis';
import logger from './logger';

let redisClient: Redis | null = null;
let isRedisAvailable = false;

/**
 * Initialize Redis connection
 * Falls back gracefully if Redis is not available
 */
export function initializeRedis(): void {
  const redisUrl = process.env.REDIS_URL;

  if (!redisUrl) {
    logger.warn('⚠️  REDIS_URL not set, using in-memory rate limiting');
    return;
  }

  try {
    redisClient = new Redis(redisUrl, {
      retryStrategy: (times) => {
        const delay = Math.min(times * 50, 2000);
        return delay;
      },
      maxRetriesPerRequest: 3,
      enableReadyCheck: true,
      enableOfflineQueue: false,
    });

    redisClient.on('connect', () => {
      logger.info('🔄 Connecting to Redis...');
    });

    redisClient.on('ready', () => {
      isRedisAvailable = true;
      logger.success('✅ Redis connected successfully');
    });

    redisClient.on('error', (error) => {
      isRedisAvailable = false;
      logger.error('❌ Redis connection error:', error.message);
      logger.warn('⚠️  Falling back to in-memory rate limiting');
    });

    redisClient.on('close', () => {
      isRedisAvailable = false;
      logger.warn('⚠️  Redis connection closed, falling back to in-memory rate limiting');
    });

    redisClient.on('reconnecting', () => {
      logger.info('🔄 Reconnecting to Redis...');
    });
  } catch (error) {
    logger.error('❌ Failed to initialize Redis:', error);
    logger.warn('⚠️  Falling back to in-memory rate limiting');
    isRedisAvailable = false;
  }
}

/**
 * Get Redis client instance
 * Returns null if Redis is not available
 */
export function getRedisClient(): Redis | null {
  return redisClient;
}

/**
 * Check if Redis is available
 */
export function isRedisConnected(): boolean {
  return isRedisAvailable && redisClient?.status === 'ready';
}

/**
 * Close Redis connection gracefully
 */
export async function closeRedis(): Promise<void> {
  if (redisClient) {
    await redisClient.quit();
    redisClient = null;
    isRedisAvailable = false;
    logger.info('Redis connection closed');
  }
}

/**
 * Test Redis connection
 */
export async function testRedisConnection(): Promise<boolean> {
  if (!redisClient) {
    return false;
  }

  try {
    await redisClient.ping();
    return true;
  } catch (error) {
    return false;
  }
}

