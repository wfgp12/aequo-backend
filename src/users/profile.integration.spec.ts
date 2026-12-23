import { Logger } from '@nestjs/common';
import { failReadsOf } from '../../test/cards/card-debt-scenario.js';
import { day, useProfileEnvironment } from '../../test/users/profile-harness.js';

// Paquete 108 (RF-49 propuesto): `GET /users/me` suma `transactionCount`, el número de transacciones del usuario.
// Criterios CA-RF49-01 a 12 (`criteria/10-profile-transaction-count.md`). Integración: `AuthModule` y `UsersModule` reales,
// guard de sesión real y MongoDB simulado. Los usuarios se crean con el login de verdad.
describe('GET /users/me: cuántas transacciones ha registrado el usuario', () => {
  const e = useProfileEnvironment();

  const countOf = async (who: Parameters<typeof e.profile>[0]) => {
    const response = await e.profile(who);
    expect(response.status).toBe(200);
    return response.body.transactionCount as unknown;
  };

  it('CA-RF49-01 un usuario sin transacciones tiene exactamente 0', async () => {
    const ana = await e.login('uid-ana');

    const response = await e.profile(ana);

    expect(response.status).toBe(200);
    expect(response.body.transactionCount).toBe(0);
  });

  it('CA-RF49-02 cada transacción registrada suma una', async () => {
    const ana = await e.login('uid-ana');

    const counts: unknown[] = [];
    await e.registerTransaction(ana, { type: 'INCOME', amount: 2000000, categoryId: e.salary.id });
    counts.push(await countOf(ana));
    await e.registerTransaction(ana, { amount: 50000 });
    counts.push(await countOf(ana));
    await e.registerTransaction(ana, { amount: 30000 });
    counts.push(await countOf(ana));

    expect(counts).toEqual([1, 2, 3]);
    for (const count of counts) expect(Number.isInteger(count)).toBe(true);
  });

  it('CA-RF49-03 cuenta solo las transacciones del propio usuario', async () => {
    const ana = await e.login('uid-ana');
    const luis = await e.login('uid-luis');
    for (let i = 0; i < 3; i++) await e.registerTransaction(ana);
    for (let i = 0; i < 5; i++) await e.registerTransaction(luis);

    expect(await countOf(ana)).toBe(3);
    expect(await countOf(luis)).toBe(5);

    await e.registerTransaction(luis);

    expect(await countOf(ana)).toBe(3);
    expect(await countOf(luis)).toBe(6);
  });

  it('CA-RF49-04 cuenta todos los flowType: ordinarias, préstamo recibido, abono a deuda y pago de tarjeta', async () => {
    const ana = await e.login('uid-ana');
    await e.registerTransaction(ana, { type: 'INCOME', amount: 2000000, categoryId: e.salary.id });
    await e.registerTransaction(ana, { amount: 50000 });
    const loan = await e.send('post', '/debts/loans', ana, { creditor: 'Pedro', amount: 500000, date: '2026-12-01' });
    expect(loan.status).toBe(201);
    const payment = await e.send('post', `/debts/${loan.body.debt.id}/payments`, ana, { amount: 100000, date: '2026-12-05' });
    expect(payment.status).toBe(201);
    const cardId = await e.registerCard(ana);
    const cardPayment = await e.send('post', `/cards/${cardId}/payments`, ana, {
      value: 300000,
      date: '2026-12-05',
      paymentMethod: 'TRANSFER',
      description: 'Pago de diciembre',
    });
    expect(cardPayment.status).toBe(201);

    expect(e.transactions.docs.map((doc) => doc.flowType).sort()).toEqual([
      'BORROWED_MONEY',
      'CARD_PAYMENT',
      'DEBT_PAYMENT',
      'REGULAR',
      'REGULAR',
    ]);
    expect(await countOf(ana)).toBe(5);
  });

  it('CA-RF49-05 una compra con tarjeta no suma y un avance suma una sola transacción', async () => {
    const ana = await e.login('uid-ana');
    const cardId = await e.registerCard(ana);

    const purchase = await e.send('post', `/cards/${cardId}/purchases`, ana, {
      description: 'Televisor',
      categoryId: e.home.id,
      value: 80000,
      installments: 1,
      firstPayment: '2026-12',
      date: '2026-12-02',
    });
    expect(purchase.status).toBe(201);
    const afterPurchase = await countOf(ana);

    const advance = await e.send('post', `/cards/${cardId}/cash-advances`, ana, {
      value: 500000,
      installments: 6,
      firstPayment: '2026-12',
      date: '2026-12-03',
    });
    expect(advance.status).toBe(201);
    const afterAdvance = await countOf(ana);

    // Lo que hay en la base: dos documentos de compras y una sola transacción (el dinero recibido del avance).
    expect(e.purchases.docs).toHaveLength(2);
    expect(e.transactions.docs).toHaveLength(1);
    expect(afterPurchase).toBe(0);
    expect(afterAdvance).toBe(1);
  });

  describe('CA-RF49-06 es el mismo número que lista GET /transactions', () => {
    /** Recorre todas las páginas de `GET /transactions` sin filtros, siguiendo `nextCursor`, y cuenta los `items`. */
    const listedByTransactions = async (who: Parameters<typeof e.profile>[0], limit?: number) => {
      let total = 0;
      let cursor: string | null = null;
      for (let page = 0; page < 20; page++) {
        const query: string = [limit ? `limit=${limit}` : '', cursor ? `cursor=${encodeURIComponent(cursor)}` : '']
          .filter(Boolean)
          .join('&');
        const response = await e.send('get', `/transactions${query ? `?${query}` : ''}`, who);
        expect(response.status).toBe(200);
        total += response.body.items.length;
        cursor = response.body.nextCursor;
        if (cursor === null) return total;
      }
      throw new Error('GET /transactions no terminó de paginar');
    };

    /** Siembra `size` transacciones de tipos, flowType y fechas distintos (algunas en el futuro). */
    const seedMany = async (who: Parameters<typeof e.seedTransaction>[0], size: number) => {
      const flows = ['REGULAR', 'REGULAR', 'BORROWED_MONEY', 'DEBT_PAYMENT', 'CARD_PAYMENT'];
      for (let i = 0; i < size; i++) {
        const flowType = flows[i % flows.length];
        // Cada novena en el futuro; las demás en octubre, noviembre y diciembre de 2026.
        const date = i % 9 === 0 ? `2027-0${(i % 6) + 1}-10` : `2026-1${i % 3}-${String((i % 27) + 1).padStart(2, '0')}`;
        await e.seedTransaction(who, {
          type: flowType === 'BORROWED_MONEY' ? 'INCOME' : 'EXPENSE',
          amount: 1000 + i,
          date: day(date),
          flowType,
        });
      }
    };

    it('45 transacciones, más de una página: el conteo es el total de los items de todas las páginas', async () => {
      const ana = await e.login('uid-ana');
      await seedMany(ana, 45);

      const listed = await listedByTransactions(ana);

      expect(listed).toBe(45);
      expect(await countOf(ana)).toBe(listed);
    });

    it('250 transacciones, más que la página máxima de 100: el conteo no tiene tope', async () => {
      const ana = await e.login('uid-ana');
      await seedMany(ana, 250);

      const listed = await listedByTransactions(ana, 100);

      expect(listed).toBe(250);
      expect(await countOf(ana)).toBe(250);
    });
  });

  it('CA-RF49-07 eliminar una transacción baja el conteo, y borrar la misma otra vez no lo baja más', async () => {
    const ana = await e.login('uid-ana');
    const first = await e.registerTransaction(ana);
    const second = await e.registerTransaction(ana);
    await e.registerTransaction(ana);
    expect(await countOf(ana)).toBe(3);

    expect((await e.send('delete', `/transactions/${first}`, ana)).status).toBe(204);
    const afterFirst = await countOf(ana);
    expect((await e.send('delete', `/transactions/${second}`, ana)).status).toBe(204);
    const afterSecond = await countOf(ana);
    expect((await e.send('delete', `/transactions/${second}`, ana)).status).toBe(404);

    expect(afterFirst).toBe(2);
    expect(afterSecond).toBe(1);
    expect(await countOf(ana)).toBe(1);
  });

  it('CA-RF49-08 el perfil tiene exactamente seis claves y las otras cinco no cambian', async () => {
    const ana = await e.login('uid-secreto-ana', { email: 'ana@gmail.com', name: 'Ana', picture: 'https://foto/ana.png' });
    await e.registerTransaction(ana);
    await e.registerTransaction(ana);
    const before = (await e.profile(ana)).body;

    await e.registerTransaction(ana);
    const response = await e.profile(ana);

    expect(response.status).toBe(200);
    expect(Object.keys(response.body).sort()).toEqual(['email', 'id', 'memberSince', 'name', 'photoUrl', 'transactionCount']);
    expect(response.body).toEqual({
      id: ana.id,
      name: 'Ana',
      email: 'ana@gmail.com',
      photoUrl: 'https://foto/ana.png',
      memberSince: ana.user.memberSince,
      transactionCount: 3,
    });
    expect(response.body.memberSince).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(response.body.memberSince).toBe(before.memberSince);
    expect(JSON.stringify(response.body)).not.toContain('uid-secreto-ana');
    expect(response.body).not.toHaveProperty('createdAt');
  });

  it('CA-RF49-09 el login no incluye transactionCount, ni en la primera vez ni con transacciones', async () => {
    const first = await e.loginResponse('uid-ana', { email: 'ana@gmail.com', name: 'Ana' });
    expect(first.status).toBe(200);
    const ana = { id: first.body.user.id as string, user: first.body.user, token: first.body.accessToken as string };
    await e.registerTransaction(ana);
    await e.registerTransaction(ana);

    const again = await e.loginResponse('uid-ana', { email: 'ana@gmail.com', name: 'Ana' });

    for (const login of [first, again]) {
      expect(login.status).toBe(200);
      expect(Object.keys(login.body.user).sort()).toEqual(['email', 'id', 'memberSince', 'name', 'photoUrl']);
      expect(Object.keys(login.body).sort()).toEqual(['accessToken', 'expiresIn', 'user']);
      expect(login.body.expiresIn).toBe(86400);
    }
    expect(again.body.user).toEqual(first.body.user);
  });

  it.each([
    ['sin token', () => null],
    ['con un token que no emitió este backend', () => 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.firma-falsa'],
    ['con un token vencido', () => 'EXPIRED'],
  ])('CA-RF49-10 %s responde 401 y no devuelve ningún número', async (_case, token) => {
    const ana = await e.login('uid-ana');
    await e.registerTransaction(ana);
    const given = token();

    const response = await e.profile(given === 'EXPIRED' ? e.expiredToken(ana) : given);

    expect(response.status).toBe(401);
    expect(response.body.code).toBe('INVALID_SESSION');
    expect(response.body.message).toBe('Sesión inválida o vencida');
    expect(response.body).not.toHaveProperty('transactionCount');
  });

  it('CA-RF49-11 con la cuenta eliminada el perfil responde 401, y la cuenta nueva empieza en 0', async () => {
    const ana = await e.login('uid-ana');
    await e.registerTransaction(ana);
    await e.registerTransaction(ana);
    expect(await countOf(ana)).toBe(2);

    expect((await e.send('delete', '/users/me', ana)).status).toBe(204);
    const afterDeletion = await e.profile(ana);
    const again = await e.login('uid-ana');
    const newProfile = await e.profile(again);

    expect(afterDeletion.status).toBe(401);
    expect(afterDeletion.body).not.toHaveProperty('transactionCount');
    expect(again.id).not.toBe(ana.id);
    expect(newProfile.status).toBe(200);
    expect(newProfile.body.transactionCount).toBe(0);
    expect(e.transactions.docs).toHaveLength(0);
  });

  it('CA-RF49-12 si falla la lectura de transacciones responde 500 sin perfil parcial, y se recupera', async () => {
    const ana = await e.login('uid-ana');
    await e.registerTransaction(ana);
    const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    failReadsOf(e.transactions);
    const failing = await e.profile(ana);
    e.transactions.onOperation = undefined;
    const healthy = await e.profile(ana);

    expect(failing.status).toBe(500);
    expect(failing.body.code).toBe('INTERNAL_ERROR');
    for (const field of ['id', 'name', 'email', 'photoUrl', 'memberSince', 'transactionCount']) {
      expect(failing.body).not.toHaveProperty(field);
    }
    expect(log).toHaveBeenCalled();
    expect(healthy.status).toBe(200);
    expect(healthy.body.transactionCount).toBe(1);
  });
});
