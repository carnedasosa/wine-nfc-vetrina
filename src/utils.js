// ═══════════════════════════════════════════════════
// UTILS — funzioni pure e helper DOM
// ═══════════════════════════════════════════════════

let toastTimer;

export function showToast(message, type = 'success') {
  const toast = document.getElementById('toast');
  if (!toast) return;

  toast.textContent = String(message);
  toast.classList.toggle('error', type === 'error');
  toast.classList.add('show');
  // Gli errori restano più a lungo: devono essere letti in piedi, con un calice in mano.
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), type === 'error' ? 6000 : 3500);
}

// Estrae l'email dal payload di un access token Supabase SENZA verificarlo: serve
// solo a mostrare al visitatore quale account aprirebbe il Magic Link. L'autorità
// resta il server: un token contraffatto viene comunque rifiutato allo scambio.
export function emailFromAccessToken(token) {
  try {
    const payload = String(token).split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const claims = JSON.parse(atob(payload));
    return typeof claims.email === 'string' && claims.email.includes('@') ? claims.email : '';
  } catch {
    return '';
  }
}

export function clearElement(element) {
  element.replaceChildren();
}

export function appendElement(parent, tagName, className, text) {
  const element = document.createElement(tagName);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = String(text);
  parent.appendChild(element);
  return element;
}

export function renderEmptyState(container, icon, title, message, padding = '', replace = true) {
  if (replace) clearElement(container);
  const empty = appendElement(container, 'div', 'empty-state');
  if (padding) empty.style.padding = padding;
  appendElement(empty, 'div', 'empty-state-icon', icon);
  appendElement(empty, 'div', 'empty-state-title', title);
  appendElement(empty, 'div', 'empty-state-text', message);
  return empty;
}

export function safeHexColor(value, fallback = '#6f3647') {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
    ? value
    : fallback;
}

export { calculateAverage, getTopEmotions } from './domain/sensory.mjs';

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  setTimeout(() => {
    anchor.remove();
    URL.revokeObjectURL(url);
  }, 100);
}
