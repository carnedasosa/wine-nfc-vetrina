import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const prisma = require('../../server/lib/prisma');
const refreshHandler = require('../../server/api/auth/refresh');
const exchangeHandler = require('../../server/api/auth/exchange');
const { resetMemoryStoreForTests } = require('../../server/lib/rate-limit');

const SUBJECT = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';

function jwtPart(value) {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function accessToken() {
  const now = Math.floor(Date.now() / 1000);
  return [
    jwtPart({ alg: 'RS256', typ: 'JWT' }),
    jwtPart({
      iss: 'https://project.supabase.co/auth/v1',
      aud: 'authenticated',
      sub: SUBJECT,
      role: 'authenticated',
      iat: now - 10,
      exp: now + 600
    }),
    'provider-signature'
  ].join('.');
}

function responseDouble() {
  return {
    headers: {},
    statusCode: 200,
    payload: undefined,
    setHeader(name, value) { this.headers[name] = value; },
    getHeader(name) { return this.headers[name]; },
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.payload = payload; return this; },
    end() { return this; }
  };
}

function refreshRequest(options = {}) {
  const cookies = ['vino_csrf=csrf-value'];
  if (options.refreshCookie) cookies.push(`vino_refresh=${options.refreshCookie}`);
  return {
    method: 'POST',
    body: undefined,
    headers: {
      origin: 'https://app.example.test',
      host: 'app.example.test',
      'x-csrf-token': 'csrf-value',
      cookie: cookies.join('; ')
    },
    socket: { remoteAddress: options.ip || '203.0.113.30', encrypted: true }
  };
}

function exchangeRequest(body, options = {}) {
  return {
    method: 'POST',
    body,
    headers: {
      origin: 'https://app.example.test',
      host: 'app.example.test'
    },
    socket: { remoteAddress: options.ip || '203.0.113.40', encrypted: true }
  };
}

function providerJson(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' }
  });
}

function providerSessionFetch() {
  return vi.fn(async (input) => {
    const url = new URL(typeof input === 'string' ? input : input.url);
    if (url.pathname.endsWith('/token')) {
      return providerJson({ access_token: accessToken(), refresh_token: 'rotated-refresh', expires_in: 3600 });
    }
    if (url.pathname.endsWith('/user')) {
      return providerJson({ id: SUBJECT, email: 'ada@example.com', email_confirmed_at: '2026-01-01T00:00:00.000Z' });
    }
    throw new Error(`Percorso provider inatteso: ${url.pathname}`);
  });
}

describe('limiti di frequenza sugli endpoint di sessione', () => {
  beforeEach(() => {
    resetMemoryStoreForTests();
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('APP_ORIGIN', 'https://app.example.test');
    vi.stubEnv('SUPABASE_URL', 'https://project.supabase.co');
    vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_test');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  describe('POST /api/auth/refresh', () => {
    it('rinnova la sessione con il limitatore attivo (nessuna regressione)', async () => {
      vi.stubGlobal('fetch', providerSessionFetch());
      vi.spyOn(prisma.user, 'findUnique').mockResolvedValue({ id: USER_ID, nome: 'Ada', email: 'ada@example.com' });

      const res = responseDouble();
      await refreshHandler(refreshRequest({ refreshCookie: 'valid-refresh' }), res);

      expect(res.statusCode).toBe(200);
      expect(res.payload.user.id).toBe(USER_ID);
      expect(res.headers['RateLimit-Limit']).toBe('1200');
      expect(res.headers['Set-Cookie']).toBeDefined();
    });

    it('senza refresh cookie risponde 401 senza consumare il limite né chiamare il provider', async () => {
      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);

      const res = responseDouble();
      await refreshHandler(refreshRequest(), res);

      expect(res.statusCode).toBe(401);
      expect(res.payload.code).toBe('REFRESH_REQUIRED');
      expect(res.headers['RateLimit-Limit']).toBeUndefined();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('oltre il limite per IP risponde 429 senza contattare il provider', async () => {
      vi.stubEnv('RATE_LIMIT_AUTH_REFRESH_IP', '1');
      const fetchMock = vi.fn(async () => providerJson({ error_code: 'refresh_token_not_found' }, 401));
      vi.stubGlobal('fetch', fetchMock);

      const first = responseDouble();
      await refreshHandler(refreshRequest({ refreshCookie: 'garbage' }), first);
      expect(first.statusCode).toBe(401);
      expect(fetchMock).toHaveBeenCalledTimes(1);

      const blocked = responseDouble();
      await refreshHandler(refreshRequest({ refreshCookie: 'garbage' }), blocked);
      expect(blocked.statusCode).toBe(429);
      expect(blocked.payload.code).toBe('RATE_LIMITED');
      expect(fetchMock).toHaveBeenCalledTimes(1);

      // Un altro IP non è bloccato dal contatore del primo.
      const otherIp = responseDouble();
      await refreshHandler(refreshRequest({ refreshCookie: 'garbage', ip: '203.0.113.31' }), otherIp);
      expect(otherIp.statusCode).toBe(401);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  });

  describe('POST /api/auth/exchange', () => {
    it('oltre il limite per IP risponde 429 senza contattare il provider', async () => {
      vi.stubEnv('RATE_LIMIT_AUTH_EXCHANGE_IP', '2');
      const fetchMock = vi.fn(async () => providerJson({ error_code: 'bad_jwt' }, 401));
      vi.stubGlobal('fetch', fetchMock);

      for (let attempt = 0; attempt < 2; attempt += 1) {
        const res = responseDouble();
        await exchangeHandler(exchangeRequest({ accessToken: accessToken(), refreshToken: 'synthetic' }), res);
        expect(res.statusCode).toBe(401);
      }
      expect(fetchMock).toHaveBeenCalledTimes(2);

      const blocked = responseDouble();
      await exchangeHandler(exchangeRequest({ accessToken: accessToken(), refreshToken: 'synthetic' }), blocked);
      expect(blocked.statusCode).toBe(429);
      expect(blocked.payload.code).toBe('RATE_LIMITED');
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('rifiuta chiavi extra nel payload senza chiamare il provider né consumare il limite', async () => {
      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);

      const res = responseDouble();
      await exchangeHandler(exchangeRequest({
        accessToken: accessToken(),
        refreshToken: 'synthetic',
        userId: USER_ID
      }), res);

      expect(res.statusCode).toBe(400);
      expect(res.payload.code).toBe('VALIDATION_ERROR');
      expect(res.headers['RateLimit-Limit']).toBeUndefined();
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('rifiuta token oltre il tetto per campo e token con spazi', async () => {
      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);

      const oversized = responseDouble();
      await exchangeHandler(exchangeRequest({ accessToken: 'a'.repeat(8193), refreshToken: 'synthetic' }), oversized);
      expect(oversized.statusCode).toBe(400);
      expect(oversized.payload.code).toBe('VALIDATION_ERROR');

      const spaced = responseDouble();
      await exchangeHandler(exchangeRequest({ accessToken: accessToken(), refreshToken: 'two tokens' }), spaced);
      expect(spaced.statusCode).toBe(400);
      expect(spaced.payload.code).toBe('VALIDATION_ERROR');

      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('rifiuta token mancanti con lo stesso esito di prima della modifica (400)', async () => {
      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);

      const res = responseDouble();
      await exchangeHandler(exchangeRequest({ accessToken: accessToken() }), res);

      expect(res.statusCode).toBe(400);
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });
});
