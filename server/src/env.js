import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const serverDirectory = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(serverDirectory, '../../.env') });
dotenv.config({ path: path.resolve(serverDirectory, '../../src/.env') });

// Returns a reason that is safe to log. It must never include the value, and
// must not throw, because URL errors carry the full address and password.
export function databaseUrlProblem(value) {
  if (/^\s*["']|["']\s*$/.test(value)) return 'remove the quotes around it';
  if (/[<>]/.test(value)) return 'replace every <placeholder>';
  if (!/^postgres(ql)?:\/\//.test(value)) return 'it must start with postgresql://';
  if (!URL.canParse(value)) return 'it is not a valid URL; URL-encode special characters in the password';
  return null;
}

export function missingRequiredEnvironment(source) {
  const missing = [];
  if (!String(source.DATABASE_URL ?? '').trim()) missing.push('DATABASE_URL');
  if (!String(source.JWT_SECRET ?? '').trim()) missing.push('JWT_SECRET');
  return missing;
}

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  DATABASE_URL: z.string().refine(value => !value.trim() || !databaseUrlProblem(value)).optional(),
  DB_CONNECT_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(10000),
  JWT_SECRET: z.string().min(32).optional(),
  BREVO_API_KEY: z.string().min(1).optional(),
  BREVO_SENDER_EMAIL: z.string().email().optional(),
  BREVO_SENDER_NAME: z.string().min(1).default('E-Index'),
  FRONTEND_URL: z.string().url().optional().transform(value => value ? new URL(value).origin : undefined),
  CORS_ORIGINS: z.string().optional(),
  FRONTEND_ORIGINS: z.string().optional(),
  SESSION_TTL_DAYS: z.coerce.number().int().positive().default(1),
  REMEMBER_SESSION_TTL_DAYS: z.coerce.number().int().positive().default(30)
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  const invalidNames = [...new Set(parsed.error.issues.map(issue => issue.path[0]).filter(Boolean))];
  console.error(`Invalid environment variables: ${invalidNames.join(', ') || 'unknown'}`);
  if (invalidNames.includes('DATABASE_URL')) console.error(`DATABASE_URL: ${databaseUrlProblem(process.env.DATABASE_URL)}.`);
  throw new Error('Invalid server environment configuration.');
}

const missingNames = missingRequiredEnvironment(parsed.data);
if (missingNames.length) {
  console.error(`Missing required environment variables: ${missingNames.join(', ')}`);
  throw new Error('Required server environment configuration is missing.');
}

const configuredOrigins = parsed.data.CORS_ORIGINS
  ?? parsed.data.FRONTEND_ORIGINS
  ?? 'http://localhost:5173';
const allowedOrigins = new Set(configuredOrigins.split(',').map(origin => origin.trim()).filter(Boolean));
if (parsed.data.NODE_ENV !== 'production') {
  allowedOrigins.add('http://localhost:5173');
  allowedOrigins.add('http://127.0.0.1:5173');
}

export const env = {
  ...parsed.data,
  allowedOrigins: [...allowedOrigins]
};

if (env.allowedOrigins.length === 0) {
  throw new Error('FRONTEND_ORIGINS must contain at least one origin');
}
