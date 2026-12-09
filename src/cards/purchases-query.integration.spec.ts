import {
  PURCHASE_KEYS,
  MESSAGES,
  OTHER_USER_ID,
  day,
  error404,
  messageStartsWithField,
  messageMentionsField,
  usePurchasesEnvironment,
} from '../../test/cards/purchases-harness.js';

// Paquete 5.2.3 (RF-26, RF-33): listar y consultar las compras y avances de una tarjeta.
describe('GET /tarjetas/:cardId/compras: listar y consultar (integración)', () => {
  const e = usePurchasesEnvironment();

  it('CA-RF26-58 lista solo las compras de esa tarjeta y del usuario, la más reciente primero', async () => {
    const visa = await e.seedCard({ name: 'Visa' });
    const mastercard = await e.seedCard({ name: 'Mastercard' });
    const ofB = await e.seedCard({ name: 'Visa' }, OTHER_USER_ID);
    const first = await e.seedPurchase(visa, { date: day('2026-11-10') });
    const last = await e.seedPurchase(visa, { date: day('2026-11-25') });
    const sameDay = await e.seedPurchase(visa, { date: day('2026-11-10') });
    await e.seedPurchase(mastercard);
    await e.seedPurchase(ofB, {}, OTHER_USER_ID);
    const withoutPurchases = await e.seedCard({ name: 'Amex' });

    const { status, body } = await e.listPurchases(visa);
    const empty = await e.listPurchases(withoutPurchases);

    expect(status).toBe(200);
    expect(Object.keys(body)).toEqual(['items']);
    expect(body.items.map((c: { id: string }) => c.id)).toEqual([
      last,
      sameDay,
      first,
    ]);
    for (const purchase of body.items) {
      expect(Object.keys(purchase).sort()).toEqual(PURCHASE_KEYS);
    }
    expect(empty.status).toBe(200);
    expect(empty.body).toEqual({ items: [] });
  });

  it('CA-RF26-59 el listado incluye compras y avances y se puede filtrar por tipo', async () => {
    const visa = await e.seedCard();
    const purchase = await e.seedPurchase(visa);
    const cashAdvance = await e.seedPurchase(visa, {
      type: 'CASH_ADVANCE',
      description: 'Avance en efectivo',
    });
    const ids = (response: { body: { items: Array<{ id: string }> } }) =>
      response.body.items.map((c) => c.id).sort();

    const everything = await e.listPurchases(visa);
    const onlyPurchases = await e.listPurchases(visa, 'type=PURCHASE');
    const onlyCashAdvances = await e.listPurchases(visa, 'type=CASH_ADVANCE');

    expect(ids(everything)).toEqual([purchase, cashAdvance].sort());
    expect(ids(onlyPurchases)).toEqual([purchase]);
    expect(onlyPurchases.body.items[0].type).toBe('PURCHASE');
    expect(ids(onlyCashAdvances)).toEqual([cashAdvance]);
    expect(onlyCashAdvances.body.items[0].type).toBe('CASH_ADVANCE');
  });

  it('CA-RF26-60 el filtro mes usa el mes de la fecha de la compra, con bordes de mes', async () => {
    const visa = await e.seedCard();
    // El primer pago de la compra del 31 de octubre es noviembre: no debe entrar (el filtro es por la fecha de compra).
    await e.seedPurchase(visa, {
      date: day('2026-10-31'),
      firstPayment: day('2026-11-01'),
    });
    const monthStart = await e.seedPurchase(visa, { date: day('2026-11-01') });
    const monthEnd = await e.seedPurchase(visa, { date: day('2026-11-30') });
    await e.seedPurchase(visa, {
      date: day('2026-12-01'),
      firstPayment: day('2026-11-01'),
    });
    const leapYear = await e.seedPurchase(visa, { date: day('2028-02-29') });
    const ids = (response: { body: { items: Array<{ id: string }> } }) =>
      response.body.items.map((c) => c.id).sort();

    const november = await e.listPurchases(visa, 'month=2026-11');
    const february = await e.listPurchases(visa, 'month=2028-02');

    expect(november.status).toBe(200);
    expect(ids(november)).toEqual([monthStart, monthEnd].sort());
    expect(february.status).toBe(200);
    expect(ids(february)).toEqual([leapYear]);
  });

  it.each([
    'type=LOAN',
    'type=cash_advance',
    'month=2026-13',
    'month=2026-11-01',
    'foo=1',
  ])('CA-RF26-61 el parámetro %s responde 400', async (query) => {
    const visa = await e.seedCard();

    const { status, body } = await e.listPurchases(visa, query);

    expect(status).toBe(400);
    expect(messageMentionsField(body, query.split('=')[0])).toBe(true);
  });

  it('CA-RF26-62 listar las compras de una tarjeta ajena o inexistente da 404', async () => {
    const ofB = await e.seedCard({ name: 'Visa' }, OTHER_USER_ID);
    await e.seedPurchase(ofB, {}, OTHER_USER_ID);

    const foreign = await e.listPurchases(ofB);
    const doesNotExist = await e.listPurchases('665f1c2e9b1d4a0012ab34ee');

    for (const { status, body } of [foreign, doesNotExist]) {
      expect(status).toBe(404);
      expect(body).toEqual(error404(MESSAGES.cardNotFound));
    }
  });

  it('CA-RF26-63 consultar una compra propia devuelve la misma que respondió el POST', async () => {
    const visa = await e.seedCard();
    const created = await e.createPurchase(visa, e.basePurchase());

    const { status, body } = await e.getPurchase(visa, created.body.id);

    expect(status).toBe(200);
    expect(body).toEqual(created.body);
    expect(body.lastPaymentMonth).toBe('2027-11');
  });

  it('CA-RF26-64 una compra inexistente, ajena o en otra tarjeta da 404 con el mismo mensaje; un id mal formado, 400', async () => {
    const visa = await e.seedCard({ name: 'Visa' });
    const mastercard = await e.seedCard({ name: 'Mastercard' });
    const ofB = await e.seedCard({ name: 'Visa' }, OTHER_USER_ID);
    const purchaseOfB = await e.seedPurchase(ofB, {}, OTHER_USER_ID);
    const mastercardPurchase = await e.seedPurchase(mastercard);

    const responses = [
      await e.getPurchase(visa, purchaseOfB),
      await e.getPurchase(visa, mastercardPurchase),
      await e.getPurchase(visa, '665f1c2e9b1d4a0012ab34ee'),
    ];
    const malformedOne = await e.getPurchase(visa, 'no-es-un-id');

    for (const { status, body } of responses) {
      expect(status).toBe(404);
      expect(body).toEqual(error404(MESSAGES.purchaseNotFound));
    }
    expect(malformedOne.status).toBe(400);
    expect(messageStartsWithField(malformedOne.body, 'id')).toBe(true);
  });
});
