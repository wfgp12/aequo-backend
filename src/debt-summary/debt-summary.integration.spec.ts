import { Logger } from '@nestjs/common';
import mongoose from 'mongoose';
import { TokenService } from '../auth/token.service.js';
import {
  NOW,
  V,
  countReads,
  failReadsOf,
  getSummary,
  listCards,
  same,
  seedBaseCard,
  seedDebtOf,
  seedFutura,
  seedTestLoans,
  seedWorld,
} from '../../test/cards/card-debt-scenario.js';
import { PURCHASES, seedChargeOf, seedPurchaseOf } from '../../test/cards/projection-scenario.js';
import {
  MESSAGES,
  OTHER_USER_ID,
  USER_ID,
  day,
  messageStartsWithField,
  usePurchasesEnvironment,
} from '../../test/cards/purchases-harness.js';

// Paquete 105 (RF-48): `GET /debt-summary` con `{ cards, loans, total }`, y los criterios de `GET /cards` que necesitan
// el resumen (CA-RF48-51, 53, 54 y 55). Criterios CA-RF48-51, 53 a 55 y 59 a 70 (`criteria/08-card-debt.md`).
// Reloj: 2026-12-15 al mediodía UTC.
describe('GET /debt-summary: cuánto debe el usuario en tarjetas y préstamos', () => {
  const e = usePurchasesEnvironment({ withDebtSummary: true, withErrors: true });

  beforeEach(() => e.todayIs(NOW));

  const expectError = (response: { status: number; body: Record<string, unknown> }, status: number, code: string) => {
    expect(response.status).toBe(status);
    expect(response.body.code).toBe(code);
  };
  const tokenOf = (userId: string) => e.app.get(TokenService).generate(userId);
  const sumOfCards = async () => {
    const list = await listCards(e);
    expect(list.status).toBe(200);
    return (list.body.items as Array<{ totalDebt: number }>).reduce((total, card) => total + card.totalDebt, 0);
  };

  it('CA-RF48-51 sin sesión no hay acceso: 401 y no se guarda nada', async () => {
    await seedBaseCard(e);
    const before = JSON.stringify(e.cards.docs);
    const card = { name: 'Nueva', effectiveAnnualRate: 0.2921, creditLimit: 1000, paymentDay: 5 };

    for (const token of [null, 'una-sesion-invalida']) {
      expectError(await e.send('get', '/cards', undefined, { token }), 401, 'INVALID_SESSION');
      expectError(await getSummary(e, { token }), 401, 'INVALID_SESSION');
      expectError(await e.send('post', '/cards', card, { token }), 401, 'INVALID_SESSION');
      expectError(await e.send('patch', `/cards/${e.cards.docs[0]._id}`, { creditLimit: 5 }, { token }), 401, 'INVALID_SESSION');
    }
    expect(JSON.stringify(e.cards.docs)).toBe(before);
  });

  it('CA-RF48-53 leer no cambia las respuestas de los demás endpoints', async () => {
    const { visa } = await seedWorld(e);
    await e.seedPaymentWith(visa, { amount: 300000, date: day('2026-12-05') });
    const others = async () =>
      (
        await Promise.all([
          e.projection(visa, 'month=2026-12'),
          e.listPurchases(visa),
          e.listPayments(visa),
          e.send('get', '/debts'),
          e.period('month=2026-12'),
        ])
      ).map(({ status, body }) => ({ status, body }));
    const before = await others();

    for (let times = 0; times < 3; times++) {
      expect((await listCards(e)).status).toBe(200);
      expect((await getSummary(e)).status).toBe(200);
    }

    expect(await others()).toEqual(before);
    expect(before.map((answer) => answer.status)).toEqual([200, 200, 200, 200, 200]);
  });

  it('CA-RF48-54 el número de lecturas no crece con el número de tarjetas', async () => {
    const seedCards = async (userId: string, count: number) => {
      for (let index = 1; index <= count; index++) {
        const card = await e.seedCard({ name: `Tarjeta ${index}`, paymentDay: 10 }, userId);
        await seedPurchaseOf(e, card, PURCHASES.D, userId);
        await seedChargeOf(e, card, { description: 'Cargo', value: 5000, active: true }, userId);
        await e.seedPaymentWith(card, { amount: 1000 * index, date: day('2026-12-05') }, userId);
      }
    };
    await seedCards(USER_ID, 1);
    await seedCards(OTHER_USER_ID, 6);
    const reads = countReads({ purchases: e.purchases, charges: e.charges, transactions: e.transactions });
    const measure = async (route: string, token: string) => {
      for (const name of Object.keys(reads.counts)) reads.counts[name] = 0;
      const response = await e.send('get', route, undefined, { token });
      expect(response.status).toBe(200);
      return { ...reads.counts };
    };

    const cardsOfOne = await measure('/cards', e.token);
    const cardsOfSix = await measure('/cards', e.otherToken);
    const summaryOfOne = await measure('/debt-summary', e.token);
    const summaryOfSix = await measure('/debt-summary', e.otherToken);
    reads.stop();

    expect(cardsOfSix).toEqual(cardsOfOne);
    expect(summaryOfSix).toEqual(summaryOfOne);
    for (const counts of [cardsOfOne, summaryOfOne]) {
      expect(counts.purchases).toBeGreaterThan(0);
      expect(counts.charges).toBeGreaterThan(0);
      expect(counts.transactions).toBeGreaterThan(0);
    }
  });

  it('CA-RF48-55 una tarjeta que se elimina deja de contar', async () => {
    const { visa } = await seedBaseCard(e);
    const onlyCharges = await e.seedCard({ name: 'Solo cargos' });
    await seedChargeOf(e, onlyCharges, { description: 'Netflix', value: 55000, active: true });
    await e.seedCard({ name: 'Vacía' });
    const before = await getSummary(e);

    const removeCharges = await e.deleteCard(onlyCharges);
    const list = await listCards(e);
    const after = await getSummary(e);
    const removeVisa = await e.deleteCard(visa);
    const last = await getSummary(e);

    expect(removeCharges.status).toBe(204);
    expect(list.body.items.map((card: { name: string }) => card.name)).toEqual(['Vacía', 'Visa']);
    same(before.body.cards, V.base);
    same(after.body.cards, before.body.cards);
    expect(removeVisa.status).toBe(409);
    expect(removeVisa.body.message).toBe(MESSAGES.withPurchases);
    same(last.body.cards, V.base);
  });

  it('CA-RF48-59 el resumen tiene exactamente las tres claves, todas números', async () => {
    await seedWorld(e);

    const response = await getSummary(e);

    expect(response.status).toBe(200);
    expect(Object.keys(response.body).sort()).toEqual(['cards', 'loans', 'total']);
    for (const key of ['cards', 'loans', 'total']) expect(typeof response.body[key]).toBe('number');
  });

  it('CA-RF48-60 cards es la suma de totalDebt de las tarjetas, siempre', async () => {
    const world = await seedWorld(e);
    const agree = async () => {
      const summary = await getSummary(e);
      same(summary.body.cards, await sumOfCards());
      return summary.body.cards as number;
    };

    same(await agree(), V.cards4);
    const payment = await e.createPayment(world.visa, e.basePayment());
    await agree();
    const removal = await e.deletePurchase(world.visa, world.purchases.C);
    await agree();
    const rate = await e.editCard(world.visa, { effectiveAnnualRate: 0.31 });
    await agree();

    expect([payment.status, removal.status, rate.status]).toEqual([201, 204, 200]);
  });

  it('CA-RF48-61 loans es lo que el usuario debe: el totalOwed de GET /debts', async () => {
    await seedTestLoans(e);

    const summary = await getSummary(e);
    const debts = await e.send('get', '/debts');

    expect(debts.status).toBe(200);
    same(debts.body.totalOwed, 2820000);
    same(summary.body.loans, debts.body.totalOwed);
    expect(summary.body.loans).not.toBeCloseTo(2720000, 0);
  });

  it('CA-RF48-62 el total es la suma de tarjetas y préstamos', async () => {
    await seedWorld(e);

    const { body } = await getSummary(e);

    same(body.cards, V.cards4);
    same(body.loans, V.loans);
    same(body.total, V.total);
    same(body.total, body.cards + body.loans);
  });

  it('CA-RF48-63 sin tarjetas, sin deudas o sin nada: ceros, no null ni error', async () => {
    await seedTestLoans(e);
    const onlyLoans = await getSummary(e);
    await seedBaseCard(e, {}, OTHER_USER_ID);
    const onlyCardsWithData = await getSummary(e, { token: e.otherToken });
    const nothing = await getSummary(e, { token: tokenOf(new mongoose.Types.ObjectId().toString()) });
    const cardWithoutDebt = new mongoose.Types.ObjectId().toString();
    await e.seedCard({ name: 'Vacía' }, cardWithoutDebt);
    const zeroDebt = await getSummary(e, { token: tokenOf(cardWithoutDebt) });

    expect(onlyLoans.status).toBe(200);
    expect(onlyLoans.body.cards).toBe(0);
    same(onlyLoans.body.total, onlyLoans.body.loans);
    same(onlyLoans.body.loans, 2820000);
    expect(onlyCardsWithData.body.loans).toBe(0);
    same(onlyCardsWithData.body.cards, V.base);
    same(onlyCardsWithData.body.total, V.base);
    expect(nothing.body).toEqual({ cards: 0, loans: 0, total: 0 });
    expect(zeroDebt.body).toEqual({ cards: 0, loans: 0, total: 0 });
  });

  it('CA-RF48-64 «hoy» es el día del cliente', async () => {
    await seedWorld(e);
    e.todayIs('2026-12-15T03:00:00Z');

    const bogota = await getSummary(e, { zone: 'America/Bogota' });
    const utc = await getSummary(e);

    same(bogota.body.loans, 2800000);
    same(utc.body.loans, 2820000);
    same(bogota.body.cards, utc.body.cards);
    same(utc.body.total - bogota.body.total, 20000);
  });

  it('CA-RF48-65 refleja cada operación en el acto', async () => {
    const world = await seedWorld(e);
    const read = async () => (await getSummary(e)).body as { cards: number; loans: number };
    const start = await read();
    same(start.cards, V.cards4);
    same(start.loans, 2820000);

    const cardPayment = await e.createPayment(world.visa, e.basePayment({ value: 300000, date: '2026-12-05' }));
    const afterCardPayment = await read();
    const debtPayment = await e.send('post', `/debts/${world.loans.pedro}/payments`, { amount: 550000, date: '2026-12-10' });
    const afterDebtPayment = await read();
    const newLoan = await e.send('post', '/debts/loans', { creditor: 'Pedro', amount: 100000, date: '2026-12-12' });
    const afterNewLoan = await read();
    const advance = await e.createCashAdvance(
      world.futura,
      e.baseCashAdvance({ value: 500000, installments: 6, firstPayment: '2026-12', date: '2026-12-10' }),
    );
    const afterAdvance = await read();

    expect([cardPayment.status, debtPayment.status, newLoan.status, advance.status]).toEqual([201, 201, 201, 201]);
    same(afterCardPayment.cards, start.cards - 245000);
    same(afterCardPayment.loans, start.loans);
    same(afterDebtPayment.loans, afterCardPayment.loans - 550000);
    same(afterDebtPayment.cards, afterCardPayment.cards);
    same(afterNewLoan.loans, afterDebtPayment.loans + 100000);
    same(afterAdvance.cards, afterNewLoan.cards + V.sixB);
    same(afterAdvance.loans, afterNewLoan.loans);
  });

  it('CA-RF48-66 cada usuario se calcula por separado', async () => {
    await seedWorld(e);
    const visaOfB = await e.seedCard({ name: 'Visa' }, OTHER_USER_ID);
    await seedPurchaseOf(e, visaOfB, PURCHASES.D, OTHER_USER_ID);
    await e.seedPaymentWith(visaOfB, { amount: 100000, date: day('2026-12-05') }, OTHER_USER_ID);
    await seedDebtOf(e, { creditor: 'Pedro', interestType: 'NO_INTEREST', interestValue: 0 }, [{ amount: 300000, date: '2026-10-01' }], [], OTHER_USER_ID);
    const empty = tokenOf(new mongoose.Types.ObjectId().toString());

    const ofA = await getSummary(e);
    const ofB = await getSummary(e, { token: e.otherToken });
    const ofNobody = await getSummary(e, { token: empty });

    same(ofA.body.cards, V.cards4);
    same(ofA.body.loans, 2820000);
    same(ofB.body.cards, V.futura);
    same(ofB.body.loans, 300000);
    same(ofB.body.total, V.futura + 300000);
    expect(ofNobody.body).toEqual({ cards: 0, loans: 0, total: 0 });
  });

  it('CA-RF48-67 sesión, parámetros y zona horaria', async () => {
    await seedWorld(e);
    const noSession = await getSummary(e, { token: null });
    const invalidSession = await getSummary(e, { token: 'una-sesion-invalida' });
    const parameters = [
      await e.send('get', '/debt-summary?month=2026-12'),
      await e.send('get', '/debt-summary?userId=665f1c2e9b1d4a0012ab34ff'),
      await e.send('get', '/debt-summary?from=2026-12'),
    ];
    const zones = [await getSummary(e, { zone: 'Zona/Invalida' }), await getSummary(e, { zone: '' })];

    expectError(noSession, 401, 'INVALID_SESSION');
    expectError(invalidSession, 401, 'INVALID_SESSION');
    for (const response of [...parameters, ...zones]) {
      expectError(response, 400, 'VALIDATION_ERROR');
      expect(Array.isArray(response.body.message)).toBe(true);
    }
    for (const response of zones) expect(messageStartsWithField(response.body, 'X-Time-Zone')).toBe(true);
  });

  it('CA-RF48-68 no escribe nada, no necesita Idempotency-Key y se puede repetir', async () => {
    await seedWorld(e);
    await e.send('post', '/cards', { name: 'Previa', effectiveAnnualRate: 0.2921 }, { key: 'clave-previa' });
    vi.stubEnv('IDEMPOTENCY_REQUIRED', 'true');
    const stored = () =>
      JSON.stringify([
        e.cards.docs,
        e.purchases.docs,
        e.charges.docs,
        e.transactions.docs,
        e.debts.docs,
        e.idempotencyKeys.docs,
      ]);
    const before = stored();
    for (const collection of [e.cards, e.purchases, e.charges, e.transactions, e.debts]) collection.failWrites = true;

    const answers = [await getSummary(e), await getSummary(e, { key: 'una-clave' }), await getSummary(e, { key: 'una-clave' })];

    for (const answer of answers) {
      expect(answer.status).toBe(200);
      expect(answer.body).toEqual(answers[0].body);
      expect(answer.headers['idempotent-replayed']).toBeUndefined();
    }
    expect(stored()).toBe(before);
  });

  it('CA-RF48-69 si una lectura falla no hay respuesta parcial: 500 sin cifras', async () => {
    await seedWorld(e);
    const log = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);

    failReadsOf(e.debts);
    const debtsFail = await getSummary(e);
    e.debts.onOperation = undefined;
    failReadsOf(e.purchases);
    const purchasesFail = await getSummary(e);
    e.purchases.onOperation = undefined;
    const healthy = await getSummary(e);
    log.mockRestore();

    for (const response of [debtsFail, purchasesFail]) {
      expectError(response, 500, 'INTERNAL_ERROR');
      expect(response.body).not.toHaveProperty('cards');
      expect(response.body).not.toHaveProperty('loans');
      expect(response.body).not.toHaveProperty('total');
    }
    expect(healthy.status).toBe(200);
  });

  it('CA-RF48-70 al eliminar la cuenta no queda nada, y quien se registra de nuevo parte de ceros', async () => {
    const { visa } = await seedWorld(e);
    await e.editCard(visa, { creditLimit: 3000000, cutoffDay: 25, paymentDay: 20 });
    await e.seedPaymentWith(visa, { amount: 300000, date: day('2026-12-05') });
    await seedFutura(e, { name: 'Otra futura' });
    const before = await getSummary(e);

    const removal = await e.deleteAccount();
    const after = await getSummary(e);

    expect(before.body.total).toBeGreaterThan(0);
    expect(removal.status).toBe(204);
    for (const collection of [e.cards, e.purchases, e.charges, e.transactions, e.debts]) {
      expect(collection.docs.filter((doc) => String(doc.userId) === USER_ID)).toEqual([]);
    }
    expect(after.status).toBe(200);
    expect(after.body).toEqual({ cards: 0, loans: 0, total: 0 });
  });
});
