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

const expectedFormats = {
  NODE_ENV: 'must be development, test or production',
  PORT: 'must be a number from 1 to 65535',
  DB_CONNECT_TIMEOUT_MS: 'must be a number from 1000 to 120000',
  JWT_SECRET: 'must be at least 32 characters',
  BREVO_SENDER_EMAIL: 'must be a plain email address, without a name or quotes',
  FRONTEND_URL: 'must be a full URL starting with https://',
  SESSION_TTL_DAYS: 'must be a whole number above 0',
  REMEMBER_SESSION_TTL_DAYS: 'must be a whole number above 0'
};

// Hosting dashboards often keep stray spaces and blank entries. Blank means
// "not set", except for the origin lists, where it is reported as a mistake.
const source = {};
for (const name of Object.keys(envSchema.shape)) {
  const value = process.env[name]?.trim();
  if (value || (value === '' && ['CORS_ORIGINS', 'FRONTEND_ORIGINS'].includes(name))) source[name] = value;
}

// Problems name the variable and the expected format, never the value.
const parsed = envSchema.safeParse(source);
const invalidNames = parsed.success ? [] : [...new Set(parsed.error.issues.map(issue => String(issue.path[0])))];
const problems = [
  ...missingRequiredEnvironment(source).map(name => `${name} is missing`),
  ...invalidNames.map(name => `${name}: ${name === 'DATABASE_URL'
    ? databaseUrlProblem(source.DATABASE_URL)
    : expectedFormats[name] ?? 'has an invalid value'}`)
];
if (problems.length) {
  throw new Error(`Invalid server environment configuration. ${problems.join('; ')}.`);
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
  throw new Error(`${parsed.data.CORS_ORIGINS === undefined ? 'FRONTEND_ORIGINS' : 'CORS_ORIGINS'} must contain at least one origin`);
}
