// Backend della demo: stessi percorsi, codici e regole di server/api, ma in memoria e nel browser.
// Nessuna rete. Lo stato passa da uno storage (sessionStorage nella pagina, una Map nei test).
import { buildSensoryStats, describeSensoryStats } from '../src/domain/sensory.mjs';
import { classifica, event, wines } from './catalogo.mjs';

export const DEMO_USER = Object.freeze({ id: 'demo-ospite', nome: 'Ospite', email: 'ospite@example.test' });
export const DEMO_OTP = '123456';

const STORAGE_KEY = 'vino-demo:v1';
const RATINGS = ['acidita', 'corpo', 'persistenza'];
const EMOTIONS = new Set(['Sorpresa', 'Nostalgia', 'Energia', 'Pace', 'Complessità', 'Radici']);

const initialState = () => ({
  signedIn: true,
  user: { ...DEMO_USER },
  tastings: [],
  requests: {},
  participation: { nickname: '', consensoLeaderboard: false }
});

const reply = (status, body = null, headers = {}) => ({ status, body, headers });
const fail = (status, code, message) => reply(status, { code, message, fields: {} });
const validName = value => typeof value === 'string' && value.trim().length > 0 && value.trim().length <= 60;
const isRating = value => Number.isInteger(value) && value >= 1 && value <= 5;

export function createDemoBackend({ storage, now = () => new Date() } = {}) {
  let state = read();

  function read() {
    try {
      const saved = JSON.parse(storage?.getItem(STORAGE_KEY) || 'null');
      if (saved && Array.isArray(saved.tastings) && saved.user?.id) return { ...initialState(), ...saved };
    } catch { /* Storage bloccato o dati illeggibili: si riparte da zero. */ }
    return initialState();
  }

  function write() {
    try { storage?.setItem(STORAGE_KEY, JSON.stringify(state)); } catch { /* Resta in memoria. */ }
  }

  const withWine = row => ({ ...row, wine: wines.find(wine => wine.id === row.wineId) });

  function saveTasting(input) {
    const { idempotencyKey, ...content } = input || {};
    if (!idempotencyKey || !RATINGS.every(field => isRating(content[field])) || !EMOTIONS.has(content.emozione)
      || !Number.isInteger(content.baseVersion)) {
      return fail(400, 'VALIDATION_ERROR', 'Controlla i dati inseriti');
    }
    const signature = JSON.stringify(content);
    const previous = state.requests[idempotencyKey];
    if (previous) {
      return previous.signature === signature
        ? reply(201, previous.response, { 'Idempotency-Replayed': 'true' })
        : fail(409, 'IDEMPOTENCY_CONFLICT', 'Questa richiesta è già stata utilizzata. Ricarica gli assaggi.');
    }
    if (content.eventId !== event.id) return fail(404, 'EVENT_NOT_AVAILABLE', 'Questo link appartiene a un altro evento');
    if (!wines.some(wine => wine.id === content.wineId)) {
      return fail(404, 'WINE_NOT_AVAILABLE', 'Questo vino non è disponibile per l’evento');
    }
    const index = state.tastings.findIndex(row => row.wineId === content.wineId);
    const current = state.tastings[index];
    if ((current?.version || 0) !== content.baseVersion) {
      return fail(409, 'TASTING_VERSION_CONFLICT', 'Il voto è stato aggiornato altrove. Ricarica gli assaggi prima di modificarlo.');
    }
    const saved = {
      id: `assaggio-${content.wineId}`,
      wineId: content.wineId,
      acidita: content.acidita,
      corpo: content.corpo,
      persistenza: content.persistenza,
      emozione: content.emozione,
      version: content.baseVersion + 1,
      createdAt: current?.createdAt || now().toISOString()
    };
    if (current) state.tastings[index] = saved;
    else state.tastings.push(saved);
    state.requests[idempotencyKey] = { signature, response: saved };
    write();
    return reply(201, saved, { 'Idempotency-Replayed': 'false' });
  }

  function dna() {
    if (!state.tastings.length) return reply(200, { dnaText: 'Nessun assaggio trovato.', fallback: true, stats: null });
    // Stessa funzione del server: qui manca solo la chiamata a Gemini.
    const stats = buildSensoryStats(state.tastings.map(withWine));
    return reply(200, { dnaText: describeSensoryStats(stats), fallback: true, demo: true, stats });
  }

  function leaderboard(params) {
    const page = Math.max(1, Number(params.get('page')) || 1);
    const limit = Math.min(100, Math.max(1, Number(params.get('limit')) || 50));
    const rows = classifica.map(row => ({ ...row, isCurrentUser: false }));
    if (state.participation.consensoLeaderboard && state.tastings.length) {
      rows.push({ nome: state.participation.nickname, tastingsCount: state.tastings.length, isCurrentUser: true });
    }
    rows.sort((a, b) => b.tastingsCount - a.tastingsCount);
    const offset = (page - 1) * limit;
    return reply(200, rows.slice(offset, offset + limit).map((row, index) => ({ rank: offset + index + 1, ...row })));
  }

  function handle(method, url, body) {
    const { pathname, searchParams } = new URL(url, 'https://demo.invalid');
    const route = `${method} ${pathname}`;

    if (route === 'GET /api/wines') {
      const requested = searchParams.get('eventId');
      if (requested && requested !== event.id) return fail(404, 'EVENT_NOT_AVAILABLE', 'Questo link appartiene a un altro evento');
      return reply(200, { event, wines });
    }
    if (route === 'POST /api/auth/request-otp') return reply(202, { code: 'OTP_REQUEST_ACCEPTED', message: 'Demo: nessuna email inviata.' });
    if (route === 'POST /api/auth/verify-otp') {
      if (body?.token !== DEMO_OTP) return fail(401, 'INVALID_OTP', `Codice non valido. Nella demo è ${DEMO_OTP}.`);
      // L'indirizzo scritto non serve e non viene conservato.
      state.signedIn = true;
      if (validName(body.nome)) state.user.nome = body.nome.trim();
      write();
      return reply(200, { user: { ...state.user } });
    }

    if (!state.signedIn) return fail(401, 'SESSION_REQUIRED', 'È necessario effettuare l’accesso');

    if (route === 'GET /api/auth/session') return reply(200, { user: { ...state.user } });
    if (route === 'POST /api/auth/logout') {
      state.signedIn = false;
      write();
      return reply(204);
    }
    if (route === 'GET /api/tastings') return reply(200, state.tastings.map(withWine));
    if (route === 'POST /api/tastings') return saveTasting(body);
    if (route === 'POST /api/dna') return dna();
    if (route === 'GET /api/leaderboard') return leaderboard(searchParams);
    if (route === 'GET /api/participation') return reply(200, { ...state.participation });
    if (route === 'PUT /api/participation') {
      if (body?.consensoLeaderboard && !validName(body.nickname)) return fail(400, 'VALIDATION_ERROR', 'Scegli un nickname da 1 a 60 caratteri');
      state.participation = body?.consensoLeaderboard
        ? { nickname: body.nickname.trim(), consensoLeaderboard: true }
        : { nickname: '', consensoLeaderboard: false };
      write();
      return reply(200, { ...state.participation });
    }
    if (route === `PUT /api/users/${DEMO_USER.id}`) {
      if (!validName(body?.nome)) return fail(400, 'VALIDATION_ERROR', 'Il nome deve contenere da 1 a 60 caratteri');
      state.user.nome = body.nome.trim();
      write();
      return reply(200, { ...state.user });
    }
    return fail(404, 'NOT_FOUND', 'Percorso non previsto nella demo');
  }

  return { handle };
}
