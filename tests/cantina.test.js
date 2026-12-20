import { describe, expect, it } from 'vitest';
import { cantinaId, groupByCantina } from '../src/domain/cantina.mjs';
import { event, wines } from '../demo/catalogo.mjs';
const fiera = { event, wines };

describe('id delle cantine nei link dei tag', () => {
  it('toglie forma giuridica, accenti e simboli', () => {
    expect(cantinaId('Vento & Sàssi')).toBe('vento-sassi');
    expect(cantinaId('Società Agricola Lunastorta s.s.')).toBe('lunastorta');
    expect(cantinaId('Azienda Agricola Gattopigro')).toBe('gattopigro');
    expect(cantinaId('Tenuta Lunastorta')).toBe('tenuta-lunastorta');
  });

  it('non resta vuoto se il nome è solo una forma giuridica', () => {
    expect(cantinaId('Azienda Agricola')).toBe('azienda-agricola');
  });

  it('nel catalogo della demo è l’inizio dell’id di ogni vino della cantina', () => {
    for (const wine of fiera.wines) expect(wine.id.startsWith(cantinaId(wine.cantina) + '-')).toBe(true);
  });
});

describe('vini raggruppati per cantina', () => {
  it('tiene l’ordine del catalogo e unisce i nomi con lo stesso id', () => {
    const groups = groupByCantina([
      { id: 'a1', cantina: 'Cantina A' }, { id: 'b1', cantina: 'Cantina B' },
      { id: 'a2', cantina: 'cantina a' }, { id: 'x' }
    ]);
    expect(groups.map(group => [group.id, group.nome, group.vini.map(wine => wine.id)])).toEqual([
      ['cantina-a', 'Cantina A', ['a1', 'a2']],
      ['cantina-b', 'Cantina B', ['b1']]
    ]);
  });

  it('nel catalogo della demo ogni cantina ha un id distinto', () => {
    const groups = groupByCantina(fiera.wines);
    expect(groups.length).toBe(new Set(fiera.wines.map(wine => wine.cantina)).size);
  });
});
