import { randomUUID } from 'node:crypto';
import {
  PURCHASE_KEYS,
  MESSAGES,
  OTHER_USER_ID,
  USER_ID,
  near,
  expectedPurchase,
  error404,
  messageStartsWithField,
  messageMentionsField,
  usePurchasesEnvironment,
} from '../../test/cards/purchases-harness.js';

// Paquete 5.2.3 (RF-28): registrar avances en efectivo. Integración: guard de sesión real y MongoDB simulado.
describe('POST /tarjetas/:cardId/avances: registrar un avance (integración)', () => {
  const e = usePurchasesEnvironment();

  it('CA-RF28-06 registra un avance con la forma de la compra, de tipo CASH_ADVANCE y con la categoría de respaldo', async () => {
    const visa = await e.seedCard({
      name: 'Visa',
      effectiveAnnualRate: 0.2921,
      interestFreeSingleInstallment: false,
    });

    const { status, body } = await e.createCashAdvance(visa, e.baseCashAdvance());

    expect(status).toBe(201);
    expect(Object.keys(body).sort()).toEqual(PURCHASE_KEYS);
    expect(body).toEqual(
      expectedPurchase({
        type: 'CASH_ADVANCE',
        cardId: visa,
        categoryId: e.otherExpenses.id,
        description: 'Avance en efectivo',
        value: 500000,
        installments: 6,
        date: '2026-11-10',
        firstPayment: '2026-12',
        lastPaymentMonth: '2027-05',
        appliedEffectiveAnnualRate: 0.2921,
        interestFreeSingleInstallment: false,
      }),
    );
    near(body.installment, 89741.0851, 4);
    expect(e.purchases.docs).toHaveLength(1);
    expect(e.purchases.docs[0].type).toBe('CASH_ADVANCE');
    expect(String(e.purchases.docs[0].userId)).toBe(USER_ID);
  });

  it('CA-RF28-07 el avance crea su transacción de dinero recibido', async () => {
    const visa = await e.seedCard();

    const { body } = await e.createCashAdvance(visa, e.baseCashAdvance());

    expect(e.transactions.docs).toHaveLength(1);
    const transaction = e.transactions.docs[0];
    expect(String(transaction.userId)).toBe(USER_ID);
    expect(transaction.type).toBe('INCOME');
    expect(transaction.amount).toBe(500000);
    expect(transaction.date.toISOString()).toBe('2026-11-10T00:00:00.000Z');
    expect(transaction.paymentMethod).toBe('CASH');
    expect(transaction.flowType).toBe('BORROWED_MONEY');
    expect(String(transaction.cardId)).toBe(visa);
    expect(transaction.debtId).toBeNull();
    expect(transaction.categoryId).toBeNull();
    expect(transaction.description).toBe(body.description);
  });

  it('CA-RF28-08 un avance aparece como dinero recibido y no como ingreso propio del mes', async () => {
    const visa = await e.seedCard();
    await e.createCashAdvance(visa, e.baseCashAdvance());

    const { status, body } = await e.period('month=2026-11');

    expect(status).toBe(200);
    expect(body.borrowedMoney).toBe(500000);
    expect(body.income).toBe(0);
    expect(body.balance).toBe(0);
  });

  it('CA-RF28-09 la descripción del avance: por defecto, recortada, hasta 200 caracteres; inválida da 400', async () => {
    const visa = await e.seedCard();

    const trimmed = await e.createCashAdvance(
      visa,
      e.baseCashAdvance({ description: '  Para el arriendo  ' }),
    );
    const tooLong = await e.createCashAdvance(
      visa,
      e.baseCashAdvance({ description: 'x'.repeat(200) }),
    );

    expect(trimmed.status).toBe(201);
    expect(trimmed.body.description).toBe('Para el arriendo');
    expect(e.transactions.docs[0].description).toBe('Para el arriendo');
    expect(tooLong.status).toBe(201);
    expect(tooLong.body.description).toHaveLength(200);
  });

  it.each([
    ['vacía', ''],
    ['solo espacios', '   '],
    ['de 201 caracteres', 'x'.repeat(201)],
    ['un número', 123],
    ['null', null],
  ])(
    'CA-RF28-09 una descripción %s responde 400 y no guarda compra ni transacción',
    async (_name, description) => {
      const visa = await e.seedCard();

      const { status, body } = await e.createCashAdvance(
        visa,
        e.baseCashAdvance({ description }),
      );

      expect(status).toBe(400);
      expect(messageStartsWithField(body, 'description')).toBe(true);
      expect(e.purchases.docs).toHaveLength(0);
      expect(e.transactions.docs).toHaveLength(0);
    },
  );

  it('CA-RF28-10 la categoría del avance la pone el servidor: la de respaldo de egresos', async () => {
    const visa = await e.seedCard();

    const { status, body } = await e.createCashAdvance(visa, e.baseCashAdvance());

    expect(status).toBe(201);
    expect(body.categoryId).toBe(e.otherExpenses.id);
    expect(String(e.purchases.docs[0].categoryId)).toBe(e.otherExpenses.id);
  });

  it('CA-RF28-10 enviar categoryId (propia, general, ajena o de ingreso) responde 400 y no guarda nada', async () => {
    const visa = await e.seedCard();
    const own = await e.seedCategory('Mascotas', 'EXPENSE', USER_ID);
    const foreign = await e.seedCategory('Viajes', 'EXPENSE', OTHER_USER_ID);

    for (const categoryId of [own.id, e.home.id, foreign.id, e.salary.id]) {
      const { status, body } = await e.createCashAdvance(
        visa,
        e.baseCashAdvance({ categoryId }),
      );

      expect(status).toBe(400);
      expect(messageMentionsField(body, 'categoryId')).toBe(true);
    }
    expect(e.purchases.docs).toHaveLength(0);
    expect(e.transactions.docs).toHaveLength(0);
  });

  it('CA-RF28-11 sin fecha, el avance y su transacción son de hoy en la zona del cliente', async () => {
    e.todayIs('2026-11-11T02:00:00.000Z');
    const visa = await e.seedCard();
    const { date: _date, ...withoutDate } = e.baseCashAdvance();

    const withoutHeader = await e.createCashAdvance(visa, withoutDate);
    const inBogota = await e.createCashAdvance(visa, withoutDate, {
      zone: 'America/Bogota',
    });

    expect(withoutHeader.status).toBe(201);
    expect(withoutHeader.body.date).toBe('2026-11-11');
    expect(inBogota.status).toBe(201);
    expect(inBogota.body.date).toBe('2026-11-10');
    expect(e.transactions.docs.map((doc) => doc.date.toISOString())).toEqual([
      '2026-11-11T00:00:00.000Z',
      '2026-11-10T00:00:00.000Z',
    ]);
  });

  const invalidItems: Array<[string, unknown]> = [
    ['value', undefined],
    ['value', 0],
    ['installments', undefined],
    ['installments', 0],
    ['installments', 61],
    ['installments', 12.5],
    ['firstPayment', undefined],
    ['firstPayment', 'pronto'],
    ['date', 'ayer'],
  ];

  it.each(invalidItems)(
    'CA-RF28-12 %s con el valor %j responde 400 y no queda ni el avance ni la transacción',
    async (field, value) => {
      const visa = await e.seedCard();

      const { status, body } = await e.createCashAdvance(
        visa,
        e.baseCashAdvance({ [field]: value }),
      );

      expect(status).toBe(400);
      expect(messageStartsWithField(body, field)).toBe(true);
      expect(e.purchases.docs).toHaveLength(0);
      expect(e.transactions.docs).toHaveLength(0);
    },
  );

  it.each([
    ['type', 'PURCHASE'],
    ['cardId', '665f1c2e9b1d4a0012ab34ee'],
    ['userId', OTHER_USER_ID],
    ['appliedEffectiveAnnualRate', 0.5],
    ['interestFreeSingleInstallment', true],
    ['paymentMethod', 'DEBIT'],
    ['flowType', 'REGULAR'],
    ['otherField', 'x'],
  ])(
    'CA-RF28-13 el campo no declarado %s (%j) responde 400 y no guarda nada',
    async (field, value) => {
      const visa = await e.seedCard();

      const { status, body } = await e.createCashAdvance(visa, {
        ...e.baseCashAdvance(),
        [field]: value,
      });

      expect(status).toBe(400);
      expect(messageMentionsField(body, field)).toBe(true);
      expect(e.purchases.docs).toHaveLength(0);
      expect(e.transactions.docs).toHaveLength(0);
    },
  );

  it('CA-RF28-14 el avance en una tarjeta ajena o inexistente da 404 y no guarda nada', async () => {
    const ofB = await e.seedCard({ name: 'Visa' }, OTHER_USER_ID);

    const foreign = await e.createCashAdvance(ofB, e.baseCashAdvance());
    const doesNotExist = await e.createCashAdvance(
      '665f1c2e9b1d4a0012ab34ee',
      e.baseCashAdvance(),
    );

    for (const { status, body } of [foreign, doesNotExist]) {
      expect(status).toBe(404);
      expect(body).toEqual(error404(MESSAGES.cardNotFound));
    }
    expect(e.purchases.docs).toHaveLength(0);
    expect(e.transactions.docs).toHaveLength(0);
  });

  it('CA-RF28-15 repetir con la misma clave de idempotencia no duplica el avance ni la transacción', async () => {
    const visa = await e.seedCard();
    const key = randomUUID();

    const first = await e.createCashAdvance(visa, e.baseCashAdvance(), { key });
    const repeated = await e.createCashAdvance(visa, e.baseCashAdvance(), { key });
    const otherPayload = await e.createCashAdvance(
      visa,
      e.baseCashAdvance({ value: 900000 }),
      { key },
    );

    expect(first.status).toBe(201);
    expect(repeated.status).toBe(201);
    expect(repeated.body).toEqual(first.body);
    expect(repeated.headers['idempotent-replayed']).toBe('true');
    expect(otherPayload.status).toBe(422);
    expect(e.purchases.docs).toHaveLength(1);
    expect(e.transactions.docs).toHaveLength(1);
    expect(e.purchases.docs[0].value).toBe(500000);
    expect(e.transactions.docs[0].amount).toBe(500000);
  });

  it('CA-RF28-16 dos avances iguales con claves distintas son legítimos', async () => {
    const visa = await e.seedCard();
    await e.createCashAdvance(visa, e.baseCashAdvance(), { key: randomUUID() });

    const { status } = await e.createCashAdvance(visa, e.baseCashAdvance(), {
      key: randomUUID(),
    });

    expect(status).toBe(201);
    expect(e.purchases.docs).toHaveLength(2);
    expect(e.transactions.docs).toHaveLength(2);
  });

  it('CA-RF28-17 si falla el guardado de la transacción, no queda ninguna compra y la misma clave se puede reintentar', async () => {
    const visa = await e.seedCard();
    const key = randomUUID();
    e.transactions.failWrites = true;

    const failed = await e.createCashAdvance(visa, e.baseCashAdvance(), { key });

    expect(failed.status).toBe(500);
    expect(e.purchases.docs).toHaveLength(0);
    expect(e.transactions.docs).toHaveLength(0);

    e.transactions.failWrites = false;
    const retry = await e.createCashAdvance(visa, e.baseCashAdvance(), { key });

    expect(retry.status).toBe(201);
    expect(e.purchases.docs).toHaveLength(1);
    expect(e.transactions.docs).toHaveLength(1);
  });

  it('CA-RF28-17 si falla el guardado del avance, no queda ninguna transacción y la misma clave se puede reintentar', async () => {
    const visa = await e.seedCard();
    const key = randomUUID();
    e.purchases.failWrites = true;

    const failed = await e.createCashAdvance(visa, e.baseCashAdvance(), { key });

    expect(failed.status).toBe(500);
    expect(e.purchases.docs).toHaveLength(0);
    expect(e.transactions.docs).toHaveLength(0);

    e.purchases.failWrites = false;
    const retry = await e.createCashAdvance(visa, e.baseCashAdvance(), { key });

    expect(retry.status).toBe(201);
    expect(e.purchases.docs).toHaveLength(1);
    expect(e.transactions.docs).toHaveLength(1);
  });

  it('CA-RF28-18 el avance se gestiona desde la tarjeta: /transacciones lo lista pero no lo edita ni lo elimina', async () => {
    const visa = await e.seedCard();
    await e.createCashAdvance(visa, e.baseCashAdvance());

    const listing = await e.listTransactions();
    const txId = listing.body.items[0].id;
    const edited = await e.editTransaction(txId, { amount: 1234 });
    const deleted = await e.deleteTransaction(txId);
    const purchases = await e.listPurchases(visa);

    expect(listing.status).toBe(200);
    expect(listing.body.items).toHaveLength(1);
    expect(listing.body.items[0].flowType).toBe('BORROWED_MONEY');
    expect(edited.status).toBe(409);
    expect(deleted.status).toBe(409);
    expect(e.transactions.docs).toHaveLength(1);
    expect(e.transactions.docs[0].amount).toBe(500000);
    expect(e.purchases.docs).toHaveLength(1);
    expect(purchases.body.items.map((c: { type: string }) => c.type)).toEqual([
      'CASH_ADVANCE',
    ]);
  });

  it('CA-RF28-19 una sola cuota sin interés también aplica al avance', async () => {
    const visa = await e.seedCard({
      effectiveAnnualRate: 0.2921,
      interestFreeSingleInstallment: true,
    });

    const oneInstallment = await e.createCashAdvance(visa, e.baseCashAdvance({ installments: 1 }));
    const twoInstallments = await e.createCashAdvance(visa, e.baseCashAdvance({ installments: 2 }));

    expect(oneInstallment.body.installment).toBe(500000);
    expect(twoInstallments.body.installment).toBeGreaterThan(250000);
  });
});
