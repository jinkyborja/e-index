export class ApiError extends Error {
  constructor(message, code = 'API_ERROR', status = 0, details = null) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

const SESSION_EXPIRED_MESSAGE = 'Your session has expired. Sign in again.';
let sessionExpiredHandler = () => false;

// The handler returns true when it closed an open portal.
export function onSessionExpired(handler) {
  sessionExpiredHandler = handler;
}

export async function apiRequest(path, { method = 'GET', body } = {}) {
  let response;
  try {
    response = await fetch(path, {
      method,
      credentials: 'include',
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
  } catch {
    throw new ApiError('Unable to connect to the E-Index server.', 'NETWORK_ERROR');
  }

  const isJson = response.headers.get('content-type')?.includes('application/json');
  const payload = isJson ? await response.json() : null;
  if (!response.ok) {
    const expired = payload?.error?.code === 'UNAUTHENTICATED' && sessionExpiredHandler();
    throw new ApiError(
      (expired && SESSION_EXPIRED_MESSAGE) || payload?.error?.message || 'The request could not be completed.',
      payload?.error?.code || 'API_ERROR',
      response.status,
      payload?.error?.details || null
    );
  }

  return payload;
}
