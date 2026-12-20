import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { emailFromAccessToken } from '../src/utils.js';

const root = path.resolve(import.meta.dirname, '..');

function jwt(claims, encode = value => Buffer.from(JSON.stringify(value)).toString('base64url')) {
  return [encode({ alg: 'RS256', typ: 'JWT' }), encode(claims), 'signature'].join('.');
}

describe('guardia Magic Link', () => {
  describe('emailFromAccessToken', () => {
    it('estrae l’email dal payload di un JWT valido', () => {
      expect(emailFromAccessToken(jwt({ sub: 'x', email: 'ada@example.com' }))).toBe('ada@example.com');
    });

    it('gestisce i caratteri base64url (- e _) del payload', () => {
      // Run lunghe di '>' (0x3E) e '?' (0x3F) garantiscono gruppi 'Pj4+' e 'Pz8/'
      // nel base64 classico, cioè '-' e '_' nella variante base64url dei JWT.
      const token = jwt({ email: 'ada@example.com', note: '>'.repeat(30) + '?'.repeat(30) });
      expect(token.split('.')[1]).toMatch(/-/);
      expect(token.split('.')[1]).toMatch(/_/);
      expect(emailFromAccessToken(token)).toBe('ada@example.com');
    });

    it('restituisce stringa vuota per token malformati o senza email', () => {
      expect(emailFromAccessToken(undefined)).toBe('');
      expect(emailFromAccessToken('')).toBe('');
      expect(emailFromAccessToken('non-un-jwt')).toBe('');
      expect(emailFromAccessToken('a.b.c')).toBe('');
      expect(emailFromAccessToken(jwt({ sub: 'x' }))).toBe('');
      expect(emailFromAccessToken(jwt({ email: 42 }))).toBe('');
      expect(emailFromAccessToken(jwt({ email: 'senza-chiocciola' }))).toBe('');
    });

    it('non lancia mai: è solo informativa, l’autorità resta il server', () => {
      expect(() => emailFromAccessToken({})).not.toThrow();
      expect(() => emailFromAccessToken('..')).not.toThrow();
    });
  });

  describe('regressioni statiche sul flusso in app.js', () => {
    const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');

    it('i token del Magic Link passano dalla guardia, mai dallo scambio diretto', () => {
      expect(app).toMatch(/authPromise = authenticateFromMagicLink\(magicLinkTokens\)/);
      // L'unico uso di exchangeTokens è dentro la guardia, dopo getSession e la conferma.
      const guard = app.slice(app.indexOf('async function authenticateFromMagicLink'), app.indexOf('async function initApp'));
      expect(guard).toContain('await API.getSession()');
      expect(guard).toContain('window.confirm');
      expect(guard).toContain('API.exchangeTokens');
      expect(app.split('API.exchangeTokens').length).toBe(2);
      expect(guard.indexOf('API.getSession()')).toBeLessThan(guard.indexOf('API.exchangeTokens'));
    });

    it('una sessione attiva ha la precedenza sui token arrivati via URL', () => {
      const guard = app.slice(app.indexOf('async function authenticateFromMagicLink'), app.indexOf('async function initApp'));
      expect(guard).toMatch(/existing\?\.user\?\.id/);
      expect(guard).toMatch(/return existing/);
    });
  });
});
