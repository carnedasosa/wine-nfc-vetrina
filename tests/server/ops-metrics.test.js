import { describe, expect, it, vi } from 'vitest';

const fs = require('node:fs');
const path = require('node:path');
const { metricField, metricKeys, recordOutcome, withOpsMetrics } = require('../../server/lib/ops-metrics');

const ENV = { OPS_METRICS_ENABLED: 'true', VERCEL_ENV: 'production', UPSTASH_REDIS_REST_URL: 'https://redis.example.test/', UPSTASH_REDIS_REST_TOKEN: 'token' };
const AT = new Date('2026-10-25T10:15:30Z');
const response = () => ({ statusCode: 200, status(n) { this.statusCode = n; return this; }, json(body) { this.body = body; return this; } });
const enable = () => {
  for (const [key, value] of Object.entries(ENV)) vi.stubEnv(key, value);
  const fetchMock = vi.fn(async () => new Response('[]'));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};
const sentField = fetchMock => JSON.parse(fetchMock.mock.calls[0][1].body)[0][2];

describe('registratore degli esiti API', () => {
  it('compone campo e chiavi senza dati della richiesta', () => {
    expect(metricField('tastings', 201, 'TASTING_SAVED')).toBe('tastings|201|TASTING_SAVED');
    expect(metricField('tastings', 503, 'messaggio libero <x>')).toBe('tastings|503|-');
    expect(metricField('tastings', undefined, undefined)).toBe('tastings|0|-');
    expect(metricKeys('production', AT)).toEqual({
      minute: 'vino:ops:v1:production:m:202610251015',
      hour: 'vino:ops:v1:production:h:2026102510'
    });
  });

  it('invia una sola pipeline con i contatori al minuto e all’ora', async () => {
    const fetchImpl = vi.fn(async () => new Response('[]'));
    await recordOutcome('auth/request-otp', 202, 'OTP_REQUEST_ACCEPTED', { env: ENV, fetchImpl, now: AT, schedule: () => {} });
    expect(fetchImpl).toHaveBeenCalledOnce();
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe('https://redis.example.test/pipeline');
    expect(init.headers.Authorization).toBe('Bearer token');
    expect(JSON.parse(init.body)).toEqual([
      ['HINCRBY', 'vino:ops:v1:production:m:202610251015', 'auth/request-otp|202|OTP_REQUEST_ACCEPTED', '1'],
      ['EXPIRE', 'vino:ops:v1:production:m:202610251015', '172800'],
      ['HINCRBY', 'vino:ops:v1:production:h:2026102510', 'auth/request-otp|202|OTP_REQUEST_ACCEPTED', '1'],
      ['EXPIRE', 'vino:ops:v1:production:h:2026102510', '691200']
    ]);
  });

  it('è spento finché OPS_METRICS_ENABLED non vale true (quota Upstash)', () => {
    const fetchImpl = vi.fn();
    for (const value of [undefined, '', 'false', '1', 'TRUE']) {
      expect(recordOutcome('wines', 200, undefined, { env: { ...ENV, OPS_METRICS_ENABLED: value }, fetchImpl })).toBeUndefined();
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('non registra nulla in locale, nei test o senza Upstash', () => {
    const fetchImpl = vi.fn();
    for (const env of [{ ...ENV, VERCEL_ENV: '' }, { ...ENV, VERCEL_ENV: 'development' }, { ...ENV, UPSTASH_REDIS_REST_TOKEN: '' }]) {
      expect(recordOutcome('wines', 200, undefined, { env, fetchImpl })).toBeUndefined();
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('separa le chiavi di Preview da quelle di Production', async () => {
    const fetchImpl = vi.fn(async () => new Response('[]'));
    await recordOutcome('wines', 200, undefined, { env: { ...ENV, VERCEL_ENV: 'preview' }, fetchImpl, now: AT, schedule: () => {} });
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body)[0][1]).toBe('vino:ops:v1:preview:m:202610251015');
  });

  it('non propaga errori di rete né di waitUntil', async () => {
    await expect(recordOutcome('wines', 200, undefined, { env: ENV, fetchImpl: async () => { throw new Error('rete'); }, schedule: () => {} })).resolves.toBeUndefined();
    await expect(recordOutcome('wines', 200, undefined, { env: ENV, fetchImpl: async () => new Response('[]'), schedule: () => { throw new Error('nessun contesto'); } })).resolves.toBeUndefined();
  });

  it('interrompe dopo 1,5 s una chiamata che non risponde', async () => {
    vi.useFakeTimers();
    let signal;
    const fetchImpl = vi.fn((url, init) => new Promise((resolve, reject) => {
      signal = init.signal;
      init.signal.addEventListener('abort', () => reject(new Error('abort')));
    }));
    const pending = recordOutcome('wines', 200, undefined, { env: ENV, fetchImpl, schedule: () => {} });
    await vi.advanceTimersByTimeAsync(1500);
    await expect(pending).resolves.toBeUndefined();
    expect(signal.aborted).toBe(true);
  });
});

describe('withOpsMetrics', () => {
  it('lascia invariati risultato, corpo e res.json e registra stato e codice', async () => {
    const fetchMock = enable();
    const res = response();
    const original = res.json;
    const handler = withOpsMetrics('tastings', async (req, r) => r.status(409).json({ code: 'TASTING_VERSION_CONFLICT', message: 'x' }));
    expect(await handler({}, res)).toBe(res);
    expect(res.body).toEqual({ code: 'TASTING_VERSION_CONFLICT', message: 'x' });
    expect(res.json).toBe(original);
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    expect(sentField(fetchMock)).toBe('tastings|409|TASTING_VERSION_CONFLICT');
  });

  it('rilancia le eccezioni dell’handler e le conta come 500', async () => {
    const fetchMock = enable();
    const handler = withOpsMetrics('dna', async () => { throw new TypeError('boom'); });
    await expect(handler({}, response())).rejects.toThrow('boom');
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    expect(sentField(fetchMock)).toBe('dna|500|UNCAUGHT');
  });

  it('rifiuta route non valide', () => {
    expect(() => withOpsMetrics('/api/x?y', async () => {})).toThrow(TypeError);
  });

  it('avvolge ogni handler in api/ con la route del suo file', () => {
    const files = [];
    const walk = directory => {
      for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        const full = path.join(directory, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name.endsWith('.js')) files.push(full);
      }
    };
    walk(path.resolve('server/api'));
    expect(files).toHaveLength(13);
    for (const file of files) {
      const route = path.relative(path.resolve('server/api'), file).replace(/\\/g, '/').replace(/\.js$/, '').replace('[id]', 'id');
      expect(require(file).opsRoute, file).toBe(route);
    }
  });
});
