import { describe, expect, it, vi } from 'vitest';

const {
  AccountLinkError,
  linkVerifiedIdentity,
  publicUser
} = require('../../server/lib/user-account');

const SUBJECT = '11111111-1111-4111-8111-111111111111';

function memoryDb(initialUsers = []) {
  const users = initialUsers.map(user => ({ authSubject: null, ...user }));

  const matchesEmail = (user, criterion) =>
    typeof user.email === 'string' &&
    user.email.toLowerCase() === String(criterion.equals).toLowerCase();

  const api = {
    async findUnique({ where }) {
      if (where.authSubject !== undefined) {
        return users.find(user => user.authSubject === where.authSubject) || null;
      }
      if (where.id !== undefined) return users.find(user => user.id === where.id) || null;
      return null;
    },
    async findFirst({ where }) {
      return users.find(user =>
        matchesEmail(user, where.email) &&
        (!where.id?.not || user.id !== where.id.not)
      ) || null;
    },
    async findMany({ where, take }) {
      return users.filter(user => matchesEmail(user, where.email)).slice(0, take);
    },
    async update({ where, data }) {
      const user = users.find(candidate => candidate.id === where.id);
      if (!user) throw Object.assign(new Error('not found'), { code: 'P2025' });
      Object.assign(user, data);
      return { ...user };
    },
    async updateMany({ where, data }) {
      const user = users.find(candidate =>
        candidate.id === where.id
        && (where.authSubject === undefined || candidate.authSubject === where.authSubject)
        && (!where.OR || where.OR.some(option => candidate.nome === option.nome))
      );
      if (!user) return { count: 0 };
      Object.assign(user, data);
      return { count: 1 };
    },
    async create({ data }) {
      if (users.some(user =>
        user.email === data.email ||
        (data.authSubject && user.authSubject === data.authSubject)
      )) {
        throw Object.assign(new Error('unique'), { code: 'P2002' });
      }
      const user = {
        id: `aaaaaaaa-aaaa-4aaa-8aaa-${String(users.length + 1).padStart(12, '0')}`,
        ...data
      };
      users.push(user);
      return { ...user };
    }
  };

  return {
    users,
    user: api,
    async $transaction(callback) { return callback({ user: api }); }
  };
}

describe('linking identità Supabase', () => {
  it('il Magic Link conserva il nome di un account già collegato', async () => {
    const db = memoryDb([{ id: 'user', authSubject: SUBJECT, nome: 'Nome scelto', email: 'ada@example.com' }]);
    const result = await linkVerifiedIdentity({ id: SUBJECT, email: 'ada@example.com' }, 'ada', db, { preserveExistingName: true });
    expect(result.nome).toBe('Nome scelto');
  });

  it('il Magic Link conserva il nome legacy e usa il fallback per nomi assenti', async () => {
    for (const original of ['Nome legacy', null, '']) {
      const db = memoryDb([{ id: 'legacy', nome: original, email: 'ada@example.com' }]);
      const result = await linkVerifiedIdentity({ id: SUBJECT, email: 'ada@example.com' }, 'ada', db, { preserveExistingName: true });
      expect(result.nome).toBe(original || 'ada');
      expect(db.users[0].authSubject).toBe(SUBJECT);
    }
  });

  it('il fallback non sovrascrive un nome impostato dopo la lettura', async () => {
    const db = memoryDb([{ id: 'user', authSubject: SUBJECT, nome: null, email: 'ada@example.com' }]);
    const find = db.user.findUnique;
    vi.spyOn(db.user, 'findUnique').mockImplementationOnce(async args => {
      const snapshot = { ...await find(args) };
      db.users[0].nome = 'Modifica concorrente';
      return snapshot;
    });
    const result = await linkVerifiedIdentity({ id: SUBJECT, email: 'ada@example.com' }, 'ada', db, { preserveExistingName: true });
    expect(result.nome).toBe('Modifica concorrente');
  });

  it('preserva il nome anche nel recupero di una creazione concorrente', async () => {
    const db = memoryDb([{ id: 'user', authSubject: SUBJECT, nome: 'Nome concorrente', email: 'ada@example.com' }]);
    vi.spyOn(db, '$transaction').mockRejectedValueOnce(Object.assign(new Error('unique'), { code: 'P2002' }));
    const result = await linkVerifiedIdentity({ id: SUBJECT, email: 'ada@example.com' }, 'ada', db, { preserveExistingName: true });
    expect(result.nome).toBe('Nome concorrente');
  });

  it('collega una sola corrispondenza legacy case-insensitive dopo verifica', async () => {
    const db = memoryDb([{
      id: '22222222-2222-4222-8222-222222222222',
      nome: 'Vecchio nome',
      email: 'Ada@Example.com'
    }]);

    const user = await linkVerifiedIdentity({
      id: SUBJECT,
      email: 'ada@example.com'
    }, 'Ada', db);

    expect(user).toEqual({
      id: '22222222-2222-4222-8222-222222222222',
      nome: 'Ada',
      email: 'ada@example.com'
    });
    expect(db.users[0].authSubject).toBe(SUBJECT);
  });

  it('non collega automaticamente duplicati case-insensitive', async () => {
    const db = memoryDb([
      {
        id: '22222222-2222-4222-8222-222222222222',
        nome: 'Uno',
        email: 'same@example.com'
      },
      {
        id: '33333333-3333-4333-8333-333333333333',
        nome: 'Due',
        email: 'SAME@example.com'
      }
    ]);

    await expect(linkVerifiedIdentity({
      id: SUBJECT,
      email: 'same@example.com'
    }, 'Nome', db)).rejects.toBeInstanceOf(AccountLinkError);
    expect(db.users.every(user => user.authSubject === null)).toBe(true);
  });

  it('impedisce di sostituire un subject già collegato', async () => {
    const db = memoryDb([{
      id: '22222222-2222-4222-8222-222222222222',
      authSubject: '99999999-9999-4999-8999-999999999999',
      nome: 'Ada',
      email: 'ada@example.com'
    }]);

    await expect(linkVerifiedIdentity({
      id: SUBJECT,
      email: 'ada@example.com'
    }, 'Attacker', db)).rejects.toMatchObject({ code: 'ACCOUNT_LINK_CONFLICT' });
    expect(db.users[0].authSubject).toBe('99999999-9999-4999-8999-999999999999');
  });

  it('crea un profilo nuovo solo con email e subject verificati', async () => {
    const db = memoryDb();
    const user = await linkVerifiedIdentity({
      id: SUBJECT,
      email: 'new@example.com'
    }, 'Nuovo utente', db);

    expect(user).toMatchObject({ nome: 'Nuovo utente', email: 'new@example.com' });
    expect(db.users).toHaveLength(1);
    expect(db.users[0].authSubject).toBe(SUBJECT);
  });

  it('non espone mai authSubject nel profilo pubblico', () => {
    expect(publicUser({
      id: 'id',
      nome: 'Ada',
      email: 'ada@example.com',
      authSubject: SUBJECT
    })).toEqual({ id: 'id', nome: 'Ada', email: 'ada@example.com' });
  });
});
