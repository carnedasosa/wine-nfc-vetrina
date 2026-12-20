// ═══════════════════════════════════════════════════
// UI / HOME — render del passaporto senza sink HTML
// ═══════════════════════════════════════════════════

import { state, viniDB } from '../state.js';
import { groupByCantina } from '../domain/cantina.mjs';
import {
  appendElement,
  calculateAverage,
  clearElement,
  renderEmptyState,
  safeHexColor
} from '../utils.js';

function makeKeyboardClickable(element, callback) {
  element.tabIndex = 0;
  element.setAttribute('role', 'button');
  element.addEventListener('click', callback);
  element.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      callback();
    }
  });
}

function renderStats(container, assaggi) {
  const row = appendElement(container, 'div', 'stats-row');
  const stats = [
    [assaggi.length, 'Assaggi'],
    [assaggi.length ? calculateAverage(assaggi, 'acidita') : '—', 'Acidità media'],
    [assaggi.length ? calculateAverage(assaggi, 'corpo') : '—', 'Corpo medio']
  ];

  stats.forEach(([value, label]) => {
    const card = appendElement(row, 'div', 'stat-card');
    appendElement(card, 'div', 'stat-number', value);
    appendElement(card, 'div', 'stat-label', label);
  });
}

function renderDnaTeaser(container, openDna) {
  const teaser = appendElement(container, 'div', 'dna-teaser');
  makeKeyboardClickable(teaser, openDna);
  appendElement(teaser, 'div', 'dna-teaser-label', 'Wine DNA · Aggiornato ora');
  appendElement(teaser, 'div', 'dna-teaser-text', 'Scopri il tuo profilo sensoriale completo');
  const action = appendElement(teaser, 'div', 'dna-teaser-action', 'Vedi analisi completa ');
  appendElement(action, 'span', 'dna-teaser-arrow', '→');
}

// Accesso senza tag (tag che non risponde, telefono senza NFC): una tendina nativa regge anche decine di cantine.
function renderCantinaPicker(container, openCantina) {
  const cantine = groupByCantina(viniDB).sort((a, b) => a.nome.localeCompare(b.nome, 'it', { sensitivity: 'base' }));
  if (!cantine.length) return;
  const picker = appendElement(container, 'div', 'cantina-picker');
  const label = appendElement(picker, 'label', 'input-label', 'Cantine in fiera');
  label.htmlFor = 'home-cantina-select';
  const row = appendElement(picker, 'div', 'cantina-picker-row');
  const select = appendElement(row, 'select', 'input-field wine-select');
  select.id = 'home-cantina-select';
  appendElement(select, 'option', '', 'Scegli una cantina').value = '';
  cantine.forEach(cantina => { appendElement(select, 'option', '', cantina.nome).value = cantina.id; });
  const open = appendElement(row, 'button', 'btn-secondary', 'Apri');
  open.type = 'button';
  open.addEventListener('click', () => {
    if (select.value) openCantina(select.value);
    else select.focus();
  });
}

function renderSectionHeader(container, assaggiCount) {
  const header = appendElement(container, 'div', 'section-header');
  appendElement(header, 'span', 'section-title', 'I tuoi assaggi');
  appendElement(header, 'span', 'section-count', `${assaggiCount} / ${viniDB.length}`);
}

function renderWineCard(container, tasting, openWine) {
  const vino = tasting.vino || {};
  const card = appendElement(container, 'div', 'wine-card');
  makeKeyboardClickable(card, () => openWine(vino));
  card.setAttribute('aria-label', `Apri ${String(vino.nome || 'vino')}`);

  // Il colore del vino resta come tinta piena nel tondo, senza emoji.
  const colorBadge = appendElement(card, 'div', 'wine-card-color');
  colorBadge.setAttribute('aria-hidden', 'true');
  colorBadge.style.backgroundColor = safeHexColor(vino.colore);

  const info = appendElement(card, 'div', 'wine-card-info');
  appendElement(info, 'div', 'wine-card-name', vino.nome || 'Vino');
  appendElement(info, 'div', 'wine-card-cantina', `${vino.cantina || 'Cantina'} · ${vino.annata || '—'}`);

  const ratings = appendElement(info, 'div', 'wine-card-ratings');
  appendElement(ratings, 'span', 'rating-pill', `Ac. ${tasting.acidita}/5`);
  appendElement(ratings, 'span', 'rating-pill', `Corpo ${tasting.corpo}/5`);
  appendElement(ratings, 'span', 'rating-pill', tasting.emozione || '—');

  const score = Number(tasting.acidita) + Number(tasting.corpo) + Number(tasting.persistenza);
  appendElement(card, 'div', 'wine-card-score', Number.isFinite(score) ? score : '—');
}

/**
 * @param {(vino: object) => void} openWine
 * @param {() => void} openDna
 * @param {(cantinaId: string) => void} [openCantina]
 */
export function renderHome(openWine, openDna, openCantina) {
  const container = document.getElementById('home-content');
  const assaggi = Array.isArray(state.assaggi) ? state.assaggi : [];
  clearElement(container);

  renderStats(container, assaggi);
  if (openCantina) renderCantinaPicker(container, openCantina);
  if (assaggi.length > 0) renderDnaTeaser(container, openDna);
  renderSectionHeader(container, assaggi.length);

  if (assaggi.length === 0) {
    renderEmptyState(
      container,
      '',
      'Nessun assaggio ancora',
      'Avvicina il telefono al tag NFC di una cantina, oppure sceglila qui sopra.',
      '',
      false
    );
    return;
  }

  assaggi.slice().reverse().forEach(tasting => {
    renderWineCard(container, tasting, openWine);
  });
}
