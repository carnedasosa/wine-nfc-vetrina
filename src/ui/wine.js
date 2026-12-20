// ═══════════════════════════════════════════════════
// UI / WINE — scheda vino, slider, emozioni, salvataggio
// Con il tag di una cantina la stessa scheda diventa la pagina della cantina:
// logo, tendina dei vini e, dopo la scelta, lo stesso voto di sempre.
// ═══════════════════════════════════════════════════

import { state, loadState, captureSession, isCurrentSession } from '../state.js';
import { API } from '../api.js';
import { showScreen } from '../router.js';
import { showToast } from '../utils.js';
import { clearDnaCache } from './dna.js';
import { clearLeaderboardCache } from './leaderboard.js';

let draft = null;
/** @type {{id: string, nome: string, vini: object[]} | null} */
let cantinaView = null;

function currentDraft(candidate) {
  return draft === candidate && isCurrentSession(candidate.context)
    && state.vinoCorrente?.id === candidate.vino.id;
}

function setControlsEditable(editable) {
  document.getElementById('save-wine-btn').disabled = !editable;
  document.querySelectorAll('[data-rating], [data-emotion]').forEach(control => { control.disabled = !editable; });
}

function setDraftStatus(candidate, status, message = '') {
  candidate.status = status;
  if (!currentDraft(candidate)) return;
  setControlsEditable(status === 'ready');
  document.getElementById('wine-status').textContent = message;
  const retry = document.getElementById('wine-retry-btn');
  retry.hidden = !['error', 'conflict'].includes(status);
  retry.textContent = status === 'conflict' ? 'Carica il voto aggiornato' : 'Riprova il caricamento';
}

export async function retryWineLoad() {
  if (!draft || !currentDraft(draft) || !['error', 'conflict'].includes(draft.status)) return;
  return openWine(draft.vino, { reload: true, cantina: Boolean(cantinaView) });
}

const EMOTIONS = new Set(['Sorpresa', 'Nostalgia', 'Energia', 'Pace', 'Complessità', 'Radici']);

function showRatings(previous) {
  state.emozioneSelezionata = previous?.emozione || null;
  ['acidita', 'corpo', 'persistenza'].forEach(s => {
    const slider = document.getElementById('slider-' + s);
    slider.value = String(previous?.[s] || 3);
    updateSlider(s, slider);
  });
  document.querySelectorAll('[data-emotion]').forEach(control => {
    const selected = control.dataset.emotion === state.emozioneSelezionata;
    control.classList.toggle('selected', selected);
    control.setAttribute('aria-pressed', String(selected));
  });
}

function setCantinaView(view) {
  cantinaView = view;
  document.getElementById('wine-bottle').hidden = Boolean(view);
  document.getElementById('wine-select-row').hidden = !view;
  if (!view) document.getElementById('cantina-logo-box').hidden = true;
}

function renderCantinaOptions() {
  if (!cantinaView) return;
  const select = document.getElementById('wine-select');
  const voted = new Set(state.assaggi.map(item => item.vino?.id));
  const option = (value, text) => {
    const element = document.createElement('option');
    element.value = value;
    element.textContent = text;
    return element;
  };
  select.replaceChildren(
    option('', 'Scegli un vino'),
    ...cantinaView.vini.map(vino => option(vino.id, [vino.nome, vino.annata].filter(Boolean).join(' · ') + (voted.has(vino.id) ? ' ✓' : '')))
  );
  select.value = state.vinoCorrente?.id || '';
}

// Nessun vino scelto: niente bozza, quindi niente salvataggio possibile.
function showCantinaChoice() {
  draft = null;
  state.vinoCorrente = null;
  setControlsEditable(false);
  document.getElementById('wine-retry-btn').hidden = true;
  document.getElementById('wine-status').textContent = '';
  document.getElementById('wine-cantina-label').textContent = 'Cantina';
  document.getElementById('wine-name').textContent = cantinaView.nome;
  const count = cantinaView.vini.length;
  document.getElementById('wine-meta').textContent = count === 1 ? '1 vino in degustazione' : `${count} vini in degustazione`;
  document.getElementById('wine-desc').textContent = '';
  document.getElementById('wine-select').value = '';
  showRatings(null);
}

/** Il logo manca o non si carica: resta il nome della cantina, già in grande nel titolo. */
export function hideCantinaLogo() {
  document.getElementById('cantina-logo-box').hidden = true;
}

/**
 * Apre la pagina di una cantina: il visitatore sceglie il vino dalla tendina.
 * @param {{id: string, nome: string, vini: object[]}} cantina
 */
export function openCantina(cantina) {
  if (!cantina?.vini?.length) {
    showToast('Cantina non valida', 'error');
    return;
  }
  setCantinaView(cantina);
  const logo = document.getElementById('cantina-logo');
  document.getElementById('cantina-logo-box').hidden = false;
  logo.alt = `Logo di ${cantina.nome}`;
  logo.src = `/assets/cantine/${encodeURIComponent(cantina.id)}.svg`;
  renderCantinaOptions();
  showCantinaChoice();
  showScreen('wine');
  // Il segno ✓ sui vini già votati richiede gli assaggi; un errore qui si ripresenta, e si gestisce, alla scelta del vino.
  if (!state.tastingsLoaded) {
    loadState(API.getTastings).then(applied => {
      if (applied && cantinaView === cantina) renderCantinaOptions();
    }).catch(() => {});
  }
}

/** Scelta dalla tendina della pagina cantina. @param {string} wineId */
export function selectCantinaWine(wineId) {
  if (!cantinaView) return;
  const vino = cantinaView.vini.find(item => item.id === wineId);
  if (!vino) return showCantinaChoice();
  return openWine(vino, { cantina: true });
}

/**
 * Apre la scheda dettaglio di un vino.
 * @param {object} vino
 * @param {{reload?: boolean, cantina?: boolean}} [options] cantina: resta nella pagina della cantina aperta.
 */
export async function openWine(vino, { reload = false, cantina = false } = {}) {
  if (!vino || !vino.id) {
    showToast('Vino non valido', 'error');
    return;
  }
  if (!cantina) setCantinaView(null);
  state.vinoCorrente = vino;
  const candidate = { vino, context: captureSession(), status: 'loading', baseVersion: null, pendingRequest: null };
  draft = candidate;
  state.emozioneSelezionata = null;
  setDraftStatus(candidate, 'loading', 'Caricamento del tuo voto…');

  document.getElementById('wine-cantina-label').textContent = vino.cantina;
  document.getElementById('wine-name').textContent = vino.nome;
  document.getElementById('wine-meta').textContent = [vino.annata, vino.vitigno, vino.territorio].filter(Boolean).join(' · ');
  document.getElementById('wine-desc').textContent = vino.desc;
  if (cantinaView) document.getElementById('wine-select').value = vino.id;

  showScreen('wine');
  try {
    if (reload || !state.tastingsLoaded) {
      const applied = await loadState(API.getTastings);
      if (!currentDraft(candidate)) return;
      if (!applied || !state.tastingsLoaded) throw new Error('Riprova a caricare gli assaggi.');
      renderCantinaOptions();
    }
    if (!currentDraft(candidate)) return;
    const previous = state.assaggi.find(item => item.vino.id === vino.id);
    candidate.baseVersion = previous?.version || 0;
    showRatings(previous);
    setDraftStatus(candidate, 'ready');
  } catch {
    if (currentDraft(candidate)) setDraftStatus(candidate, 'error', 'Impossibile caricare il tuo voto. Riprova prima di modificarlo.');
  }
}

export function updateSlider(tipo, el) {
  if (!['acidita', 'corpo', 'persistenza'].includes(tipo)) return;
  const val = el.value;
  document.getElementById(tipo + '-val').textContent = val;

  const min = el.min || 1;
  const max = el.max || 5;
  const percentage = ((val - min) / (max - min)) * 100;
  el.style.setProperty('--val', `${percentage}%`);

  if (navigator.vibrate) navigator.vibrate(10);
}

export function selectEmo(el, emo) {
  if (!EMOTIONS.has(emo) || !draft || !currentDraft(draft) || draft.status !== 'ready') return;
  document.querySelectorAll('.emo-chip').forEach(c => c.classList.remove('selected'));
  document.querySelectorAll('[data-emotion]').forEach(c => c.setAttribute('aria-pressed', String(c === el)));
  el.classList.add('selected');
  state.emozioneSelezionata = emo;
}

/**
 * Salva l'assaggio corrente sul backend e aggiorna stato locale.
 * @param {() => void} renderHome
 */
export async function saveWine(renderHome) {
  const candidate = draft;
  if (!candidate || !currentDraft(candidate) || candidate.status !== 'ready') return;
  if (!state.utente || !state.utente.id) {
    return showToast('Sessione non valida, utente mancante', 'error');
  }

  const vino = candidate.vino;
  if (!vino?.id) return showToast('Seleziona un vino valido', 'error');
  if (!navigator.onLine) return showToast('Connessione assente: resta su questa scheda e riprova quando torna la rete.', 'error');

  const acidita = parseInt(document.getElementById('slider-acidita').value);
  const corpo = parseInt(document.getElementById('slider-corpo').value);
  const persistenza = parseInt(document.getElementById('slider-persistenza').value);
  const emozione = state.emozioneSelezionata;

  if (!emozione) {
    showToast('Seleziona un’emozione prima di salvare', 'error');
    return;
  }

  setDraftStatus(candidate, 'saving', 'Salvataggio in corso…');
  const eventId = candidate.context.eventId;
  try {
    const payload = {
      eventId,
      wineId: vino.id,
      acidita,
      corpo,
      persistenza,
      emozione,
      baseVersion: candidate.baseVersion
    };
    const signature = JSON.stringify(payload);
    if (candidate.pendingRequest?.signature !== signature) {
      candidate.pendingRequest = { signature, payload: { ...payload, idempotencyKey: crypto.randomUUID() } };
    }
    const saved = await API.saveTasting(candidate.pendingRequest.payload);
    if (!isCurrentSession(candidate.context)) return;
    candidate.pendingRequest = null;
    const assaggio = { vino, acidita: saved.acidita, corpo: saved.corpo, persistenza: saved.persistenza, emozione: saved.emozione, version: saved.version, timestamp: new Date(saved.createdAt) };
    const existing = state.assaggi.findIndex(a => a.vino.id === vino.id);
    if (existing >= 0) {
      if (state.assaggi[existing].version <= assaggio.version) state.assaggi[existing] = assaggio;
    } else {
      state.assaggi.push(assaggio);
    }

    clearDnaCache();
    clearLeaderboardCache();
    // Un replay restituisce la risposta storica della richiesta, non il voto più recente.
    if (saved.replayed) {
      try { await loadState(API.getTastings); }
      catch { if (isCurrentSession(candidate.context)) state.tastingsLoaded = false; }
    }
    if (!currentDraft(candidate)) return;
    setDraftStatus(candidate, 'saved', 'Voto salvato.');
    showToast(`${vino.nome} salvato nel passaporto ✓`);
    // Al banco si assaggiano più vini di fila: la pagina della cantina resta aperta per il prossimo.
    if (cantinaView) {
      showCantinaChoice();
      renderCantinaOptions();
      globalThis.scrollTo?.({ top: 0, behavior: 'smooth' });
      return;
    }
    showScreen('home');
    renderHome();
  } catch (e) {
    if (!currentDraft(candidate)) return;
    if (e.status === 409) {
      candidate.pendingRequest = null;
      state.tastingsLoaded = false;
      setDraftStatus(candidate, 'conflict', 'Il voto o la disponibilità dell’evento sono cambiati. Carica il voto aggiornato prima di modificarlo: i valori qui inseriti saranno sostituiti.');
      return;
    }
    showToast(e.message || 'Errore nel salvataggio. Riprova.', 'error');
  } finally {
    if (currentDraft(candidate) && candidate.status === 'saving') setDraftStatus(candidate, 'ready', 'Salvataggio non confermato. Puoi riprovare.');
  }
}
