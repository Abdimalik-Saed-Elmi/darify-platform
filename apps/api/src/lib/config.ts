import dotenv from 'dotenv';
import logger from './logger';

dotenv.config();

export const port = process.env.PORT;
export const JWT_Secret = process.env.JWT_SECRET_KEY;
export const JWT_ExpiresIn = process.env.JWT_EXPIRES_IN || '24h';
export const JWT_RefreshExpiresIn = process.env.JWT_REFRESH_EXPIRES_IN || '30d';
export const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
export const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-flash-latest";

/**
 * Validate JWT secret at module load
 * This ensures the server fails fast if JWT secret is missing or invalid
 */
export function validateJWTSecret(): void {
  if (!JWT_Secret) {
    logger.error('❌ JWT_SECRET_KEY is not set in environment variables');
    logger.error('   This is required for authentication. Please set JWT_SECRET_KEY in your .env file.');
    process.exit(1);
  }

  if (JWT_Secret.length < 32) {
    logger.error(`❌ JWT_SECRET_KEY is too short (${JWT_Secret.length} characters)`);
    logger.error('   JWT_SECRET_KEY must be at least 32 characters long for security.');
    process.exit(1);
  }

  // Warn if secret is too weak (common patterns)
  const weakPatterns = ['secret', 'password', '12345', 'admin', 'test'];
  const lowerSecret = JWT_Secret.toLowerCase();
  if (weakPatterns.some(pattern => lowerSecret.includes(pattern))) {
    logger.warn('⚠️  JWT_SECRET_KEY appears to be weak. Consider using a stronger secret.');
  }

  logger.success('✅ JWT_SECRET_KEY validated successfully');
}

// Validate JWT secret immediately when module loads
validateJWTSecret();

// Debug: Log environment variable loading (remove in production)
if (process.env.NODE_ENV === 'development') {
  console.log('🔧 Environment variables loaded:');
  console.log('  PORT:', port);
  console.log('  NODE_ENV:', process.env.NODE_ENV);
  console.log('  JWT_SECRET_KEY:', JWT_Secret ? 'Set (length: ' + JWT_Secret.length + ')' : 'Not set');
  console.log('  DATABASE_URL:', process.env.DATABASE_URL ? 'Set' : 'Not set');
}