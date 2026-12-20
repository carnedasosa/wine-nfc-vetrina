// Entra in gioco prima di app.js: l'app resta quella vera, cambia solo chi risponde a /api/*.
import { groupByCantina } from '../src/domain/cantina.mjs';
import { createDemoBackend, DEMO_USER } from './backend.mjs';
import { event, wines } from './catalogo.mjs';

function safeStorage(name) {
  try { return window[name]; } catch { return undefined; }
}

const backend = createDemoBackend({ storage: safeStorage('sessionStorage') });
const networkFetch = window.fetch.bind(window);

window.fetch = async (input, options = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url, window.location.href);
  if (url.origin !== window.location.origin || !url.pathname.startsWith('/api/')) return networkFetch(input, options);
  const body = typeof options.body === 'string' ? JSON.parse(options.body) : undefined;
  const result = backend.handle((options.method || 'GET').toUpperCase(), url.href, body);
  return new Response(result.body === null ? null : JSON.stringify(result.body), {
    status: result.status,
    headers: { 'Content-Type': 'application/json', ...result.headers }
  });
};

// Nella demo il tutorial si apre solo dal profilo: il percorso parte subito dal tag.
try { safeStorage('localStorage')?.setItem(`vino-tutorial:v1:${DEMO_USER.id}`, 'done'); } catch { /* Facoltativo. */ }

const tavolo = document.getElementById('demo-tavolo');
const fogli = document.getElementById('demo-fogli');
for (const cantina of groupByCantina(wines)) {
  const item = document.createElement('li');
  const link = document.createElement('a');
  link.className = 'demo-foglio';
  // Lo stesso formato di link scritto nei tag NFC.
  link.href = `/?eventId=${event.id}&cantina=${cantina.id}`;
  const logo = document.createElement('img');
  logo.src = `/assets/cantine/${cantina.id}.svg`;
  logo.alt = '';
  logo.width = 84;
  logo.height = 56;
  const nome = document.createElement('strong');
  nome.textContent = cantina.nome;
  const invito = document.createElement('span');
  invito.textContent = 'Avvicina qui il telefono';
  link.append(logo, nome, invito);
  item.append(link);
  fogli.append(item);
}

document.getElementById('demo-open-btn').addEventListener('click', () => tavolo.showModal());
document.getElementById('demo-close-btn').addEventListener('click', () => tavolo.close());
// Chi arriva senza il link di un tag trova prima il tavolo.
if (!new URLSearchParams(window.location.search).has('eventId')) tavolo.showModal();
