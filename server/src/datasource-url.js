import { env } from './env.js';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
// Supabase's session pooler allows few connections per project, and Prisma's
// default grows with the CPU count of the host. Set connection_limit in
// DATABASE_URL to override this.
const DEFAULT_CONNECTION_LIMIT = '5';

export function buildDatasourceUrl(config) {
  const url = new URL(config.DATABASE_URL);

  if (!url.searchParams.has('sslmode') && !LOCAL_HOSTS.has(url.hostname)) {
    url.searchParams.set('sslmode', 'require');
  }
  if (!url.searchParams.has('connection_limit')) {
    url.searchParams.set('connection_limit', DEFAULT_CONNECTION_LIMIT);
  }
  url.searchParams.set('connect_timeout', String(Math.max(1, Math.ceil(config.DB_CONNECT_TIMEOUT_MS / 1000))));
  return url.toString();
}

export function getDatasourceUrl() {
  return buildDatasourceUrl(env);
}
