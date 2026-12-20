import { describe, it, expect } from 'vitest';
const { isValidEmail, isValidRating } = require('../../server/utils/validation');

describe('Validation Utils', () => {
  describe('isValidEmail', () => {
    it('dovrebbe accettare email valide', () => {
      expect(isValidEmail('test@example.com')).toBe(true);
      expect(isValidEmail('nome.cognome@example.com')).toBe(true);
    });

    it('dovrebbe rifiutare email non valide', () => {
      expect(isValidEmail('test')).toBe(false);
      expect(isValidEmail('test@')).toBe(false);
      expect(isValidEmail('@example.com')).toBe(false);
      expect(isValidEmail('test@.com')).toBe(false);
      expect(isValidEmail('')).toBe(false);
      expect(isValidEmail(null)).toBe(false);
    });
  });

  describe('isValidRating', () => {
    it('dovrebbe accettare interi tra 1 e 5', () => {
      expect(isValidRating(1)).toBe(true);
      expect(isValidRating(3)).toBe(true);
      expect(isValidRating(5)).toBe(true);
      expect(isValidRating('4')).toBe(true); // se passato come stringa
    });

    it('dovrebbe rifiutare valori fuori range', () => {
      expect(isValidRating(0)).toBe(false);
      expect(isValidRating(6)).toBe(false);
      expect(isValidRating(-1)).toBe(false);
    });

    it('dovrebbe rifiutare decimali o valori non numerici', () => {
      expect(isValidRating(3.5)).toBe(false);
      expect(isValidRating('tre')).toBe(false);
      expect(isValidRating(null)).toBe(false);
      expect(isValidRating(undefined)).toBe(false);
    });
  });
});

describe('caratteri invisibili nei testi', () => {
  const { validateName } = require('../../server/utils/validation');
  it.each(['\u202eAda', 'A\u200bda','Ada\u2066'])('rifiuta %j', value => {
    expect(() => validateName(value, 'nickname')).toThrow();
  });
  it('accetta le emoji composte con ZWJ', () => {
    expect(validateName('Ada 👩‍🍳', 'nickname')).toBe('Ada 👩‍🍳');
  });
});

describe('filtro dei nickname', () => {
  const { validateName, isBlockedNickname, ValidationError } = require('../../server/utils/validation');
  it.each([
    'cazzo', 'CAZZO', 'Cazzzzo', 'c4zz0', 'kazzo', 'c a z z o', 'c.a.z.z.o', 'càzzo', 'cazzata',
    'testadicazzo', 'Stronzo99', 'porco dio', 'Porco   Dio', 'diocane', 'vaffanculo', 'figlio di puttana', 'merda'
  ])('rifiuta %j', value => {
    expect(isBlockedNickname(value)).toBe(true);
    expect(() => validateName(value, 'nickname')).toThrow(ValidationError);
  });
  it.each([
    'Negroamaro', 'Nero di Troia', 'Ca Zingaro', 'Dio Canepa', 'Primitivo Lover', 'Ada 👩‍🍳', 'Porco Rosso', 'Dio'
  ])('accetta %j', value => {
    expect(isBlockedNickname(value)).toBe(false);
    expect(validateName(value, 'nickname')).toBe(value);
  });
  it('il messaggio arriva al visitatore e il nome privato non è filtrato', () => {
    expect(() => validateName('cazzo', 'nickname')).toThrow('Il nickname contiene parole non ammesse. Scegline un altro.');
    expect(validateName('Cazzaniga', 'nome')).toBe('Cazzaniga');
  });
});
