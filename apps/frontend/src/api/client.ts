import { clearSession, getRefreshToken, getSession, setRefreshToken, setSession } from '../auth/session';

const API_BASE = '/api/v1';

export class ApiError extends Error {
  status: number;
  code?: string;
  fields?: Record<string, string>;

  constructor(status: number, message: string, code?: string, fields?: Record<string, string>) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

interface RequestOptions extends RequestInit {
  /** Attach the access token as a Bearer header. Defaults to true. */
  auth?: boolean;
  /** Skip the 401 refresh-and-retry cycle (used by the refresh call itself). */
  skipRefresh?: boolean;
}

/**
 * Reads the documented `{ error: { code, message, fields } }` envelope, and
 * falls back to Nest's default `{ message }` shape until the backend emits
 * the envelope everywhere (Story 9.2).
 */
async function parseError(res: Response): Promise<ApiError> {
  try {
    const body = (await res.json()) as {
      error?: { code?: string; message?: string; fields?: Record<string, string> };
      message?: string | string[];
    };
    if (body.error?.message) {
      return new ApiError(res.status, body.error.message, body.error.code, body.error.fields);
    }
    if (Array.isArray(body.message)) return new ApiError(res.status, body.message.join(', '));
    if (typeof body.message === 'string') return new ApiError(res.status, body.message);
  } catch {
    // response body wasn't JSON; fall through to the generic message
  }
  return new ApiError(res.status, `Request failed with status ${res.status}`);
}

let refreshPromise: Promise<string | null> | null = null;

async function refreshAccessToken(): Promise<string | null> {
  const refreshToken = getRefreshToken();
  if (!refreshToken) return null;

  // De-dupe concurrent 401s into a single refresh call so parallel requests
  // don't each rotate the refresh token and invalidate one another.
  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        const res = await fetch(`${API_BASE}/auth/refresh`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ refresh_token: refreshToken }),
        });
        if (!res.ok) {
          clearSession();
          return null;
        }
        const data = (await res.json()) as { accessToken: string; refreshToken: string };
        setRefreshToken(data.refreshToken);
        setSession({ accessToken: data.accessToken });
        return data.accessToken;
      } catch {
        clearSession();
        return null;
      } finally {
        refreshPromise = null;
      }
    })();
  }
  return refreshPromise;
}

/** Sends the request with auth and one silent refresh, and throws an ApiError unless it succeeded. */
async function send(path: string, options: RequestOptions = {}): Promise<Response> {
  const { auth = true, skipRefresh = false, headers, ...rest } = options;

  const doFetch = async () => {
    const accessToken = getSession().accessToken;
    const finalHeaders: HeadersInit = {
      'Content-Type': 'application/json',
      ...headers,
      ...(auth && accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
    };
    return fetch(`${API_BASE}${path}`, { ...rest, headers: finalHeaders });
  };

  let res = await doFetch();

  if (res.status === 401 && auth && !skipRefresh) {
    const newToken = await refreshAccessToken();
    if (newToken) res = await doFetch();
  }

  if (!res.ok) {
    throw await parseError(res);
  }

  return res;
}

export async function apiFetch<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const res = await send(path, options);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/** A file the server sends as an attachment, with the name it suggests. */
export async function apiDownload(path: string): Promise<{ blob: Blob; filename: string }> {
  const res = await send(path);
  const disposition = res.headers.get('Content-Disposition') ?? '';
  const filename = /filename="([^"]+)"/.exec(disposition)?.[1] ?? 'finpilot-data';
  return { blob: await res.blob(), filename };
}
