'use strict';

const MAX_JSON_BODY_BYTES = 16 * 1024;
const NAME_MAX_LENGTH = 60;
const EMAIL_MAX_LENGTH = 254;

const EMOTIONS = Object.freeze([
  'Sorpresa',
  'Nostalgia',
  'Energia',
  'Pace',
  'Complessità',
  'Radici'
]);

const CATALOG_LIMITS = Object.freeze({
  nome: 120,
  cantina: 120,
  annata: 20,
  vitigno: 120,
  territorio: 160,
  tipo: 60,
  emoji: 16,
  desc: 1000
});

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL_LOCAL_PATTERN = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/i;
// eslint-disable-next-line no-control-regex -- Il validatore deve riconoscere questi caratteri per rifiutarli.
const CONTROL_CHARACTER_PATTERN = /[\u0000-\u001f\u007f-\u009f]/u;
// Caratteri di formato invisibili (bidi override, zero-width, BOM): permettono nickname ingannevoli in classifica.
// Lo ZWJ resta ammesso perché compone le emoji.
const INVISIBLE_FORMAT_PATTERN = /(?!‍)\p{Cf}/u;
// Nickname scritto dallo staff con la procedura SQL di moderazione : inizia con U+2060,
// che INVISIBLE_FORMAT_PATTERN rifiuta, quindi nessun utente può impostarlo da sé.
const MODERATED_NICKNAME = '\u2060moderato';

// Filtro di base sui nickname pubblici: non sostituisce la moderazione dello staff, ferma le parole
// più comuni anche con lettere ripetute, cifre al posto delle lettere, accenti, punteggiatura o lettere spaziate.
// Il controllo è per parola: sulla stringa intera "ca zingaro" conterrebbe "cazi".
// "negro" e "troia" restano fuori di proposito: Negroamaro e Nero di Troia sono vitigni pugliesi.
const LOOKALIKE_LETTERS = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', $: 's', '!': 'i', k: 'c' };

function profanityKey(text) {
  return text.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
    .replace(/[013457@$!k]/g, char => LOOKALIKE_LETTERS[char])
    .replace(/[^a-z]/g, '')
    .replace(/(.)\1+/g, '$1');
}

const BLOCKED_NICKNAME_PARTS = [
  'cazzo', 'cazzi', 'cazzata', 'minchia', 'stronzo', 'stronza', 'stronzi', 'stronzat', 'coglion',
  'puttan', 'mignott', 'fanculo', 'merda', 'merdos', 'porcodio', 'dioporco', 'diocane', 'diobestia',
  'porcamadonna', 'zoccola', 'bastard', 'froci', 'ricchion', 'culattone', 'pompino', 'inculat', 'inculo',
  'sborra', 'fottiti', 'fottut'
].map(profanityKey);
const BLOCKED_NICKNAME_PHRASES = ['porco dio', 'dio porco', 'dio cane', 'dio bestia', 'porca madonna']
  .map(phrase => ` ${phrase.split(' ').map(profanityKey).join(' ')} `);

function nicknameWords(value) {
  const words = [];
  let spelled = '';
  for (const key of value.split(/\s+/).map(profanityKey).filter(Boolean)) {
    // Le lettere isolate ("c a z z o") vengono riunite in una parola sola.
    if (key.length === 1) { spelled += key; continue; }
    if (spelled) words.push(profanityKey(spelled));
    spelled = '';
    words.push(key);
  }
  if (spelled) words.push(profanityKey(spelled));
  return words;
}

function isBlockedNickname(value) {
  if (typeof value !== 'string') return false;
  const words = nicknameWords(value);
  return words.some(word => BLOCKED_NICKNAME_PARTS.some(part => word.includes(part)))
    || BLOCKED_NICKNAME_PHRASES.some(phrase => ` ${words.join(' ')} `.includes(phrase));
}

class ValidationError extends Error {
  constructor(fields, message = 'I dati inviati non sono validi') {
    super(message);
    this.name = 'ValidationError';
    this.code = 'VALIDATION_ERROR';
    this.statusCode = 400;
    this.fields = Object.freeze({ ...fields });
  }
}

class PayloadTooLargeError extends ValidationError {
  constructor(maxBytes = MAX_JSON_BODY_BYTES) {
    super({}, `Il payload supera il limite di ${maxBytes} byte`);
    this.name = 'PayloadTooLargeError';
    this.code = 'PAYLOAD_TOO_LARGE';
    this.statusCode = 413;
  }
}

function isPlainObject(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }

  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function unicodeLength(value) {
  return Array.from(value).length;
}

function normalizeText(value) {
  return value.normalize('NFC').trim().replace(/\s+/gu, ' ');
}

function validateText(value, options = {}) {
  const {
    field = 'value',
    label = field,
    min = 1,
    max = 255,
    optional = false,
    collapseWhitespace = true
  } = options;

  if ((value === undefined || value === null) && optional) return undefined;
  if (typeof value !== 'string') {
    throw new ValidationError({ [field]: `${label} deve essere una stringa` });
  }

  const normalized = collapseWhitespace
    ? normalizeText(value)
    : value.normalize('NFC').trim();

  if (CONTROL_CHARACTER_PATTERN.test(normalized) || INVISIBLE_FORMAT_PATTERN.test(normalized)) {
    throw new ValidationError({ [field]: `${label} contiene caratteri non consentiti` });
  }

  const length = unicodeLength(normalized);
  if (length < min || length > max) {
    const requirement = min === max
      ? `deve contenere ${max} caratteri`
      : `deve contenere da ${min} a ${max} caratteri`;
    throw new ValidationError({ [field]: `${label} ${requirement}` });
  }

  return normalized;
}

function validateName(value, field = 'nome') {
  const name = validateText(value, {
    field,
    label: field === 'nickname' ? 'Il nickname' : 'Il nome',
    min: 1,
    max: NAME_MAX_LENGTH
  });
  // Solo il nickname è pubblico: il nome resta visibile al solo visitatore.
  if (field === 'nickname' && isBlockedNickname(name)) {
    const message = 'Il nickname contiene parole non ammesse. Scegline un altro.';
    throw new ValidationError({ nickname: message }, message);
  }
  return name;
}

function normalizeEmail(value) {
  if (typeof value !== 'string') return '';
  return value.normalize('NFKC').trim().toLowerCase();
}

function validateEmail(value, field = 'email') {
  const email = normalizeEmail(value);
  const fail = () => {
    throw new ValidationError({ [field]: 'Inserisci un indirizzo email valido' });
  };

  if (!email || unicodeLength(email) > EMAIL_MAX_LENGTH || CONTROL_CHARACTER_PATTERN.test(email)) {
    fail();
  }

  const parts = email.split('@');
  if (parts.length !== 2) fail();

  const [local, domain] = parts;
  if (
    !local ||
    local.length > 64 ||
    local.startsWith('.') ||
    local.endsWith('.') ||
    local.includes('..') ||
    !EMAIL_LOCAL_PATTERN.test(local)
  ) {
    fail();
  }

  if (!domain || domain.length > 253 || !domain.includes('.')) fail();
  const labels = domain.split('.');
  if (labels.some((label) => (
    !label ||
    label.length > 63 ||
    label.startsWith('-') ||
    label.endsWith('-') ||
    !/^[a-z0-9-]+$/i.test(label)
  ))) {
    fail();
  }

  return email;
}

function isValidEmail(value) {
  try {
    validateEmail(value);
    return true;
  } catch {
    return false;
  }
}

function parseRating(value, field = 'rating') {
  const normalized = typeof value === 'string' ? value.trim() : value;
  if (
    (typeof normalized !== 'number' && typeof normalized !== 'string') ||
    (typeof normalized === 'string' && !/^[1-5]$/.test(normalized))
  ) {
    throw new ValidationError({ [field]: `${field} deve essere un intero tra 1 e 5` });
  }

  const rating = Number(normalized);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw new ValidationError({ [field]: `${field} deve essere un intero tra 1 e 5` });
  }
  return rating;
}

function isValidRating(value) {
  try {
    parseRating(value);
    return true;
  } catch {
    return false;
  }
}

function validateUuid(value, field = 'id') {
  if (typeof value !== 'string') {
    throw new ValidationError({ [field]: `${field} deve essere una stringa` });
  }
  const trimmed = value.trim().toLowerCase();
  if (field === 'eventId' && trimmed === 'legacy-event-id') {
    return trimmed;
  }
  if (!UUID_PATTERN.test(trimmed)) {
    throw new ValidationError({ [field]: `${field} non è valido` });
  }
  return trimmed;
}

function isUuid(value) {
  try {
    validateUuid(value);
    return true;
  } catch {
    return false;
  }
}

function validateWineId(value) {
  const text = validateText(value, {
    field: 'wineId',
    label: 'Il wineId',
    min: 1,
    max: 60,
    collapseWhitespace: true
  });
  return text.toLowerCase();
}

function assertPlainObject(value, field = 'body') {
  if (!isPlainObject(value)) {
    throw new ValidationError({ [field]: 'Il payload JSON deve essere un oggetto' });
  }
  return value;
}

function assertAllowedKeys(object, allowedKeys) {
  const allowed = new Set(allowedKeys);
  const unexpected = Object.keys(object).filter((key) => !allowed.has(key));
  if (unexpected.length > 0) {
    const fields = Object.fromEntries(
      unexpected.map((key) => [key, 'Campo non consentito'])
    );
    throw new ValidationError(fields);
  }
}

function validateJsonBody(body, contentLength, maxBytes = MAX_JSON_BODY_BYTES) {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) {
    throw new TypeError('maxBytes deve essere un intero positivo');
  }

  if (contentLength !== undefined && contentLength !== null && contentLength !== '') {
    const declaredLength = Number(contentLength);
    if (!Number.isSafeInteger(declaredLength) || declaredLength < 0) {
      throw new ValidationError({ body: 'Content-Length non valido' });
    }
    if (declaredLength > maxBytes) {
      throw new PayloadTooLargeError(maxBytes);
    }
  }

  assertPlainObject(body);
  let serialized;
  try {
    serialized = JSON.stringify(body);
  } catch {
    throw new ValidationError({ body: 'Il payload JSON non è serializzabile' });
  }

  if (Buffer.byteLength(serialized, 'utf8') > maxBytes) {
    throw new PayloadTooLargeError(maxBytes);
  }
  return body;
}

function validateOtpRequestPayload(body) {
  assertPlainObject(body);
  assertAllowedKeys(body, ['email']);
  return { email: validateEmail(body.email) };
}

function validateOtpVerifyPayload(body, options = {}) {
  const { requireName = true } = options;
  assertPlainObject(body);
  assertAllowedKeys(body, ['email', 'token', 'nome']);

  const token = typeof body.token === 'string' ? body.token.trim() : '';
  if (!/^\d{6,8}$/.test(token)) {
    throw new ValidationError({ token: 'Il codice deve contenere da 6 a 8 cifre' });
  }

  const result = {
    email: validateEmail(body.email),
    token
  };

  if (requireName || body.nome !== undefined) {
    result.nome = validateName(body.nome);
  }
  return result;
}

function validateProfileUpdatePayload(body) {
  assertPlainObject(body);
  assertAllowedKeys(body, ['nome']);
  return { nome: validateName(body.nome) };
}

function validateTastingPayload(body) {
  assertPlainObject(body);
  assertAllowedKeys(body, ['eventId', 'wineId', 'acidita', 'corpo', 'persistenza', 'emozione', 'idempotencyKey', 'baseVersion']);
  if (!Number.isSafeInteger(body.baseVersion) || body.baseVersion < 0) {
    throw new ValidationError({ baseVersion: 'Ricarica gli assaggi prima di salvare' });
  }

  const emozione = validateText(body.emozione, {
    field: 'emozione',
    label: 'L’emozione',
    min: 1,
    max: 30
  });
  if (!EMOTIONS.includes(emozione)) {
    throw new ValidationError({
      emozione: `Scegli una delle emozioni consentite: ${EMOTIONS.join(', ')}`
    });
  }

  return {
    eventId: validateUuid(body.eventId, 'eventId'),
    wineId: validateWineId(body.wineId),
    acidita: parseRating(body.acidita, 'acidita'),
    corpo: parseRating(body.corpo, 'corpo'),
    persistenza: parseRating(body.persistenza, 'persistenza'),
    emozione,
    idempotencyKey: validateUuid(body.idempotencyKey, 'idempotencyKey'),
    baseVersion: body.baseVersion
  };
}

// Token Supabase (JWT e refresh token): opachi per l'app, ma con forma vincolata.
// Il tetto per campo evita body enormi dove il solo limite globale è quello di piattaforma.
const EXCHANGE_TOKEN_MAX_LENGTH = 8192;

function validateExchangePayload(body) {
  assertPlainObject(body);
  assertAllowedKeys(body, ['accessToken', 'refreshToken']);
  const readToken = (field) => {
    const value = typeof body[field] === 'string' ? body[field].trim() : '';
    if (
      !value ||
      value.length > EXCHANGE_TOKEN_MAX_LENGTH ||
      /\s/.test(value) ||
      CONTROL_CHARACTER_PATTERN.test(value)
    ) {
      throw new ValidationError({ [field]: 'Token mancante o non valido' });
    }
    return value;
  };
  return {
    accessToken: readToken('accessToken'),
    refreshToken: readToken('refreshToken')
  };
}

function validateDnaPayload(body) {
  assertPlainObject(body);
  assertAllowedKeys(body, ['eventId']);
  return {
    eventId: validateUuid(body.eventId, 'eventId')
  };
}

function parsePositiveInteger(value, field, defaultValue, maximum) {
  if (value === undefined || value === null || value === '') return defaultValue;
  const normalized = typeof value === 'string' ? value.trim() : value;
  if (
    (typeof normalized !== 'number' && typeof normalized !== 'string') ||
    (typeof normalized === 'string' && !/^\d+$/.test(normalized))
  ) {
    throw new ValidationError({ [field]: `${field} deve essere un intero positivo` });
  }

  const number = Number(normalized);
  if (!Number.isSafeInteger(number) || number < 1 || number > maximum) {
    throw new ValidationError({
      [field]: `${field} deve essere compreso tra 1 e ${maximum}`
    });
  }
  return number;
}

function validatePagination(query = {}, options = {}) {
  assertPlainObject(query, 'query');
  assertAllowedKeys(query, ['page', 'limit']);
  const {
    defaultLimit = 50,
    maxLimit = 100,
    maxPage = 10000
  } = options;

  const page = parsePositiveInteger(query.page, 'page', 1, maxPage);
  const limit = parsePositiveInteger(query.limit, 'limit', defaultLimit, maxLimit);
  return { page, limit, skip: (page - 1) * limit };
}

function validateWinePayload(body) {
  assertPlainObject(body);
  const fields = Object.keys(CATALOG_LIMITS);
  assertAllowedKeys(body, [...fields, 'colore']);

  const result = {};
  for (const field of fields) {
    const required = field === 'nome' || field === 'cantina';
    if (!required && (body[field] === undefined || body[field] === null || body[field] === '')) {
      result[field] = null;
      continue;
    }
    result[field] = validateText(body[field], {
      field,
      label: field,
      min: 1,
      max: CATALOG_LIMITS[field],
      collapseWhitespace: field !== 'desc'
    });
  }

  if (body.colore === undefined || body.colore === null || body.colore === '') {
    result.colore = null;
  } else if (typeof body.colore === 'string' && /^#[0-9a-f]{6}$/i.test(body.colore.trim())) {
    result.colore = body.colore.trim().toLowerCase();
  } else {
    throw new ValidationError({ colore: 'colore deve essere un valore esadecimale #RRGGBB' });
  }

  return result;
}

function validateEmptyPayload(body) {
  if (body === undefined || body === null) return {};
  assertPlainObject(body);
  assertAllowedKeys(body, []);
  return {};
}

function formatValidationError(error) {
  if (!(error instanceof ValidationError)) {
    return null;
  }
  return {
    code: error.code,
    message: error.message,
    fields: error.fields
  };
}

function validationErrorResponse(res, error) {
  const payload = formatValidationError(error);
  if (!payload) return false;
  res.status(error.statusCode).json(payload);
  return true;
}

module.exports = {
  CATALOG_LIMITS,
  EMAIL_MAX_LENGTH,
  EMOTIONS,
  MAX_JSON_BODY_BYTES,
  MODERATED_NICKNAME,
  NAME_MAX_LENGTH,
  PayloadTooLargeError,
  ValidationError,
  assertAllowedKeys,
  assertPlainObject,
  formatValidationError,
  isBlockedNickname,
  isPlainObject,
  isUuid,
  isValidEmail,
  isValidRating,
  normalizeEmail,
  parseRating,
  validateEmail,
  validateEmptyPayload,
  validateDnaPayload,
  validateExchangePayload,
  validateJsonBody,
  validateName,
  validateOtpRequestPayload,
  validateOtpVerifyPayload,
  validatePagination,
  validateProfileUpdatePayload,
  validateTastingPayload,
  validateText,
  validateUuid,
  validateWineId,
  validateWinePayload,
  validationErrorResponse
};
