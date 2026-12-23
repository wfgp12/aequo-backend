import {
  CARD_KEYS_12,
  NOW,
  V,
  cardById,
  createCardOk,
  expectNext,
  listCards,
  payCard,
  same,
  seedBaseCard,
  seedZeroWith,
} from '../../test/cards/card-debt-scenario.js';
import { PURCHASES, seedPurchaseOf } from '../../test/cards/projection-scenario.js';
import {
  MESSAGES,
  OTHER_USER_ID,
  day,
  error404,
  messageStartsWithField,
  usePurchasesEnvironment,
} from '../../test/cards/purchases-harness.js';

// Paquetes 105 y 107 (RF-48): `GET /cards` como un todo y las demás respuestas que devuelven una tarjeta.
// Criterios CA-RF48-48 a 50, 52, 56 a 58 y 81 (`criteria/08-card-debt.md`; 51, 53 a 55 están junto al resumen de deuda).
describe('GET /cards: forma, usuario, efectos y las demás respuestas de la tarjeta', () => {
  const e = usePurchasesEnvironment();

  beforeEach(() => e.todayIs(NOW));

  const byId = (response: { body: { items: Array<{ id: string }> } }, id: string) =>
    response.body.items.find((item) => item.id === id) as Record<string, any>;

  it('CA-RF48-48 las doce claves, el orden y el caso vacío', async () => {
    const { visa } = await seedBaseCard(e, { creditLimit: 3000000, cutoffDay: 25, paymentDay: 20 });
    await seedZeroWith(e);
    await e.seedCard({ name: 'Vacía', creditLimit: 100000 });

    const own = await listCards(e);
    const empty = await listCards(e, { token: e.otherToken });

    expect(own.status).toBe(200);
    expect(Object.keys(own.body)).toEqual(['items']);
    expect(own.body.items.map((card: { name: string }) => card.name)).toEqual(['Cero', 'Vacía', 'Visa']);
    for (const card of own.body.items) {
      expect(Object.keys(card).sort()).toEqual(CARD_KEYS_12);
      expect(typeof card.id).toBe('string');
      expect(typeof card.name).toBe('string');
      expect(typeof card.effectiveAnnualRate).toBe('number');
      expect(typeof card.interestFreeSingleInstallment).toBe('boolean');
      expect(typeof card.totalDebt).toBe('number');
      expect(typeof card.createdAt).toBe('string');
      expect(typeof card.updatedAt).toBe('string');
    }
    const visaCard = byId(own, visa);
    expect([visaCard.creditLimit, visaCard.cutoffDay, visaCard.paymentDay]).toEqual([3000000, 25, 20]);
    expect(typeof visaCard.availableCredit).toBe('number');
    expect(Object.keys(visaCard.nextPayment).sort()).toEqual(['amount', 'date']);
    const zeroCard = own.body.items[0];
    expect([zeroCard.creditLimit, zeroCard.cutoffDay, zeroCard.paymentDay]).toEqual([null, null, null]);
    expect([zeroCard.availableCredit, zeroCard.nextPayment]).toEqual([null, null]);
    expect(empty.status).toBe(200);
    expect(empty.body).toEqual({ items: [] });
  });

  it('CA-RF48-49 el header de zona y los parámetros', async () => {
    await seedBaseCard(e);

    const invalidZone = await listCards(e, { zone: 'Zona/Invalida' });
    const emptyZone = await listCards(e, { zone: '' });
    const month = await e.send('get', '/cards?month=2026-12');
    const userId = await e.send('get', '/cards?userId=665f1c2e9b1d4a0012ab34ff');
    const withoutHeader = await listCards(e);

    for (const response of [invalidZone, emptyZone]) {
      expect(response.status).toBe(400);
      expect(messageStartsWithField(response.body, 'X-Time-Zone'), JSON.stringify(response.body)).toBe(true);
    }
    expect([month.status, userId.status]).toEqual([400, 400]);
    expect(withoutHeader.status).toBe(200);
    expect(withoutHeader.body.items).toHaveLength(1);
  });

  it('CA-RF48-50 cada usuario ve solo sus datos', async () => {
    const { visa } = await seedBaseCard(e, { creditLimit: 3000000, paymentDay: 20 });
    const visaOfB = await e.seedCard({ name: 'Visa', creditLimit: 1000000, paymentDay: 5 }, OTHER_USER_ID);
    await seedPurchaseOf(e, visaOfB, PURCHASES.D, OTHER_USER_ID);
    await e.seedPaymentWith(visaOfB, { amount: 100000, date: day('2026-12-05') }, OTHER_USER_ID);

    const own = await listCards(e);
    const other = await listCards(e, { token: e.otherToken });

    expect(own.body.items).toHaveLength(1);
    expect(other.body.items).toHaveLength(1);
    const ofA = byId(own, visa);
    const ofB = byId(other, visaOfB);
    same(ofA.totalDebt, V.base);
    same(ofA.availableCredit, 942201.05963431);
    expectNext(ofA, '2026-12-20', V.nextDec);
    same(ofB.totalDebt, V.futura);
    same(ofB.availableCredit, 1000000 - V.futura);
    expectNext(ofB, '2027-01-05', 0);
  });

  it('CA-RF48-52 leer no escribe nada, es repetible y no usa Idempotency-Key', async () => {
    const { visa } = await seedBaseCard(e, { creditLimit: 3000000, paymentDay: 20 });
    await payCard(e, visa, 300000, '2026-12-05');
    await e.send('post', '/cards', { name: 'Otra', effectiveAnnualRate: 0.2921 }, { key: 'clave-previa' });
    vi.stubEnv('IDEMPOTENCY_REQUIRED', 'true');
    const stored = () =>
      JSON.stringify([e.cards.docs, e.purchases.docs, e.charges.docs, e.transactions.docs, e.idempotencyKeys.docs]);
    const before = stored();
    for (const collection of [e.cards, e.purchases, e.charges, e.transactions]) collection.failWrites = true;

    const answers = [
      await listCards(e),
      await listCards(e, { key: 'una-clave' }),
      await listCards(e, { key: 'una-clave' }),
      await listCards(e),
    ];

    for (const answer of answers) {
      expect(answer.status).toBe(200);
      expect(answer.body).toEqual(answers[0].body);
      expect(answer.headers['idempotent-replayed']).toBeUndefined();
    }
    expect(answers[0].body.items.length).toBeGreaterThan(0);
    expect(stored()).toBe(before);
  });

  it('CA-RF48-56 POST /cards responde la forma completa, con las cifras calculadas', async () => {
    const full = await e.send(
      'post',
      '/cards',
      { name: 'Con datos', effectiveAnnualRate: 0.2921, creditLimit: 5000000, paymentDay: 10 },
      { zone: 'America/Bogota' },
    );
    const plain = await e.send('post', '/cards', { name: 'Sin datos', effectiveAnnualRate: 0.2921 });

    expect(full.status).toBe(201);
    expect(Object.keys(full.body).sort()).toEqual(CARD_KEYS_12);
    expect(full.body.totalDebt).toBe(0);
    expect(full.body.availableCredit).toBe(5000000);
    expectNext(full.body, '2027-01-10', 0);
    expect(plain.status).toBe(201);
    expect(Object.keys(plain.body).sort()).toEqual(CARD_KEYS_12);
    expect([plain.body.creditLimit, plain.body.cutoffDay, plain.body.paymentDay]).toEqual([null, null, null]);
    expect(plain.body.totalDebt).toBe(0);
    expect([plain.body.availableCredit, plain.body.nextPayment]).toEqual([null, null]);
  });

  it('CA-RF48-57 GET /cards/:id da la misma tarjeta que la lista', async () => {
    const { visa } = await seedBaseCard(e, { creditLimit: 3000000, paymentDay: 20 });
    await payCard(e, visa, 300000, '2026-12-05');
    const foreign = await e.seedCard({ name: 'Ajena' }, OTHER_USER_ID);

    const one = await e.send('get', `/cards/${visa}`);
    const list = await listCards(e);
    const ofOther = await e.send('get', `/cards/${foreign}`);
    const missing = await e.send('get', '/cards/665f1c2e9b1d4a0012ab3499');
    const malformed = await e.send('get', '/cards/no-es-un-id');

    expect(one.status).toBe(200);
    expect(Object.keys(one.body).sort()).toEqual(CARD_KEYS_12);
    expect(one.body).toEqual(byId(list, visa));
    expect(ofOther.status).toBe(404);
    expect(ofOther.body).toEqual(error404(MESSAGES.cardNotFound));
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual(error404(MESSAGES.cardNotFound));
    expect(malformed.status).toBe(400);
  });

  it('CA-RF48-58 PATCH /cards/:id responde las cifras recalculadas', async () => {
    const { visa } = await seedBaseCard(e);

    const limit = await e.editCard(visa, { creditLimit: 3000000 });
    const paymentDay = await e.editCard(visa, { paymentDay: 20 });
    const rate = await e.editCard(visa, { effectiveAnnualRate: 0.31 });

    expect([limit.status, paymentDay.status, rate.status]).toEqual([200, 200, 200]);
    same(limit.body.availableCredit, 942201.05963431);
    expectNext(paymentDay.body, '2026-12-20', V.nextDec);
    same(rate.body.totalDebt, V.base);
  });

  it('CA-RF48-81 X-Time-Zone se valida en todas las rutas de la tarjeta', async () => {
    const card = await createCardOk(e, { name: 'Visa' });
    const before = JSON.stringify(e.cards.docs);

    for (const zone of ['Zona/Invalida', '']) {
      const create = await e.send('post', '/cards', { name: 'Otra', effectiveAnnualRate: 0.2921 }, { zone });
      const edit = await e.editCard(card.id, { paymentDay: 12 }, { zone });
      const read = await e.send('get', `/cards/${card.id}`, undefined, { zone });

      for (const response of [create, edit, read]) {
        expect(response.status, `zona «${zone}»`).toBe(400);
        expect(messageStartsWithField(response.body, 'X-Time-Zone'), JSON.stringify(response.body)).toBe(true);
      }
    }
    expect(JSON.stringify(e.cards.docs)).toBe(before);
    const created = await e.send('post', '/cards', { name: 'Con zona', effectiveAnnualRate: 0.2921 }, { zone: 'America/Bogota' });
    const edited = await e.editCard(card.id, { paymentDay: 12 }, { zone: 'America/Bogota' });
    const found = await e.send('get', `/cards/${card.id}`, undefined, { zone: 'America/Bogota' });
    expect([created.status, edited.status, found.status]).toEqual([201, 200, 200]);
  });
});
