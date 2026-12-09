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

// Paquete 5.2.3 (RF-26): registrar compras con tarjeta de crédito. Integración: guard de sesión real y MongoDB simulado.
describe('POST /tarjetas/:cardId/compras: registrar una compra (integración)', () => {
  const e = usePurchasesEnvironment();

  it('CA-RF26-32 registra la compra de referencia de la hoja del promotor con la forma del contrato', async () => {
    const cardId = await e.seedCard({
      name: 'Visa',
      effectiveAnnualRate: 0.2921,
      interestFreeSingleInstallment: false,
    });

    const { status, body } = await e.createPurchase(cardId, e.basePurchase());

    expect(status).toBe(201);
    expect(Object.keys(body).sort()).toEqual(PURCHASE_KEYS);
    expect(body).toEqual(
      expectedPurchase({
        type: 'PURCHASE',
        cardId,
        categoryId: e.home.id,
        description: 'Televisor',
        value: 1254700,
        installments: 12,
        date: '2026-11-10',
        firstPayment: '2026-12',
        lastPaymentMonth: '2027-11',
        appliedEffectiveAnnualRate: 0.2921,
        interestFreeSingleInstallment: false,
      }),
    );
    near(body.installment, 119802.13, 2);
    expect(e.purchases.docs).toHaveLength(1);
    const saved = e.purchases.docs[0];
    expect(String(saved.userId)).toBe(USER_ID);
    expect(String(saved._id)).toBe(body.id);
    expect(saved.firstPayment.toISOString()).toBe('2026-12-01T00:00:00.000Z');
    expect(saved.date.toISOString()).toBe('2026-11-10T00:00:00.000Z');
    // La cuota y el mes del último pago se calculan al responder: no se guardan (RNF-11).
    expect(saved).not.toHaveProperty('installment');
    expect(saved).not.toHaveProperty('lastPaymentMonth');
  });

  it('CA-RF26-33 una compra con tarjeta no es una transacción', async () => {
    const cardId = await e.seedCard();

    const { status } = await e.createPurchase(cardId, e.basePurchase());

    expect(status).toBe(201);
    expect(e.transactions.docs).toHaveLength(0);
  });

  it('CA-RF26-34 la compra copia la tasa y la bandera de la tarjeta', async () => {
    const cardId = await e.seedCard({
      effectiveAnnualRate: 0.31,
      interestFreeSingleInstallment: true,
    });

    const { status, body } = await e.createPurchase(cardId, e.basePurchase());

    expect(status).toBe(201);
    expect(body.appliedEffectiveAnnualRate).toBe(0.31);
    expect(body.interestFreeSingleInstallment).toBe(true);
    expect(e.purchases.docs[0].appliedEffectiveAnnualRate).toBe(0.31);
    expect(e.purchases.docs[0].interestFreeSingleInstallment).toBe(true);
  });

  it('CA-RF26-35 sin fecha, la compra es de hoy en la zona del cliente (UTC sin el header) y una zona inválida da 400', async () => {
    e.todayIs('2026-11-11T02:00:00.000Z');
    const cardId = await e.seedCard();
    const { date: _date, ...withoutDate } = e.basePurchase();

    const withoutHeader = await e.createPurchase(cardId, withoutDate);
    const inBogota = await e.createPurchase(cardId, withoutDate, {
      zone: 'America/Bogota',
    });
    const invalid = await e.createPurchase(cardId, withoutDate, {
      zone: 'Zona/Invalida',
    });

    expect(withoutHeader.status).toBe(201);
    expect(withoutHeader.body.date).toBe('2026-11-11');
    expect(inBogota.status).toBe(201);
    expect(inBogota.body.date).toBe('2026-11-10');
    expect(invalid.status).toBe(400);
    expect(e.purchases.docs.map((doc) => doc.date.toISOString())).toEqual([
      '2026-11-11T00:00:00.000Z',
      '2026-11-10T00:00:00.000Z',
    ]);
  });

  it('CA-RF26-36 la fecha admite pasado, futuro y fin de mes y se guarda tal cual a las 00:00 UTC', async () => {
    const cardId = await e.seedCard();

    for (const date of ['2020-01-31', '2026-02-28', '2030-06-15']) {
      const { status, body } = await e.createPurchase(
        cardId,
        e.basePurchase({ date }),
      );

      expect(status).toBe(201);
      expect(body.date).toBe(date);
    }
    expect(e.purchases.docs.map((doc) => doc.date.toISOString())).toEqual([
      '2020-01-31T00:00:00.000Z',
      '2026-02-28T00:00:00.000Z',
      '2030-06-15T00:00:00.000Z',
    ]);
  });

  it('CA-RF26-37 el mes del primer pago se acepta como YYYY-MM o como fecha y se guarda como el día 1 a las 00:00 UTC', async () => {
    const cardId = await e.seedCard();
    const cases: Array<[string, string, string]> = [
      ['2026-12', '2026-12', '2026-12-01T00:00:00.000Z'],
      ['2026-12-15', '2026-12', '2026-12-01T00:00:00.000Z'],
      ['2026-01-31', '2026-01', '2026-01-01T00:00:00.000Z'],
      ['2026-02-28', '2026-02', '2026-02-01T00:00:00.000Z'],
    ];

    for (const [sent, returned] of cases) {
      const { status, body } = await e.createPurchase(
        cardId,
        e.basePurchase({ firstPayment: sent }),
      );

      expect(status).toBe(201);
      expect(body.firstPayment).toBe(returned);
    }
    expect(e.purchases.docs.map((doc) => doc.firstPayment.toISOString())).toEqual(
      cases.map(([, , savedOne]) => savedOne),
    );
  });

  it('CA-RF26-38 el primer pago puede caer antes, en o después del mes de la compra', async () => {
    const cardId = await e.seedCard();

    for (const firstPayment of ['2026-10', '2026-11', '2026-12']) {
      const { status, body } = await e.createPurchase(
        cardId,
        e.basePurchase({ date: '2026-11-10', firstPayment }),
      );

      expect(status).toBe(201);
      expect(body.firstPayment).toBe(firstPayment);
    }
  });

  it('CA-RF26-39 acepta una cuota y 60 cuotas, con su mes del último pago', async () => {
    const cardId = await e.seedCard();

    const one = await e.createPurchase(cardId, e.basePurchase({ installments: 1 }));
    const sixty = await e.createPurchase(
      cardId,
      e.basePurchase({ installments: 60 }),
    );

    expect(one.status).toBe(201);
    expect(one.body.lastPaymentMonth).toBe('2026-12');
    expect(sixty.status).toBe(201);
    expect(sixty.body.lastPaymentMonth).toBe('2031-11');
    for (const { body } of [one, sixty]) {
      expect(Number.isFinite(body.installment)).toBe(true);
      expect(body.installment).toBeGreaterThan(0);
    }
  });

  it('CA-RF26-40 el valor admite decimales y se guarda sin redondear', async () => {
    const cardId = await e.seedCard();

    for (const value of [100.5, 0.01]) {
      const { status, body } = await e.createPurchase(
        cardId,
        e.basePurchase({ value }),
      );

      expect(status).toBe(201);
      expect(body.value).toBe(value);
    }
    expect(e.purchases.docs.map((doc) => doc.value)).toEqual([100.5, 0.01]);
  });

  it('CA-RF26-41 la descripción se recorta y admite hasta 200 caracteres', async () => {
    const cardId = await e.seedCard();

    const trimmed = await e.createPurchase(
      cardId,
      e.basePurchase({ description: '  Televisor  ' }),
    );
    const tooLong = await e.createPurchase(
      cardId,
      e.basePurchase({ description: 'x'.repeat(200) }),
    );

    expect(trimmed.status).toBe(201);
    expect(trimmed.body.description).toBe('Televisor');
    expect(e.purchases.docs[0].description).toBe('Televisor');
    expect(tooLong.status).toBe(201);
    expect(tooLong.body.description).toBe('x'.repeat(200));
  });

  describe('datos faltantes o inválidos', () => {
    const mandatoryFields = [
      'description',
      'categoryId',
      'value',
      'installments',
      'firstPayment',
    ];

    it.each(mandatoryFields)(
      'CA-RF26-42 sin %s responde 400 y no guarda nada',
      async (field) => {
        const cardId = await e.seedCard();
        const payload = e.basePurchase();
        delete payload[field];

        const { status, body } = await e.createPurchase(cardId, payload);

        expect(status).toBe(400);
        expect(messageStartsWithField(body, field)).toBe(true);
        expect(e.purchases.docs).toHaveLength(0);
      },
    );

    it('CA-RF26-42 con {} responde 400 con un texto por cada campo faltante y no guarda nada', async () => {
      const cardId = await e.seedCard();

      const { status, body } = await e.createPurchase(cardId, {});

      expect(status).toBe(400);
      for (const field of mandatoryFields)
        expect(messageStartsWithField(body, field)).toBe(true);
      expect(e.purchases.docs).toHaveLength(0);
    });

    const invalidItems: Array<[string, string, unknown]> = [
      ['CA-RF26-43', 'description', ''],
      ['CA-RF26-43', 'description', '   '],
      ['CA-RF26-43', 'description', 'x'.repeat(201)],
      ['CA-RF26-43', 'description', 123],
      ['CA-RF26-43', 'description', true],
      ['CA-RF26-43', 'description', null],
      ['CA-RF26-44', 'value', 0],
      ['CA-RF26-44', 'value', -1],
      ['CA-RF26-44', 'value', '1000'],
      ['CA-RF26-44', 'value', 'abc'],
      ['CA-RF26-44', 'value', null],
      ['CA-RF26-45', 'installments', 0],
      ['CA-RF26-45', 'installments', -1],
      ['CA-RF26-45', 'installments', 12.5],
      ['CA-RF26-45', 'installments', 61],
      ['CA-RF26-45', 'installments', '12'],
      ['CA-RF26-45', 'installments', null],
      ['CA-RF26-46', 'firstPayment', 'pronto'],
      ['CA-RF26-46', 'firstPayment', '2026-13'],
      ['CA-RF26-46', 'firstPayment', '2026-02-30'],
      ['CA-RF26-46', 'firstPayment', '2026-12-01T00:00:00.000Z'],
      ['CA-RF26-46', 'firstPayment', 202612],
      ['CA-RF26-46', 'firstPayment', null],
      ['CA-RF26-47', 'date', 'ayer'],
      ['CA-RF26-47', 'date', '10/11/2026'],
      ['CA-RF26-47', 'date', '2026-02-30'],
      ['CA-RF26-47', 'date', '2026-11-10T15:00:00.000Z'],
      ['CA-RF26-47', 'date', null],
      ['CA-RF26-48', 'categoryId', 'no-es-un-id'],
      ['CA-RF26-48', 'categoryId', 5],
    ];

    it.each(invalidItems)(
      '%s rechaza %s con el valor %j: 400 y no guarda nada',
      async (_id, field, value) => {
        const cardId = await e.seedCard();

        const { status, body } = await e.createPurchase(
          cardId,
          e.basePurchase({ [field]: value }),
        );

        expect(status).toBe(400);
        expect(messageStartsWithField(body, field)).toBe(true);
        expect(e.purchases.docs).toHaveLength(0);
      },
    );

    const extras: Array<[string, unknown]> = [
      ['userId', OTHER_USER_ID],
      ['id', '665f1c2e9b1d4a0012ab34ee'],
      ['cardId', '665f1c2e9b1d4a0012ab34ee'],
      ['type', 'CASH_ADVANCE'],
      ['type', 'PURCHASE'],
      ['appliedEffectiveAnnualRate', 0.5],
      ['interestFreeSingleInstallment', true],
      ['installment', 100],
      ['lastPaymentMonth', '2027-11'],
      ['createdAt', '2026-11-10T15:00:00.000Z'],
      ['otherField', 'x'],
    ];

    it.each(extras)(
      'CA-RF26-49 el campo no declarado %s (%j) responde 400 y no guarda nada',
      async (field, value) => {
        const cardId = await e.seedCard();

        const { status, body } = await e.createPurchase(cardId, {
          ...e.basePurchase(),
          [field]: value,
        });

        expect(status).toBe(400);
        expect(messageMentionsField(body, field)).toBe(true);
        expect(e.purchases.docs).toHaveLength(0);
      },
    );
  });

  it('CA-RF26-50 la tarjeta de la ruta: inexistente o de otro usuario 404, mal formada 400, y no se guarda nada', async () => {
    const ofB = await e.seedCard({ name: 'Visa' }, OTHER_USER_ID);
    const nonexistent = '665f1c2e9b1d4a0012ab34ee';

    const foreign = await e.createPurchase(ofB, e.basePurchase());
    const doesNotExist = await e.createPurchase(nonexistent, e.basePurchase());
    const malformed = await e.createPurchase('no-es-un-id', e.basePurchase());

    for (const { status, body } of [foreign, doesNotExist]) {
      expect(status).toBe(404);
      expect(body).toEqual(error404(MESSAGES.cardNotFound));
    }
    expect(malformed.status).toBe(400);
    expect(messageStartsWithField(malformed.body, 'cardId')).toBe(true);
    expect(e.purchases.docs).toHaveLength(0);
  });

  it('CA-RF26-51 una categoría inexistente o de otro usuario da 404 y no guarda nada', async () => {
    const cardId = await e.seedCard();
    const ofB = await e.seedCategory('Mascotas', 'EXPENSE', OTHER_USER_ID);

    const foreign = await e.createPurchase(
      cardId,
      e.basePurchase({ categoryId: ofB.id }),
    );
    const doesNotExist = await e.createPurchase(
      cardId,
      e.basePurchase({ categoryId: '665f1c2e9b1d4a0012ab34ee' }),
    );

    for (const { status, body } of [foreign, doesNotExist]) {
      expect(status).toBe(404);
      expect(body).toEqual(error404(MESSAGES.categoryNotFound));
    }
    expect(e.purchases.docs).toHaveLength(0);
  });

  it('CA-RF26-52 la categoría puede ser general o propia', async () => {
    const cardId = await e.seedCard();
    const own = await e.seedCategory('Mascotas', 'EXPENSE', USER_ID);

    const general = await e.createPurchase(
      cardId,
      e.basePurchase({ categoryId: e.home.id }),
    );
    const theirs = await e.createPurchase(
      cardId,
      e.basePurchase({ categoryId: own.id }),
    );

    expect(general.status).toBe(201);
    expect(general.body.categoryId).toBe(e.home.id);
    expect(theirs.status).toBe(201);
    expect(theirs.body.categoryId).toBe(own.id);
  });

  it('CA-RF26-53 una categoría de ingreso no sirve para una compra', async () => {
    const cardId = await e.seedCard();

    const { status, body } = await e.createPurchase(
      cardId,
      e.basePurchase({ categoryId: e.salary.id }),
    );

    expect(status).toBe(400);
    expect(messageStartsWithField(body, 'categoryId')).toBe(true);
    expect(e.purchases.docs).toHaveLength(0);
  });

  it('CA-RF26-54 repetir la petición con la misma clave de idempotencia no duplica la compra', async () => {
    const cardId = await e.seedCard();
    const key = randomUUID();

    const first = await e.createPurchase(cardId, e.basePurchase(), { key });
    const repeated = await e.createPurchase(cardId, e.basePurchase(), { key });

    expect(first.status).toBe(201);
    expect(repeated.status).toBe(201);
    expect(repeated.body).toEqual(first.body);
    expect(repeated.headers['idempotent-replayed']).toBe('true');
    expect(e.purchases.docs).toHaveLength(1);
  });

  it('CA-RF26-55 la misma clave con otra petición responde 422 y la compra original no cambia', async () => {
    const cardId = await e.seedCard();
    const key = randomUUID();
    await e.createPurchase(cardId, e.basePurchase(), { key });

    const { status } = await e.createPurchase(
      cardId,
      e.basePurchase({ value: 1000000 }),
      { key },
    );

    expect(status).toBe(422);
    expect(e.purchases.docs).toHaveLength(1);
    expect(e.purchases.docs[0].value).toBe(1254700);
  });

  it('CA-RF26-56 dos compras iguales con claves distintas (o sin clave) son legítimas', async () => {
    const cardId = await e.seedCard();
    const first = await e.createPurchase(cardId, e.basePurchase(), {
      key: randomUUID(),
    });

    const otherKey = await e.createPurchase(cardId, e.basePurchase(), {
      key: randomUUID(),
    });
    const withoutKey = await e.createPurchase(cardId, e.basePurchase());

    expect(otherKey.status).toBe(201);
    expect(withoutKey.status).toBe(201);
    expect(
      new Set([first.body.id, otherKey.body.id, withoutKey.body.id]).size,
    ).toBe(3);
    expect(e.purchases.docs).toHaveLength(3);
  });
});
