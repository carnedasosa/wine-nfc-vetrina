// Catalogo della demo: cantine, vini e nickname sono inventati.
export const event = Object.freeze({
  id: 'demo',
  nome: 'Fiera dimostrativa',
  inizio: '2026-01-01T08:00:00Z',
  fine: '2099-12-31T20:00:00Z',
  timezone: 'Europe/Rome',
  open: true,
  leaderboard: true
});

const vino = (id, nome, cantina, annata, vitigno, territorio, colore, desc) =>
  Object.freeze({ id, nome, cantina, annata, vitigno, territorio, colore, desc });

// L'id di ogni vino comincia con l'id della cantina, come nel catalogo vero.
export const wines = Object.freeze([
  vino('tenuta-lunastorta-mezzaluna-2023', 'Mezzaluna', 'Tenuta Lunastorta', '2023', 'Primitivo', 'Murgia, Puglia', '#6b1f3a',
    'Rosso fermentato in cemento. Prugna, pepe e un finale asciutto.'),
  vino('tenuta-lunastorta-marea-bianca-2024', 'Marea Bianca', 'Tenuta Lunastorta', '2024', 'Fiano', 'Murgia, Puglia', '#e3c767',
    'Bianco teso e salino, senza filtrazione.'),
  vino('tenuta-lunastorta-eclissi-2022', 'Eclissi', 'Tenuta Lunastorta', '2022', 'Negroamaro', 'Murgia, Puglia', '#4a1830',
    'Rosso profondo, con macerazione lunga e tannino fitto.'),
  vino('masseria-ventolento-brezza-2024', 'Brezza', 'Masseria Ventolento', '2024', 'Verdeca', 'Valle d’Itria, Puglia', '#ead98a',
    'Bianco leggero, da erbe di campo e limone.'),
  vino('masseria-ventolento-tramontana-2021', 'Tramontana', 'Masseria Ventolento', '2021', 'Susumaniello', 'Valle d’Itria, Puglia', '#7a2342',
    'Rosso scattante: amarena, macchia e acidità viva.'),
  vino('masseria-ventolento-bonaccia-2023', 'Bonaccia', 'Masseria Ventolento', '2023', 'Minutolo', 'Valle d’Itria, Puglia', '#d98b3a',
    'Macerato sulle bucce, con tè, albicocca secca e scorza.'),
  vino('podere-gattopigro-fusa-2024', 'Fusa', 'Podere Gattopigro', '2024', 'Bombino Nero', 'Gargano, Puglia', '#e58a8f',
    'Rosato morbido, di melagrana e rosa canina.'),
  vino('podere-gattopigro-sette-vite-2022', 'Sette Vite', 'Podere Gattopigro', '2022', 'Nero di Troia', 'Gargano, Puglia', '#5a1a33',
    'Rosso di carattere: viola, cuoio e tannino che si distende.'),
  vino('podere-gattopigro-pennichella-2023', 'Pennichella', 'Podere Gattopigro', '2023', 'Bombino Bianco', 'Gargano, Puglia', '#f0e2a0',
    'Frizzante rifermentato in bottiglia, da bere fresco.'),
  vino('vigne-tredicisassi-primo-sasso-2023', 'Primo Sasso', 'Vigne Tredicisassi', '2023', 'Negroamaro', 'Salento, Puglia', '#8b2045',
    'Rosso quotidiano, con frutto croccante e sorso rapido.'),
  vino('vigne-tredicisassi-pietra-calda-2021', 'Pietra Calda', 'Vigne Tredicisassi', '2021', 'Primitivo', 'Salento, Puglia', '#57152f',
    'Rosso caldo e pieno, maturato in anfora.'),
  vino('vigne-tredicisassi-ghiaia-2024', 'Ghiaia', 'Vigne Tredicisassi', '2024', 'Malvasia Nera', 'Salento, Puglia', '#d9737f',
    'Rosato sapido, con una nota di agrume.')
]);

export const classifica = Object.freeze([
  ['Calice Vagabondo', 9], ['Tannino Gentile', 8], ['Sorso Lento', 7], ['Bollicina Distratta', 6], ['Naso Curioso', 5],
  ['Tappo Saltato', 4], ['Uva Passeggera', 3], ['Brindisi Timido', 2], ['Goccia Nuova', 1]
].map(([nome, tastingsCount]) => Object.freeze({ nome, tastingsCount })));
