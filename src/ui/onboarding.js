// ═══════════════════════════════════════════════════
// UI / ONBOARDING — accesso email OTP verificato
// ═══════════════════════════════════════════════════

import {
  loadState,
  captureSession,
  isCurrentSession,
  pendingCantinaId,
  pendingVinoId,
  setAuthenticatedUser,
  setPendingCantinaId,
  setPendingVinoId
} from '../state.js';
import { API } from '../api.js';
import { showScreen } from '../router.js';
import { showToast } from '../utils.js';
import { openTutorial } from './tutorial.js';

let requestedIdentity = null;
let flowGeneration = 0;

// Su iPhone, tornando da Mail, Safari può ricaricare la scheda: il passaggio del codice sopravvive per 2 ore.
const PENDING_OTP_KEY = 'vino:otp-request';
const PENDING_OTP_TTL_MS = 2 * 60 * 60 * 1000;
// Supabase rifiuta un nuovo invio entro 60 s; il server ne ammette 3 ogni 15 minuti per email.
const RESEND_COOLDOWN_MS = 60 * 1000;
let resendTimer = null;

function savePendingRequest(identity) {
  try { sessionStorage.setItem(PENDING_OTP_KEY, JSON.stringify({ ...identity, savedAt: Date.now() })); } catch { /* Storage non disponibile. */ }
}

function clearPendingRequest() {
  try { sessionStorage.removeItem(PENDING_OTP_KEY); } catch { /* Storage non disponibile. */ }
}

function readPendingRequest() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(PENDING_OTP_KEY) || 'null');
    if (!saved || typeof saved.nome !== 'string' || typeof saved.email !== 'string') return null;
    const age = Date.now() - saved.savedAt;
    if (!(age >= 0 && age < PENDING_OTP_TTL_MS) || validateIdentity(saved.nome, saved.email)) {
      clearPendingRequest();
      return null;
    }
    return { nome: saved.nome, email: saved.email, savedAt: saved.savedAt };
  } catch {
    return null;
  }
}

function getFields() {
  return {
    nome: document.getElementById('input-nome'),
    email: document.getElementById('input-email'),
    token: document.getElementById('input-otp'),
    otpGroup: document.getElementById('onboarding-otp-group'),
    hint: document.getElementById('onboarding-otp-hint'),
    requestButton: document.getElementById('onboarding-request-btn'),
    verifyButton: document.getElementById('onboarding-verify-btn'),
    resendButton: document.getElementById('onboarding-resend-btn'),
    resetButton: document.getElementById('onboarding-reset-btn')
  };
}

function validateIdentity(nome, email) {
  if (!nome || nome.length > 60) {
    return 'Il nome deve contenere da 1 a 60 caratteri';
  }
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return 'Inserisci un indirizzo email valido';
  }
  return '';
}

function setOtpStep(active) {
  const fields = getFields();
  fields.nome.readOnly = active;
  fields.email.readOnly = active;
  fields.otpGroup.hidden = !active;
  fields.requestButton.hidden = active;
  fields.verifyButton.hidden = !active;
  fields.resendButton.hidden = !active;
  fields.resetButton.hidden = !active;
  if (!active) stopResendCooldown();

  if (active) fields.token.focus();
}

function stopResendCooldown() {
  clearInterval(resendTimer);
  resendTimer = null;
}

function startResendCooldown(sentAt = Date.now(), waitMs = RESEND_COOLDOWN_MS) {
  stopResendCooldown();
  const button = getFields().resendButton;
  const update = () => {
    const seconds = Math.ceil((sentAt + waitMs - Date.now()) / 1000);
    if (seconds > 0) {
      button.disabled = true;
      button.textContent = `Reinvia il codice tra ${seconds} s`;
      return;
    }
    stopResendCooldown();
    button.disabled = false;
    button.textContent = 'Reinvia il codice';
  };
  update();
  if (button.disabled) resendTimer = setInterval(update, 1000);
}

export function resetOnboarding() {
  flowGeneration += 1;
  requestedIdentity = null;
  clearPendingRequest();
  const fields = getFields();
  fields.nome.value = '';
  fields.email.value = '';
  fields.token.value = '';
  fields.hint.textContent = '';
  fields.requestButton.disabled = false;
  fields.verifyButton.disabled = false;
  fields.requestButton.textContent = 'Invia il codice →';
  fields.verifyButton.textContent = 'Verifica e inizia →';
  setOtpStep(false);
}

export async function requestOtp() {
  const fields = getFields();
  if (fields.requestButton.disabled) return;
  const nome = fields.nome.value.trim();
  const email = fields.email.value.trim().toLowerCase();
  const validationError = validateIdentity(nome, email);

  if (validationError) {
    showToast(validationError, 'error');
    return;
  }

  const originalText = fields.requestButton.textContent;
  const generation = ++flowGeneration;
  const context = captureSession();
  const current = () => generation === flowGeneration && isCurrentSession(context);
  fields.requestButton.textContent = 'Invio in corso...';
  fields.requestButton.disabled = true;
  try {
    await API.requestOtp(email);
    if (!current()) return;
    requestedIdentity = { nome, email };
    savePendingRequest(requestedIdentity);
    showOtpStep(email);
    startResendCooldown();
    showToast('Se l’indirizzo è valido, il codice è stato inviato.');
  } catch (error) {
    if (!current()) return;
    showToast(error.message || 'Invio del codice non riuscito. Riprova.', 'error');
  } finally {
    if (current()) {
      fields.requestButton.textContent = originalText;
      fields.requestButton.disabled = false;
    }
  }
}

/**
 * @param {(vino: object) => void} openWine
 * @param {() => void} renderHome
 * @param {(id: string) => boolean} [openCantina] false se la cantina non ha vini nel catalogo.
 */
export async function verifyOtp(openWine, renderHome, openCantina = () => false) {
  const fields = getFields();
  if (fields.verifyButton.disabled) return;
  const token = fields.token.value.trim();

  if (!requestedIdentity) {
    showToast('Richiedi prima un nuovo codice', 'error');
    setOtpStep(false);
    return;
  }

  if (!/^\d{6,8}$/.test(token)) {
    showToast('Inserisci il codice numerico ricevuto via email', 'error');
    return;
  }

  const originalText = fields.verifyButton.textContent;
  const generation = flowGeneration;
  let context = captureSession();
  const current = () => generation === flowGeneration && isCurrentSession(context);
  fields.verifyButton.textContent = 'Verifica in corso...';
  fields.verifyButton.disabled = true;
  try {
    const result = await API.verifyOtp(
      requestedIdentity.nome,
      requestedIdentity.email,
      token
    );
    const user = result?.user;
    if (!current()) return;

    if (!user?.id) throw new Error('Sessione non inizializzata');

    setAuthenticatedUser(user);
    context = captureSession();
    try {
      await loadState(API.getTastings);
    } catch (error) {
      if (!current()) return;
      if (error.status === 401) throw error;
      console.error('Sincronizzazione assaggi non riuscita:', error);
      showToast('Accesso riuscito; gli assaggi saranno sincronizzati più tardi.', 'error');
    }

    if (!current()) return;

    requestedIdentity = null;
    clearPendingRequest();
    stopResendCooldown();
    fields.token.value = '';

    if (pendingVinoId) {
      const { viniDB } = await import('../state.js');
      if (!current()) return;
      const vino = viniDB.find(item => item.id === pendingVinoId);
      setPendingVinoId(null);
      if (vino) {
        openWine(vino);
        openTutorial();
        return;
      }
    }

    if (pendingCantinaId) {
      const cantinaId = pendingCantinaId;
      setPendingCantinaId(null);
      if (openCantina(cantinaId)) {
        openTutorial();
        return;
      }
    }

    showScreen('home');
    renderHome();
    openTutorial();
  } catch (error) {
    if (!current()) return;
    fields.token.select();
    showToast(error.message || 'Codice non valido o scaduto', 'error');
  } finally {
    if (current()) {
      fields.verifyButton.textContent = originalText;
      fields.verifyButton.disabled = false;
    }
  }
}

export function restartOtpFlow() {
  // Non abbandonare uno scambio in corso che può emettere cookie di sessione.
  if (getFields().verifyButton.disabled) return;
  flowGeneration += 1;
  requestedIdentity = null;
  clearPendingRequest();
  const fields = getFields();
  fields.token.value = '';
  fields.hint.textContent = '';
  setOtpStep(false);
  fields.email.focus();
}

function showOtpStep(email) {
  const fields = getFields();
  fields.email.value = email;
  fields.hint.textContent = `Inserisci il codice ricevuto all'indirizzo ${email}.`;
  setOtpStep(true);
}

// Riapre il passaggio del codice dopo un ricaricamento, senza inviare una nuova email.
export function restoreOtpRequest() {
  if (requestedIdentity) return false;
  const saved = readPendingRequest();
  if (!saved) return false;
  requestedIdentity = { nome: saved.nome, email: saved.email };
  getFields().nome.value = saved.nome;
  showOtpStep(saved.email);
  startResendCooldown(saved.savedAt);
  return true;
}

// Nuovo codice alla stessa email: il precedente smette di valere, quindi si svuota il campo.
export async function resendOtp() {
  const fields = getFields();
  if (fields.resendButton.disabled || fields.verifyButton.disabled || !requestedIdentity) return;
  const identity = requestedIdentity;
  const generation = flowGeneration;
  const context = captureSession();
  const current = () => generation === flowGeneration && requestedIdentity === identity && isCurrentSession(context);
  stopResendCooldown();
  fields.resendButton.disabled = true;
  fields.resendButton.textContent = 'Invio in corso...';
  try {
    await API.requestOtp(identity.email);
    if (!current()) return;
    savePendingRequest(identity);
    fields.token.value = '';
    fields.token.focus();
    showToast('Nuovo codice inviato. Usa l’ultimo ricevuto e controlla anche lo spam.');
    startResendCooldown();
  } catch (error) {
    if (!current()) return;
    showToast(error.message || 'Invio del codice non riuscito. Riprova.', 'error');
    // Con un limite superato il pulsante resta fermo per l'attesa indicata dal server.
    if (error.status === 429 && error.retryAfter > 0) startResendCooldown(Date.now(), error.retryAfter * 1000);
    else {
      fields.resendButton.disabled = false;
      fields.resendButton.textContent = 'Reinvia il codice';
    }
  }
}
