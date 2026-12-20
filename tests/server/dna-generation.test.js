import { describe, expect, it, vi } from 'vitest';
const { generateDna, readCachedDna, generationConfig } = require('../../server/lib/dna-generation');

const env = { AI_ENABLED: 'true', GEMINI_API_KEY: 'key', GEMINI_MODEL: 'model' };
const input = { eventId: 'event', userId: 'user', versionHash: 'hash', fallbackText: 'Riepilogo', stats: { assaggiCount: 1, averages: {}, topEmo: [] } };

function database(row = null) {
  return { dnaProfile: {
    findUnique: vi.fn().mockResolvedValue(row),
    create: vi.fn(async ({ data }) => ({ id: 'row', ...data })),
    updateMany: vi.fn().mockResolvedValue({ count: 1 })
  } };
}
function gemini(finishReason, text = 'Tre frasi sul profilo.') {
  return vi.fn().mockResolvedValue(new Response(JSON.stringify({ candidates: [{ finishReason, content: { parts: [{ text }] } }] }), { status: 200 }));
}
const budget = vi.fn().mockResolvedValue({ allowed: true });

describe('generazione Wine DNA', () => {
  it('usa il testo del modello solo con finishReason STOP', async () => {
    const result = await generateDna(database(), input, { env, fetchImpl: gemini('STOP'), budget });
    expect(result).toEqual({ dnaText: 'Tre frasi sul profilo.', fallback: false, pending: false });
  });

  it('una risposta troncata da MAX_TOKENS ricade sul riepilogo descrittivo', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const result = await generateDna(database(), input, { env, fetchImpl: gemini('MAX_TOKENS', 'Tre frasi tronc'), budget });
    expect(result).toEqual({ dnaText: 'Riepilogo', fallback: true, pending: false });
    expect(warn).toHaveBeenCalledWith('DNA: risposta Gemini scartata', 'MAX_TOKENS');
    warn.mockRestore();
  });

  it('chiede un ragionamento basso per non esaurire il tetto di output', async () => {
    const fetchImpl = gemini('STOP');
    await generateDna(database(), input, { env, fetchImpl, budget });
    const body = JSON.parse(fetchImpl.mock.calls[0][1].body);
    expect(body.generationConfig).toEqual({ maxOutputTokens: 2048, thinkingConfig: { thinkingLevel: 'low' } });
    expect(generationConfig({ GEMINI_THINKING_LEVEL: 'off' })).toEqual({ maxOutputTokens: 2048 });
    expect(generationConfig({ GEMINI_THINKING_LEVEL: 'MINIMAL' }).thinkingConfig).toEqual({ thinkingLevel: 'minimal' });
  });

  it('la lettura della cache non crea righe e ignora i fallback scaduti con AI attiva', async () => {
    const fresh = database({ testo: 'Salvato', fallback: false, generationToken: null, leaseUntil: null });
    expect(await readCachedDna(fresh, input, { env })).toEqual({ dnaText: 'Salvato', fallback: false, pending: false });
    const stale = database({ testo: 'Riepilogo', fallback: true, generationToken: null, leaseUntil: new Date(0) });
    expect(await readCachedDna(stale, input, { env })).toBeNull();
    expect(await readCachedDna(database(), input, { env })).toBeNull();
    expect(stale.dnaProfile.create).not.toHaveBeenCalled();
  });
});
