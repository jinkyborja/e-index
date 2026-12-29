import { env } from './env.js';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
// Supabase's session pooler allows few connections per project, and Prisma's
// default grows with the CPU count of the host. Set connection_limit in
// DATABASE_URL to override this.
const DEFAULT_CONNECTION_LIMIT = '5';

export function buildDatasourceUrl(config) {
  let url;
  if (config.DATABASE_URL) {
    url = new URL(config.DATABASE_URL);
  } else {
    const username = encodeURIComponent(config.DB_USER);
    const password = encodeURIComponent(config.DB_PASSWORD);
    const database = encodeURIComponent(config.DB_NAME);
    url = new URL(`postgresql://${username}:${password}@${config.DB_HOST}:${config.DB_PORT}/${database}`);
  }

  if (config.DB_SSL) {
    url.searchParams.set('sslmode', 'require');
    url.searchParams.set('sslaccept', config.DB_SSL_REJECT_UNAUTHORIZED ? 'strict' : 'accept_invalid_certs');
  } else if (!url.searchParams.has('sslmode') && !LOCAL_HOSTS.has(url.hostname)) {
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
