import {
  OTHER_USER_ID,
  messageStartsWithField,
  messageMentionsField,
  usePurchasesEnvironment,
} from '../../test/cards/purchases-harness.js';
import { savedPayments } from '../../test/cards/payments-scenario.js';

// Paquete 5.3.2 (RF-32): los datos del pago: fecha, valor, método de pago, descripción y campos no declarados.
describe('POST /tarjetas/:cardId/pagos: validación del cuerpo (integración)', () => {
  const e = usePurchasesEnvironment();

  /** El pago base sin la propiedad `date` (el cuerpo no la trae). */
  const withoutDate = () => {
    const { date: _date, ...rest } = e.basePayment({ value: 1000 });
    return rest;
  };

  it('CA-RF32-11 sin fecha, el pago es de hoy en la zona del cliente', async () => {
    e.todayIs('2026-12-01T02:00:00.000Z');
    const visa = await e.seedCard();

    const withoutHeader = await e.createPayment(visa, withoutDate());
    const inBogota = await e.createPayment(visa, withoutDate(), {
      zone: 'America/Bogota',
    });

    expect(withoutHeader.status).toBe(201);
    expect(withoutHeader.body.date).toBe('2026-12-01');
    expect(withoutHeader.body.comparison.month).toBe('2026-12');
    expect(inBogota.status).toBe(201);
    expect(inBogota.body.date).toBe('2026-11-30');
    expect(inBogota.body.comparison.month).toBe('2026-11');
    expect(savedPayments(e).map((doc) => doc.date.toISOString())).toEqual([
      '2026-12-01T00:00:00.000Z',
      '2026-11-30T00:00:00.000Z',
    ]);
  });

  it.each(['2020-01-15', '2099-12-31', '2028-02-29'])(
    'CA-RF32-12 la fecha %s (pasada, futura o bisiesta) se acepta y se guarda a las 00:00 UTC',
    async (date) => {
      const visa = await e.seedCard();

      const { status, body } = await e.createPayment(visa, e.basePayment({ date }));

      expect(status).toBe(201);
      expect(body.date).toBe(date);
      expect(savedPayments(e)[0].date.toISOString()).toBe(
        `${date}T00:00:00.000Z`,
      );
    },
  );

  it.each([
    'ayer',
    '2026-13-01',
    '2026-02-30',
    '2027-02-29',
    '2026/12/05',
    '2026-12-5',
    '2026-12-05T10:00:00Z',
    20261205,
    null,
    '',
  ])('CA-RF32-13 la fecha %j responde 400 y no guarda nada', async (date) => {
    const visa = await e.seedCard();

    const { status, body } = await e.createPayment(visa, e.basePayment({ date }));

    expect(status).toBe(400);
    expect(Array.isArray(body.message)).toBe(true);
    expect(messageStartsWithField(body, 'date')).toBe(true);
    expect(e.transactions.docs).toHaveLength(0);
  });

  it.each([
    ['sin valor', undefined],
    ['0', 0],
    ['-1', -1],
    ['-0.01', -0.01],
    ['un texto', '300000'],
    ['null', null],
    ['un lógico', true],
    ['un arreglo', []],
    ['un objeto', {}],
  ])(
    'CA-RF32-14 el valor %s responde 400 y no guarda nada',
    async (_case, value) => {
      const visa = await e.seedCard();

      const { status, body } = await e.createPayment(visa, e.basePayment({ value }));

      expect(status).toBe(400);
      expect(messageStartsWithField(body, 'value')).toBe(true);
      expect(e.transactions.docs).toHaveLength(0);
    },
  );

  it.each([300000.5, 0.01, 1234.56])(
    'CA-RF32-15 el valor %s (hasta dos decimales) se acepta y se guarda exacto',
    async (value) => {
      const visa = await e.seedCard();

      const { status, body } = await e.createPayment(visa, e.basePayment({ value }));

      expect(status).toBe(201);
      expect(body.value).toBe(value);
      expect(savedPayments(e)[0].amount).toBe(value);
    },
  );

  it.each([0.001, 100.555])(
    'CA-RF32-15 el valor %s (más de dos decimales) responde 400 y no guarda nada',
    async (value) => {
      const visa = await e.seedCard();

      const { status, body } = await e.createPayment(visa, e.basePayment({ value }));

      expect(status).toBe(400);
      expect(messageStartsWithField(body, 'value')).toBe(true);
      expect(e.transactions.docs).toHaveLength(0);
    },
  );

  it('CA-RF32-16 el valor tiene un tope: 999.999.999.999 sí, un billón no', async () => {
    const visa = await e.seedCard();

    const atTheCap = await e.createPayment(
      visa,
      e.basePayment({ value: 999999999999 }),
    );
    const past = await e.createPayment(
      visa,
      e.basePayment({ value: 1000000000000 }),
    );

    expect(atTheCap.status).toBe(201);
    expect(atTheCap.body.value).toBe(999999999999);
    expect(past.status).toBe(400);
    expect(messageStartsWithField(past.body, 'value')).toBe(true);
    expect(savedPayments(e)).toHaveLength(1);
  });

  it('CA-RF32-17 sin método de pago, el pago es por TRANSFERENCIA', async () => {
    const visa = await e.seedCard();
    const { paymentMethod: _method, ...withoutMethod } = e.basePayment();

    const { status, body } = await e.createPayment(visa, withoutMethod);

    expect(status).toBe(201);
    expect(body.paymentMethod).toBe('TRANSFER');
    expect(savedPayments(e)[0].paymentMethod).toBe('TRANSFER');
  });

  it.each(['CASH', 'DEBIT', 'TRANSFER'])(
    'CA-RF32-17 el método de pago %s se acepta y se guarda',
    async (paymentMethod) => {
      const visa = await e.seedCard();

      const { status, body } = await e.createPayment(
        visa,
        e.basePayment({ paymentMethod }),
      );

      expect(status).toBe(201);
      expect(body.paymentMethod).toBe(paymentMethod);
      expect(savedPayments(e)[0].paymentMethod).toBe(paymentMethod);
    },
  );

  it.each(['CREDIT_CARD', 'PSE', 'transferencia', '', 5, null])(
    'CA-RF32-17 el método de pago %j responde 400 y no guarda nada',
    async (paymentMethod) => {
      const visa = await e.seedCard();

      const { status, body } = await e.createPayment(
        visa,
        e.basePayment({ paymentMethod }),
      );

      expect(status).toBe(400);
      expect(messageStartsWithField(body, 'paymentMethod')).toBe(true);
      expect(e.transactions.docs).toHaveLength(0);
    },
  );

  it('CA-RF32-18 la descripción: por defecto «Pago de tarjeta», recortada y hasta 200 caracteres', async () => {
    const visa = await e.seedCard();
    const { description: _description, ...withoutDescription } = e.basePayment();

    const byDefault = await e.createPayment(visa, withoutDescription);
    const trimmed = await e.createPayment(
      visa,
      e.basePayment({ description: '  Pago de diciembre  ' }),
    );
    const tooLong = await e.createPayment(
      visa,
      e.basePayment({ description: 'x'.repeat(200) }),
    );

    expect(byDefault.status).toBe(201);
    expect(byDefault.body.description).toBe('Pago de tarjeta');
    expect(trimmed.status).toBe(201);
    expect(trimmed.body.description).toBe('Pago de diciembre');
    expect(tooLong.status).toBe(201);
    expect(tooLong.body.description).toBe('x'.repeat(200));
    expect(savedPayments(e).map((doc) => doc.description)).toEqual([
      'Pago de tarjeta',
      'Pago de diciembre',
      'x'.repeat(200),
    ]);
  });

  it.each([
    ['vacía', ''],
    ['solo espacios', '   '],
    ['de 201 caracteres', 'x'.repeat(201)],
    ['un número', 123],
    ['null', null],
  ])(
    'CA-RF32-18 una descripción %s responde 400 y no guarda nada',
    async (_case, description) => {
      const visa = await e.seedCard();

      const { status, body } = await e.createPayment(
        visa,
        e.basePayment({ description }),
      );

      expect(status).toBe(400);
      expect(messageStartsWithField(body, 'description')).toBe(true);
      expect(e.transactions.docs).toHaveLength(0);
    },
  );

  it.each([
    ['type', 'INCOME'],
    ['amount', 1],
    ['flowType', 'REGULAR'],
    ['cardId', '665f1c2e9b1d4a0012ab34ee'],
    ['userId', OTHER_USER_ID],
    ['categoryId', '665f1c2e9b1d4a0012ab34ce'],
    ['debtId', '665f1c2e9b1d4a0012ab34cf'],
    ['comparison', {}],
    ['foo', 'x'],
  ])(
    'CA-RF32-19 el campo no declarado %s responde 400 y no guarda nada',
    async (field, value) => {
      const visa = await e.seedCard();

      const { status, body } = await e.createPayment(visa, {
        ...e.basePayment(),
        [field]: value,
      });

      expect(status).toBe(400);
      expect(messageMentionsField(body, field)).toBe(true);
      expect(e.transactions.docs).toHaveLength(0);
    },
  );

  it('CA-RF32-19 un cuerpo vacío responde 400 por el valor y no guarda nada', async () => {
    const visa = await e.seedCard();

    const { status, body } = await e.createPayment(visa, {});

    expect(status).toBe(400);
    expect(messageStartsWithField(body, 'value')).toBe(true);
    expect(e.transactions.docs).toHaveLength(0);
  });
});
