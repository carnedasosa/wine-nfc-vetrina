import { beforeEach, describe, expect, it } from 'vitest';
import { createDemoBackend, DEMO_OTP, DEMO_USER } from '../demo/backend.mjs';
import { wines } from '../demo/catalogo.mjs';

const vote = (extra = {}) => ({ eventId: 'demo', wineId: wines[0].id, acidita: 4, corpo: 5, persistenza: 3, emozione: 'Energia', baseVersion: 0, idempotencyKey: 'k1', ...extra });
let storage, backend;
beforeEach(() => {
  const data = new Map();
  storage = { getItem: key => data.get(key) ?? null, setItem: (key, value) => data.set(key, value) };
  backend = createDemoBackend({ storage });
});

describe('backend della demo', () => {
  it('percorso completo: catalogo, assaggio, Wine DNA', () => {
    expect(backend.handle('GET', '/api/wines?eventId=demo').body.wines).toHaveLength(12);
    expect(backend.handle('POST', '/api/dna', { eventId: 'demo' }).body.stats).toBeNull();
    expect(backend.handle('POST', '/api/tastings', vote())).toMatchObject({ status: 201, body: { version: 1 } });
    const dna = backend.handle('POST', '/api/dna', { eventId: 'demo' }).body;
    expect(dna.stats).toMatchObject({ assaggiCount: 1, averages: { acidita: 4, corpo: 5, persistenza: 3 }, topEmo: ['Energia'] });
    expect(dna.dnaText).toContain('acidità 4/5');
  });

  it('come il server: ripetere la stessa richiesta non duplica, cambiarla è un conflitto', () => {
    const first = backend.handle('POST', '/api/tastings', vote());
    const replay = backend.handle('POST', '/api/tastings', vote());
    expect(replay.body).toEqual(first.body);
    expect(replay.headers['Idempotency-Replayed']).toBe('true');
    expect(backend.handle('POST', '/api/tastings', vote({ acidita: 1 })).body.code).toBe('IDEMPOTENCY_CONFLICT');
    expect(backend.handle('GET', '/api/tastings').body).toHaveLength(1);
  });

  it('come il server: una versione superata viene rifiutata', () => {
    backend.handle('POST', '/api/tastings', vote());
    expect(backend.handle('POST', '/api/tastings', vote({ idempotencyKey: 'k2' }))).toMatchObject({ status: 409, body: { code: 'TASTING_VERSION_CONFLICT' } });
    expect(backend.handle('POST', '/api/tastings', vote({ idempotencyKey: 'k2', baseVersion: 1 })).body.version).toBe(2);
  });

  it('rifiuta valori fuori scala, emozioni sconosciute, altri vini e altri eventi', () => {
    for (const bad of [{ acidita: 6 }, { corpo: '3' }, { emozione: 'Noia' }]) expect(backend.handle('POST', '/api/tastings', vote(bad)).status).toBe(400);
    expect(backend.handle('POST', '/api/tastings', vote({ wineId: 'altro' })).status).toBe(404);
    expect(backend.handle('POST', '/api/tastings', vote({ eventId: 'altro' })).status).toBe(404);
    expect(backend.handle('GET', '/api/wines?eventId=altro').status).toBe(404);
  });

  it('dopo l’uscita chiede l’accesso, e non conserva l’email scritta', () => {
    backend.handle('POST', '/api/tastings', vote());
    expect(backend.handle('POST', '/api/auth/logout').status).toBe(204);
    expect(backend.handle('GET', '/api/tastings').status).toBe(401);
    expect(backend.handle('POST', '/api/auth/verify-otp', { nome: 'Ada', email: 'scritta@example.test', token: '000000' }).status).toBe(401);
    expect(backend.handle('POST', '/api/auth/verify-otp', { nome: 'Ada', email: 'scritta@example.test', token: DEMO_OTP }).body.user).toEqual({ ...DEMO_USER, nome: 'Ada' });
    expect(storage.getItem('vino-demo:v1')).not.toContain('scritta@');
    expect(createDemoBackend({ storage }).handle('GET', '/api/tastings').body).toHaveLength(1);
  });

  it('in classifica si entra solo con consenso e almeno un assaggio', () => {
    const mine = () => backend.handle('GET', '/api/leaderboard?page=1&limit=50').body.filter(row => row.isCurrentUser);
    backend.handle('PUT', '/api/participation', { nickname: 'Prova', consensoLeaderboard: true });
    expect(mine()).toEqual([]);
    backend.handle('POST', '/api/tastings', vote());
    expect(mine()).toMatchObject([{ nome: 'Prova', tastingsCount: 1 }]);
    backend.handle('PUT', '/api/participation', { nickname: 'Prova', consensoLeaderboard: false });
    expect(mine()).toEqual([]);
  });
});
