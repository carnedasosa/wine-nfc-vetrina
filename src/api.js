// ═══════════════════════════════════════════════════
// API — client HTTP same-origin con sessione a cookie
// ═══════════════════════════════════════════════════

import { captureSession, isCurrentSession } from './state.js';
import { notifySessionChanged, withSessionLock } from './session-sync.js';

const CSRF_COOKIE_NAMES = Object.freeze(['__Host-vino-csrf', 'vino_csrf']);
const CSRF_HEADER_NAME = 'X-CSRF-Token';
const UNSAFE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

let refreshInFlight = null;
let logoutInFlight = null;

function assertRequestContext(context, allowDuringLogout = false) {
  if (!isCurrentSession(context) || (logoutInFlight && !allowDuringLogout)) {
    throw new ApiError('La sessione è cambiata. Ripeti l’operazione.', 0, { code: 'SESSION_CHANGED' });
  }
}

const NETWORK_ERROR_MESSAGE = 'Connessione assente o lenta. Riprova.';

export class ApiError extends Error {
  constructor(message, status, data = {}, retryAfter = 0) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
    this.retryAfter = retryAfter;
  }
}

function mapTasting(tasting) {
  assertTasting(tasting);
  if (!tasting.wine || typeof tasting.wine.id !== 'string') {
    throw new ApiError('Risposta degli assaggi non valida. Riprova.', 502);
  }
  return {
    vino: tasting.wine,
    version: tasting.version,
    acidita: tasting.acidita,
    corpo: tasting.corpo,
    persistenza: tasting.persistenza,
    emozione: tasting.emozione,
    timestamp: new Date(tasting.createdAt)
  };
}

function assertTasting(tasting) {
  if (!tasting || !Number.isInteger(tasting.version) || tasting.version < 1
    || !['acidita', 'corpo', 'persistenza'].every(field => Number.isInteger(tasting[field]) && tasting[field] >= 1 && tasting[field] <= 5)
    || typeof tasting.emozione !== 'string') {
    throw new ApiError('Risposta del voto non valida. Riprova.', 502);
  }
}

function getCookie(name) {
  const prefix = `${encodeURIComponent(name)}=`;
  const cookie = document.cookie
    .split(';')
    .map(part => part.trim())
    .find(part => part.startsWith(prefix));

  if (!cookie) return '';

  try {
    return decodeURIComponent(cookie.slice(prefix.length));
  } catch {
    return '';
  }
}

async function readResponse(response) {
  if (response.status === 204) return null;

  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) return null;
  return response.json().catch(() => null);
}

function buildHeaders(method, body, suppliedHeaders = {}) {
  const headers = new Headers(suppliedHeaders);
  headers.set('Accept', 'application/json');

  if (body !== undefined && body !== null && !(body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }

  if (UNSAFE_METHODS.has(method)) {
    const csrfToken = CSRF_COOKIE_NAMES.map(getCookie).find(Boolean);
    if (csrfToken) headers.set(CSRF_HEADER_NAME, csrfToken);
  }

  return headers;
}

async function rawFetch(path, options = {}) {
  const method = (options.method || 'GET').toUpperCase();
  const body = options.body;
  const requestBody = body !== undefined
    && body !== null
    && !(body instanceof FormData)
    && typeof body !== 'string'
    ? JSON.stringify(body)
    : body;

  const timeoutMs = options.timeoutMs || 15000;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetch(path, {
      ...options,
      method,
      body: requestBody,
      credentials: 'include',
      headers: buildHeaders(method, body, options.headers),
      signal: controller.signal
    });
  } catch (error) {
    // Safari ("Load failed"), Chrome ("Failed to fetch") e il timeout locale diventano un unico messaggio italiano.
    if (error?.name === 'TypeError' || error?.name === 'AbortError') {
      throw new ApiError(NETWORK_ERROR_MESSAGE, 0, { code: 'NETWORK_ERROR' });
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}

async function refreshSession() {
  if (logoutInFlight) return false;
  if (!CSRF_COOKIE_NAMES.some(name => getCookie(name))) return false;
  if (!refreshInFlight) {
    const context = captureSession();
    refreshInFlight = withSessionLock(() => {
      assertRequestContext(context);
      return rawFetch('/api/auth/refresh', { method: 'POST' });
    })
      .then(async response => {
        if (response.ok) return true;
        const data = await readResponse(response);
        if (response.status === 401 || response.status === 403) return false;
        throw new ApiError(
          data?.message || 'Rinnovo della sessione non disponibile',
          response.status,
          data || {}
        );
      })
      .finally(() => {
        refreshInFlight = null;
      });
  }

  return refreshInFlight;
}

function announceExpiredSession() {
  window.dispatchEvent(new CustomEvent('vino:session-expired'));
}

const MAX_RETRIES = 3;
function isIdempotent(method, body) {
  return method === 'GET' || (method === 'POST' && body && body.idempotencyKey);
}

async function request(path, options = {}, config = {}) {
  const context = captureSession();
  // Anche i retry mantengono il proprietario originale, indipendentemente dai cookie.
  if (context.userId && !path.startsWith('/api/auth/')) {
    const headers = new Headers(options.headers);
    headers.set('X-Vino-User', context.userId);
    options = { ...options, headers };
  }
  const assertCurrent = () => assertRequestContext(context, config.allowDuringLogout);
  const {
    retryAuth = true,
    announceAuthFailure = true
  } = config;

  const method = (options.method || 'GET').toUpperCase();
  const idempotent = isIdempotent(method, options.body);
  
  let retries = idempotent ? MAX_RETRIES : 0;
  let delay = 1000;
  let response;
  let lastError;

  while (true) {
    response = undefined;
    try {
      assertCurrent();
      response = await rawFetch(path, options);
      assertCurrent();

      if (response.status === 401 && retryAuth) {
        const refreshed = await refreshSession();
        assertCurrent();
        if (refreshed) response = await rawFetch(path, options);
        assertCurrent();
      }
      
      if (response.ok || (response.status >= 400 && response.status < 500 && response.status !== 408 && response.status !== 429)) {
        break; 
      }
      lastError = new Error(`HTTP Error ${response.status}`);
    } catch (err) {
      lastError = err;
      if (retries === 0 || err.data?.code !== 'NETWORK_ERROR') {
        throw err;
      }
    }

    if (retries > 0) {
      const retryAfter = response?.headers.get('Retry-After');
      const retryMs = retryAfter && /^\d+$/.test(retryAfter) ? Number(retryAfter) * 1000 : 0;
      // Le attese lunghe vengono mostrate all'utente, senza tenere aperta la richiesta.
      if (retryMs > 5000) break;
      retries--;
      await new Promise(r => setTimeout(r, Math.max(delay, retryMs)));
      delay *= 2;
    } else {
      if (!response) throw lastError || new Error('Request failed');
      break;
    }
  }

  const data = await readResponse(response);
  assertCurrent();

  if (!response.ok) {
    if (data?.code === 'SESSION_CHANGED') announceExpiredSession();
    if (response.status === 401 && announceAuthFailure) {
      announceExpiredSession();
    }

    const wait = response.headers.get('Retry-After');
    const message = (data?.message || data?.error || 'Richiesta non riuscita') + (response.status === 429 && wait ? ' Attendi ' + wait + ' secondi.' : '');
    throw new ApiError(message, response.status, data || {}, wait && /^\d+$/.test(wait) ? Number(wait) : 0);
  }

  return config.transformResponse ? config.transformResponse(data, response) : data;
}

export const API = {
  async getWines(eventId) {
    return request(`/api/wines${eventId ? `?eventId=${encodeURIComponent(eventId)}` : ''}`, {}, {
      retryAuth: false,
      announceAuthFailure: false
    });
  },

  async requestOtp(email) {
    return request('/api/auth/request-otp', {
      method: 'POST',
      body: { email }
    }, {
      retryAuth: false,
      announceAuthFailure: false
    });
  },

  async exchangeTokens(accessToken, refreshToken) {
    const context = captureSession();
    return withSessionLock(async () => {
      assertRequestContext(context);
      const result = await request('/api/auth/exchange', {
        method: 'POST',
        body: { accessToken, refreshToken }
      }, {
        retryAuth: false,
        announceAuthFailure: false
      });
      notifySessionChanged();
      return result;
    });
  },

  async verifyOtp(nome, email, token) {
    const context = captureSession();
    return withSessionLock(async () => {
      assertRequestContext(context);
      const result = await request('/api/auth/verify-otp', {
        method: 'POST',
        body: { nome, email, token }
      }, {
        retryAuth: false,
        announceAuthFailure: false
      });
      notifySessionChanged();
      return result;
    });
  },

  async getSession() {
    return request('/api/auth/session', {}, {
      retryAuth: true,
      announceAuthFailure: false
    });
  },

  async logout() {
    if (!logoutInFlight) {
      const context = captureSession();
      logoutInFlight = (async () => {
        // Attendere le intestazioni del refresh già avviato: il logout deve
        // cancellare i cookie dopo l'eventuale risposta che li rinnova.
        await refreshInFlight?.catch(() => {});
        assertRequestContext(context, true);
        return withSessionLock(async () => {
          assertRequestContext(context, true);
          const result = await request('/api/auth/logout', { method: 'POST' }, {
            retryAuth: false, announceAuthFailure: false, allowDuringLogout: true
          });
          notifySessionChanged();
          return result;
        });
      })().finally(() => { logoutInFlight = null; });
    }
    return logoutInFlight;
  },

  async updateUser(id, nome) {
    return request(`/api/users/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: { nome }
    });
  },

  async getTastings(eventId) {
    const url = eventId ? `/api/tastings?eventId=${encodeURIComponent(eventId)}` : '/api/tastings';
    const tastings = await request(url);
    if (!Array.isArray(tastings)) throw new ApiError('Risposta degli assaggi non valida. Riprova.', 502);
    return tastings.map(mapTasting);
  },

  async saveTasting(payload) {
    return request('/api/tastings', {
      method: 'POST',
      body: payload
    }, {
      transformResponse: (data, response) => {
        assertTasting(data);
        return { ...data, replayed: response.headers.get('Idempotency-Replayed') === 'true' };
      }
    });
  },

  async getDNA(eventId) {
    return request('/api/dna', {
      method: 'POST',
      body: { eventId }
    });
  },

  async getParticipation(eventId) {
    return request(`/api/participation?eventId=${encodeURIComponent(eventId)}`);
  },

  async saveParticipation(body) {
    return request('/api/participation', { method: 'PUT', body });
  },

  async getLeaderboard(eventId, page = 1, limit = 50) {
    return request(`/api/leaderboard?eventId=${encodeURIComponent(eventId)}&page=${page}&limit=${limit}`);
  }
};
