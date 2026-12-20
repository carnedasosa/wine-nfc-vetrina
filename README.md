# Passaporto del vino

Una web app per fiere del vino. Avvicini il telefono al tag NFC sul tavolo di una cantina, scegli il vino, registri l'assaggio e ottieni il tuo **Wine DNA**, un riepilogo di quello che hai sentito.

L'ho progettata e sviluppata per la fiera **Sovranaturale** (Bari, 25 e 26 ottobre 2026). Questa è la versione pubblica: **cantine, vini e nickname sono inventati**.

**[Prova la demo online](https://wine-nfc-vetrina.vercel.app)**

| Tag | Vino | Assaggio | Wine DNA |
|---|---|---|---|
| ![Quattro fogli con i tag simulati](docs/schermate/telefono-1-tag.png) | ![Pagina di una cantina con la scelta del vino](docs/schermate/telefono-2-vino.png) | ![Intensità ed emozione dell'assaggio](docs/schermate/telefono-3-assaggio.png) | ![Riepilogo Wine DNA](docs/schermate/telefono-5-wine-dna.png) |

## Provala

Online: <https://wine-nfc-vetrina.vercel.app>. Tocca uno dei quattro fogli: al posto del tag NFC c'è un link dello stesso tipo. Non servono email né account, e gli assaggi restano nella scheda del browser.

Sul tuo computer serve solo Node.js 22.13 o successivo, nella serie 22, senza `npm install`, database o chiavi:

```sh
node scripts/demo.cjs
```

Poi apri <http://localhost:4180>.

## Il problema

In fiera si assaggiano molti vini in piedi, con un calice in mano, e il giorno dopo se ne ricordano pochi. Serviva qualcosa di rapido, senza app da installare e usabile anche da chi non è esperto.

## Cosa ho fatto

Sono l'unico autore del progetto: interfaccia, API, database, accesso via email, test e pubblicazione. Ho usato Claude Code come assistente durante lo sviluppo.

## Scelte tecniche

- **Frontend in JavaScript senza framework.** Poche schermate, nessun passaggio di compilazione, niente script da altri siti.
- **Un doppio tocco non crea due voti.** Ogni salvataggio ha una chiave propria e una versione, dentro una transazione PostgreSQL serializzabile: [tasting-store.js](server/lib/tasting-store.js).
- **L'AI può mancare, il risultato no.** Se Gemini non risponde entro 8 secondi, il Wine DNA usa un riepilogo calcolato dai dati. Due richieste insieme fanno una sola chiamata: [dna-generation.js](server/lib/dna-generation.js).
- **Accesso con codice via email.** Nessuna password, sessione in cookie non leggibili da JavaScript, protezione CSRF e limiti di frequenza: [http-security.js](server/lib/http-security.js).
- **Stesse regole per browser e server.** Medie ed etichette stanno in un solo modulo: [sensory.mjs](src/domain/sensory.mjs).

Stack: JavaScript, Node.js, PostgreSQL con Prisma, Supabase Auth, Upstash Redis, Gemini, Vercel.

## Risultati

- **Circa 60 persone** l'hanno usata, secondo la mia stima.
- **44 assaggi salvati** dai visitatori, dalle metriche del servizio.
- Nessun errore applicativo nei due giorni.
- Catalogo finale: 103 vini di 17 cantine.

**Cosa ho imparato.** Il primo giorno il catalogo copriva 10 cantine su 38 e i visitatori non hanno usato l'app. Il secondo, con più cantine, sono arrivati 44 assaggi. La prossima volta parto dalla raccolta dei vini, non dal codice.

## Com'è fatta questa versione

| Cartella | Contenuto |
|---|---|
| `src/`, `app.js` | L'interfaccia usata in fiera, con marchio e testi neutri |
| `demo/` | Catalogo inventato e un piccolo backend che risponde nel browser |
| `server/` | Il codice del backend vero, da leggere: la demo non lo pubblica |
| `tests/` | 232 test automatici |

Nella demo il Wine DNA usa il riepilogo calcolato, senza AI. Su Vercel è un sito statico, senza variabili da configurare.

```sh
npm ci
npm run check     # lint, tipi, test e build
npm run test:db   # facoltativo: PostgreSQL locale, indirizzo in TEST_DATABASE_URL
```

![Wine DNA e storia da condividere, su PC](docs/schermate/pc-6-storia.png)
