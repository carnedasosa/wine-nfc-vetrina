'use strict';

const { waitUntil } = require('@vercel/functions');

// Esiti delle API per la dashboard operativa (non inclusa in questa vetrina). Best effort: la
// registrazione non blocca, non rallenta e non fa mai fallire la risposta.
const ENVIRONMENTS = new Set(['production', 'preview']);
const ROUTE_PATTERN = /^[a-z0-9/-]{1,64}$/;
const CODE_PATTERN = /^[A-Z][A-Z0-9_]{2,63}$/;
const MINUTE_TTL_SECONDS = 2 * 24 * 60 * 60;
const HOUR_TTL_SECONDS = 8 * 24 * 60 * 60;
const TIMEOUT_MS = 1500;

function metricsConfig(env) {
  // Spento per default: 4 comandi Upstash per richiesta. Sul piano gratuito (500K
  // comandi/mese) superare la quota bloccherebbe anche il limitatore, che è fail-closed.
  if (env.OPS_METRICS_ENABLED !== 'true') return null;
  if (!ENVIRONMENTS.has(env.VERCEL_ENV)) return null;
  const url = env.UPSTASH_REDIS_REST_URL;
  const token = env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  return { url: url.replace(/\/$/, ''), token, environment: env.VERCEL_ENV };
}

function metricField(route, status, code) {
  const safeStatus = Number.isInteger(status) && status >= 100 && status <= 599 ? status : 0;
  const safeCode = typeof code === 'string' && CODE_PATTERN.test(code) ? code : '-';
  return `${route}|${safeStatus}|${safeCode}`;
}

function metricKeys(environment, date) {
  const stamp = date.toISOString().replace(/[-:T]/g, '').slice(0, 12);
  return {
    minute: `vino:ops:v1:${environment}:m:${stamp}`,
    hour: `vino:ops:v1:${environment}:h:${stamp.slice(0, 10)}`
  };
}

async function sendMetric(config, field, date, fetchImpl) {
  const { minute, hour } = metricKeys(config.environment, date);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    await fetchImpl(`${config.url}/pipeline`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify([
        ['HINCRBY', minute, field, '1'], ['EXPIRE', minute, String(MINUTE_TTL_SECONDS)],
        ['HINCRBY', hour, field, '1'], ['EXPIRE', hour, String(HOUR_TTL_SECONDS)]
      ]),
      signal: controller.signal
    });
  } catch {
    // Metrica persa: la risposta al visitatore è già stata decisa.
  } finally {
    clearTimeout(timeout);
  }
}

function recordOutcome(route, status, code, options = {}) {
  const { env = process.env, fetchImpl = globalThis.fetch, now = new Date(), schedule = waitUntil } = options;
  try {
    const config = metricsConfig(env);
    if (!config || typeof fetchImpl !== 'function') return undefined;
    const pending = sendMetric(config, metricField(route, status, code), now, fetchImpl);
    try { schedule(pending); } catch { /* Fuori da Vercel la promessa prosegue da sola. */ }
    return pending;
  } catch {
    return undefined;
  }
}

function withOpsMetrics(route, handler) {
  if (!ROUTE_PATTERN.test(route) || typeof handler !== 'function') throw new TypeError('Metrica API non valida');
  const wrapped = async function opsMetricsHandler(req, res) {
    let code;
    let failed = false;
    const json = res && res.json;
    const capture = function captureCode(body) {
      if (body && typeof body.code === 'string') code = body.code;
      return json.call(this, body);
    };
    if (typeof json === 'function') res.json = capture;
    try {
      return await handler(req, res);
    } catch (error) {
      failed = true;
      throw error;
    } finally {
      // Ripristina res.json: i test e i chiamanti vedono l'oggetto originale.
      if (typeof json === 'function' && res.json === capture) res.json = json;
      recordOutcome(route, failed ? 500 : res?.statusCode, failed ? 'UNCAUGHT' : code);
    }
  };
  wrapped.opsRoute = route;
  return wrapped;
}

module.exports = { metricField, metricKeys, recordOutcome, withOpsMetrics };
