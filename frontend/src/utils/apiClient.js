import { fetchWithAuth } from './apiAuth';

let queryCacheBridge = {
  clear: () => {}
};

export function registerQueryCacheBridge(bridge) {
  if (bridge && typeof bridge.clear === 'function') {
    queryCacheBridge = bridge;
  }
}

export function clearAdminQueryCache() {
  try {
    queryCacheBridge.clear();
  } catch {
    // Non-blocking cache cleanup
  }
}

export class ApiError extends Error {
  constructor(message, { status = 500, code = 'API_ERROR', data = null } = {}) {
    super(message || `Request failed (${status})`);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

function buildUrl(path, params) {
  if (!params || typeof params !== 'object') return path;
  const search = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '' || v === 'ALL') continue;
    search.set(k, String(v));
  }
  const qs = search.toString();
  if (!qs) return path;
  return path.includes('?') ? `${path}&${qs}` : `${path}?${qs}`;
}

/**
 * Shared Admin API client enforcing Authorization Bearer + x-workspace-id headers
 * and consistent error normalization for TanStack Query and imperative handlers.
 */
export async function apiRequest(path, options = {}) {
  const { params, rawResponse = false, token, ...fetchOpts } = options;
  const url = buildUrl(path, params);
  const isFormData = typeof FormData !== 'undefined' && fetchOpts.body instanceof FormData;
  const isPlainObjectBody =
    fetchOpts.body !== undefined &&
    fetchOpts.body !== null &&
    !isFormData &&
    typeof fetchOpts.body !== 'string';

  const body = isPlainObjectBody ? JSON.stringify(fetchOpts.body) : fetchOpts.body;

  const headers = {
    ...(!isFormData && body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(fetchOpts.headers || {})
  };

  const res = await fetchWithAuth(url, { ...fetchOpts, body, headers }, token);
  if (rawResponse) return res;

  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { success: res.ok, message: text || res.statusText };
  }

  if (!res.ok || json?.success === false) {
    throw new ApiError(json?.message || `Request failed (${res.status})`, {
      status: res.status,
      code: json?.code || (res.status === 403 ? 'FORBIDDEN' : 'API_ERROR'),
      data: json
    });
  }

  return json;
}

export const apiClient = {
  request: apiRequest,
  get: (path, options = {}) => apiRequest(path, { ...options, method: 'GET' }),
  post: (path, body, options = {}) => apiRequest(path, { ...options, method: 'POST', body }),
  put: (path, body, options = {}) => apiRequest(path, { ...options, method: 'PUT', body }),
  patch: (path, body, options = {}) => apiRequest(path, { ...options, method: 'PATCH', body }),
  del: (path, options = {}) => apiRequest(path, { ...options, method: 'DELETE' }),
  unwrap: async (path, options = {}) => {
    const json = await apiRequest(path, options);
    return json?.data !== undefined ? json.data : json;
  }
};

export default apiClient;
