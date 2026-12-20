// Id delle cantine per i link dei tag NFC: lo usano l’app e lo script che prepara i link, quindi deve restare identico.
// Un tag già scritto smette di funzionare se cambia il risultato per lo stesso nome.

/** @param {unknown} value */
export function slug(value) {
  return String(value ?? '').normalize('NFD').replace(/[̀-ͯ]/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

// Forme giuridiche tolte solo dagli id, per lasciare spazio nel link; il nome mostrato non cambia.
export const LEGAL_FORM = /^(azienda|societa|soc) agricola |^(azienda|societa) vinicola | (s s|s r l|s a s|s n c|s s a)$/g;

/** Radice degli id: è anche l'inizio dell'id di ogni vino della cantina. @param {unknown} nome */
export function cantinaStem(nome) {
  return slug(nome).replaceAll('-', ' ').replace(LEGAL_FORM, '');
}

/** @param {unknown} nome */
export function cantinaId(nome) {
  return slug(cantinaStem(nome)) || slug(nome);
}

/**
 * Cantine del catalogo nell'ordine del primo vino, ognuna con i suoi vini nell'ordine ricevuto.
 * @template {{cantina?: string}} W
 * @param {W[]} wines
 * @returns {{id: string, nome: string, vini: W[]}[]}
 */
export function groupByCantina(wines) {
  /** @type {Map<string, {id: string, nome: string, vini: W[]}>} */
  const groups = new Map();
  for (const wine of Array.isArray(wines) ? wines : []) {
    const id = cantinaId(wine?.cantina);
    if (!id) continue;
    if (!groups.has(id)) groups.set(id, { id, nome: String(wine.cantina), vini: [] });
    groups.get(id)?.vini.push(wine);
  }
  return [...groups.values()];
}
