import fs from 'fs';
import dotenv from 'dotenv';
import logger from './logger';
import { usePostgres } from './db-provider';

dotenv.config();

interface EnvVar {
  name: string;
  required: boolean;
  description: string;
  validate?: (value: string) => boolean;
  errorMessage?: string;
}

/** A PostgreSQL address with a host and a database name. Says yes or no, and never repeats the address. */
export function isPostgresUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return ['postgresql:', 'postgres:'].includes(url.protocol) && url.hostname !== '' && url.pathname.length > 1;
  } catch {
    return false;
  }
}

const isProduction = process.env.NODE_ENV === 'production';

/**
 * Environment variable validation schema
 */
const envSchema: EnvVar[] = [
  {
    name: 'NODE_ENV',
    required: true,
    description: 'Node environment (development, production, test)',
    validate: (value) => ['development', 'production', 'test'].includes(value),
    errorMessage: 'NODE_ENV must be one of: development, production, test'
  },
  {
    name: 'SUKAAN_DB',
    required: isProduction,
    description: 'Which database this server uses: postgres. Only outside production also mongo (the default when it is not set)',
    validate: (value) => (isProduction ? ['postgres'] : ['postgres', 'mongo']).includes(value.toLowerCase()),
    errorMessage: isProduction ? 'SUKAAN_DB must be postgres: production does not run on MongoDB' : 'SUKAAN_DB must be postgres or mongo'
  },
  // Only the address of the database in use is asked for: a PostgreSQL server needs no MongoDB address.
  usePostgres || isProduction
    ? {
        name: 'DATABASE_URL_POSTGRES',
        required: true,
        description: 'PostgreSQL database address (SUKAAN_DB is postgres)',
        validate: isPostgresUrl,
        errorMessage:
          'DATABASE_URL_POSTGRES must be a PostgreSQL address with a host and a database name (postgresql://...); encode special characters in its password'
      }
    : {
        name: 'DATABASE_URL',
        required: true,
        description: 'MongoDB database address. On a PostgreSQL server set SUKAAN_DB to postgres instead',
        validate: (value) => value.startsWith('mongodb://') || value.startsWith('mongodb+srv://'),
        errorMessage: 'DATABASE_URL must be a valid MongoDB connection string (mongodb:// or mongodb+srv://)'
      },
  {
    name: 'JWT_SECRET_KEY',
    required: true,
    description: 'JWT secret key for token signing',
    // The sample in .env.example is public, so a production server must not sign logins with it.
    validate: (value) => value.length >= 32 && !(process.env.NODE_ENV === 'production' && value.startsWith('your-super-secret')),
    errorMessage: 'JWT_SECRET_KEY must be at least 32 characters long and not the sample from .env.example'
  },
  {
    name: 'PORT',
    required: false,
    description: 'Server port number',
    validate: (value) => {
      const port = parseInt(value, 10);
      return !isNaN(port) && port > 0 && port < 65536;
    },
    errorMessage: 'PORT must be a valid port number (1-65535)'
  },
  {
    name: 'FRONTEND_URL',
    required: process.env.NODE_ENV === 'production',
    description: 'Frontend application URL',
    validate: (value) => {
      try {
        new URL(value);
        return true;
      } catch {
        return false;
      }
    },
    errorMessage: 'FRONTEND_URL must be a valid URL'
  },
  {
    name: 'ADMIN_URL',
    required: false,
    description: 'Admin panel URL',
    validate: (value) => {
      try {
        new URL(value);
        return true;
      } catch {
        return false;
      }
    },
    errorMessage: 'ADMIN_URL must be a valid URL'
  },
  // Optional but recommended
  {
    name: 'DO_SPACES_ENDPOINT',
    required: false,
    description: 'DigitalOcean Spaces endpoint',
  },
  {
    name: 'DO_SPACES_ACCESS_KEY_ID',
    required: false,
    description: 'DigitalOcean Spaces access key ID',
  },
  {
    name: 'DO_SPACES_SECRET_ACCESS_KEY',
    required: false,
    description: 'DigitalOcean Spaces secret access key',
  },
  {
    name: 'DO_SPACES_BUCKET',
    required: false,
    description: 'DigitalOcean Spaces bucket name',
  },
  {
    name: 'SMTP_HOST',
    required: false,
    description: 'Legacy SMTP host (company email uses Resend)',
  },
  {
    name: 'SMTP_CA_FILE',
    required: false,
    description: 'A file with the authority of a mail server that is not signed by a public one',
    validate: (value) => {
      try {
        fs.accessSync(value, fs.constants.R_OK);
        return true;
      } catch {
        return false;
      }
    },
    errorMessage: 'SMTP_CA_FILE names a file that cannot be read',
  },
  {
    name: 'EMAIL_USER',
    required: false,
    description: 'Legacy system email username (OTP may use EMAIL_SEND)',
  },
  {
    name: 'EMAIL_PASS',
    required: false,
    description: 'Legacy system email password',
  },
  {
    name: 'REDIS_URL',
    required: false,
    description: 'Redis connection URL for distributed rate limiting',
    validate: (value) => {
      try {
        new URL(value);
        return value.startsWith('redis://') || value.startsWith('rediss://');
      } catch {
        return false;
      }
    },
    errorMessage: 'REDIS_URL must be a valid Redis connection string (redis:// or rediss://)'
  },
  {
    name: 'GEMINI_API_KEY',
    required: false,
    description: 'Google Gemini API key for admin AI chat',
    validate: (value) => value.trim().length >= 20,
    errorMessage: 'GEMINI_API_KEY appears invalid (too short)'
  },
  {
    name: 'GEMINI_MODEL',
    required: false,
    description: 'Gemini model name (default gemini-flash-latest)',
  },
  {
    name: 'SMS_CREDENTIALS_KEY',
    required: false,
    description:
      'Secret used to encrypt Hormuud API passwords at rest (any length; hashed to AES-256 key)',
  },
  {
    name: 'API_DOCS',
    required: false,
    description: 'Whether /docs shows the API document: on or off. Unset, it is shown outside production only.',
    validate: (value) => ['on', 'off'].includes(value.trim().toLowerCase()),
    errorMessage: 'API_DOCS must be on or off',
  },
  {
    name: 'API_PUBLIC_URL',
    required: false,
    description:
      'Public base URL of this API (for SMS DLR webhook hints), e.g. https://api.example.com',
    validate: (value) => {
      try {
        new URL(value);
        return true;
      } catch {
        return false;
      }
    },
    errorMessage: 'API_PUBLIC_URL must be a valid URL',
  },
];

/**
 * Validate all required environment variables
 * Throws error if validation fails
 */
export function validateEnvironmentVariables(): void {
  const errors: string[] = [];
  const warnings: string[] = [];

  for (const envVar of envSchema) {
    const value = process.env[envVar.name];

    // Check if required variable is missing
    if (envVar.required && !value) {
      errors.push(
        `❌ Missing required environment variable: ${envVar.name}\n` +
        `   Description: ${envVar.description}`
      );
      continue;
    }

    // Skip validation if variable is not set and not required
    if (!value) {
      continue;
    }

    // Run custom validation if provided
    if (envVar.validate && !envVar.validate(value)) {
      const errorMsg = envVar.errorMessage || `Invalid value for ${envVar.name}`;
      errors.push(
        `❌ ${errorMsg}\n` +
        `   Variable: ${envVar.name}\n` +
        `   Description: ${envVar.description}`
      );
    }
  }

  // Log warnings for optional but recommended variables in production
  if (process.env.NODE_ENV === 'production') {
    const recommendedVars = ['FRONTEND_URL', 'ADMIN_URL', 'GEMINI_API_KEY'];
    for (const varName of recommendedVars) {
      if (!process.env[varName]) {
        warnings.push(`⚠️  Recommended variable not set: ${varName}`);
      }
    }
  }

  // Log warnings
  if (warnings.length > 0) {
    logger.warn('Environment variable warnings:');
    warnings.forEach(warning => logger.warn(warning));
  }

  // Throw error if validation fails
  if (errors.length > 0) {
    logger.error('Environment variable validation failed:');
    errors.forEach(error => logger.error(error));
    logger.error('\nPlease fix the above errors before starting the server.');
    process.exit(1);
  }

  logger.success('✅ All environment variables validated successfully');
}

/**
 * Get validated environment variable
 */
export function getEnvVar(name: string, defaultValue?: string): string {
  const value = process.env[name];
  
  if (!value && defaultValue === undefined) {
    throw new Error(`Environment variable ${name} is not set and no default value provided`);
  }
  
  return value || defaultValue!;
}

