import {
  NOW,
  cardById,
  createCardOk,
  rawJson,
  same,
  seedBaseCard,
} from '../../test/cards/card-debt-scenario.js';
import {
  OTHER_USER_ID,
  USER_ID,
  messageMentionsField,
  messageStartsWithField,
  snapshot,
  usePurchasesEnvironment,
  withoutTimestamps,
} from '../../test/cards/purchases-harness.js';

// Paquetes 105 y 107 (RF-48): los tres datos nuevos de la tarjeta (`creditLimit`, `cutoffDay`, `paymentDay`) en el alta y en
// la edición. Criterios CA-RF48-22 a 31 (`criteria/08-card-debt.md`).
describe('POST y PATCH /cards: cupo, día de corte y día de pago', () => {
  const e = usePurchasesEnvironment();
  let sequence = 0;

  beforeEach(() => {
    e.todayIs(NOW);
    sequence = 0;
  });

  const nextName = () => `Tarjeta ${++sequence}`;
  const create = (extra: Record<string, unknown> = {}) =>
    e.send('post', '/cards', { name: nextName(), effectiveAnnualRate: 0.2921, ...extra });
  const saved = (id: string) => e.cards.docs.find((doc) => String(doc._id) === id) as Record<string, any>;
  const advance = (seconds: number) => e.todayIs(new Date(Date.parse(NOW) + seconds * 1000).toISOString());

  it('CA-RF48-22 crear una tarjeta con los tres datos', async () => {
    const response = await e.send('post', '/cards', {
      name: 'Visa Bancolombia',
      effectiveAnnualRate: 0.2921,
      creditLimit: 5000000,
      cutoffDay: 25,
      paymentDay: 10,
    });

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({ creditLimit: 5000000, cutoffDay: 25, paymentDay: 10 });
    expect(e.cards.docs).toHaveLength(1);
    expect(String(e.cards.docs[0].userId)).toBe(USER_ID);
    expect(e.cards.docs[0]).toMatchObject({ creditLimit: 5000000, cutoffDay: 25, paymentDay: 10 });
  });

  it('CA-RF48-23 sin los datos son null, y las tarjetas anteriores a este cambio siguen siendo válidas', async () => {
    const created = await createCardOk(e, { name: 'Nueva' });
    const legacy = await e.seedCard({ name: 'Antigua' });
    // Como antes del cambio: el documento ni siquiera tiene los tres campos.
    for (const field of ['creditLimit', 'cutoffDay', 'paymentDay']) delete saved(legacy)[field];

    const list = await e.send('get', '/cards');
    const byId = await e.send('get', `/cards/${legacy}`);
    const rename = await e.editCard(legacy, { name: 'Antigua renombrada' });

    for (const card of [created, ...list.body.items, byId.body, rename.body]) {
      expect(card.creditLimit).toBeNull();
      expect(card.cutoffDay).toBeNull();
      expect(card.paymentDay).toBeNull();
      expect(card.availableCredit).toBeNull();
      expect(card.nextPayment).toBeNull();
    }
    expect(list.status).toBe(200);
    expect(rename.status).toBe(200);
    expect(rename.body.name).toBe('Antigua renombrada');
  });

  it('CA-RF48-24 cada dato se edita solo y no toca el resto; updatedAt avanza y createdAt no', async () => {
    const card = await createCardOk(e, {
      name: 'Visa',
      interestFreeSingleInstallment: true,
      creditLimit: 5000000,
      cutoffDay: 25,
      paymentDay: 10,
    });
    let previous = card;

    for (const [index, change] of [{ creditLimit: 8000000 }, { cutoffDay: 3 }, { paymentDay: 28 }].entries()) {
      advance(60 * (index + 1));
      const response = await e.editCard(card.id, change);

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        name: 'Visa',
        effectiveAnnualRate: 0.2921,
        interestFreeSingleInstallment: true,
        createdAt: card.createdAt,
        ...Object.fromEntries(
          ['creditLimit', 'cutoffDay', 'paymentDay'].map((field) => [field, (change as Record<string, number>)[field] ?? previous[field]]),
        ),
      });
      expect(Date.parse(response.body.updatedAt)).toBeGreaterThan(Date.parse(previous.updatedAt));
      previous = response.body;
    }
  });

  it('CA-RF48-25 valores válidos y sus límites (el 0 es un cupo; -0 se acepta como 0)', async () => {
    const limits: Array<[string, number]> = [
      ['0', 0],
      ['-0', 0],
      ['0.01', 0.01],
      ['0.29', 0.29],
      ['1.15', 1.15],
      ['8.2', 8.2],
      ['1500000.5', 1500000.5],
      ['999999999999', 999999999999],
    ];
    const edited = await createCardOk(e, { name: 'Para editar' });

    for (const [text, expected] of limits) {
      const created = await rawJson(
        e,
        'post',
        '/cards',
        `{"name":"Cupo ${text}","effectiveAnnualRate":0.2921,"creditLimit":${text}}`,
      );
      const edit = await rawJson(e, 'patch', `/cards/${edited.id}`, `{"creditLimit":${text}}`);

      expect([created.status, edit.status]).toEqual([201, 200]);
      expect(created.body.creditLimit === expected).toBe(true);
      expect(edit.body.creditLimit === expected).toBe(true);
      // `-0` se acepta como 0 y se guarda como 0 (no como -0).
      expect(Object.is(saved(created.body.id).creditLimit, expected)).toBe(true);
    }
    for (const [cutoffDay, paymentDay] of [
      [1, 31],
      [31, 1],
    ]) {
      const created = await create({ cutoffDay, paymentDay });
      const edit = await e.editCard(edited.id, { cutoffDay, paymentDay });

      expect([created.status, edit.status]).toEqual([201, 200]);
      expect(created.body).toMatchObject({ cutoffDay, paymentDay });
      expect(edit.body).toMatchObject({ cutoffDay, paymentDay });
    }
  });

  it('CA-RF48-26 un cupo inválido responde 400 con un texto que empieza por creditLimit y no guarda nada', async () => {
    const card = await createCardOk(e, { name: 'Con cupo', creditLimit: 1000 });
    const before = snapshot(e.cards);
    const values: unknown[] = [-1, -0.01, '5000000', true, [], {}, 0.001, 1000000000000, 999999999999.01];

    for (const creditLimit of values) {
      const created = await create({ creditLimit });
      const edit = await e.editCard(card.id, { creditLimit });

      for (const response of [created, edit]) {
        expect(response.status, JSON.stringify(creditLimit)).toBe(400);
        expect(Array.isArray(response.body.message)).toBe(true);
        expect(messageStartsWithField(response.body, 'creditLimit'), JSON.stringify(response.body)).toBe(true);
      }
    }
    const huge = '1e400';
    const createdHuge = await rawJson(e, 'post', '/cards', `{"name":"Infinito","effectiveAnnualRate":0.2921,"creditLimit":${huge}}`);
    const editHuge = await rawJson(e, 'patch', `/cards/${card.id}`, `{"creditLimit":${huge}}`);
    for (const response of [createdHuge, editHuge]) {
      expect(response.status).toBe(400);
      expect(messageStartsWithField(response.body, 'creditLimit'), JSON.stringify(response.body)).toBe(true);
    }
    expect(snapshot(e.cards)).toEqual(before);
  });

  it.each(['cutoffDay', 'paymentDay'])('CA-RF48-27 %s inválido responde 400 con un texto que empieza por el campo y no guarda nada', async (field) => {
    const card = await createCardOk(e, { name: 'Con días', cutoffDay: 5, paymentDay: 6 });
    const before = snapshot(e.cards);

    for (const value of [0, 32, -1, 1.5, '15', true, [], {}, 99]) {
      const created = await create({ [field]: value });
      const edit = await e.editCard(card.id, { [field]: value });

      for (const response of [created, edit]) {
        expect(response.status, `${field}=${JSON.stringify(value)}`).toBe(400);
        expect(messageStartsWithField(response.body, field), JSON.stringify(response.body)).toBe(true);
      }
    }
    expect(snapshot(e.cards)).toEqual(before);
  });

  it('CA-RF48-28 null quita el dato guardado; null en el alta es no enviarlo; el null de los demás campos sigue siendo 400', async () => {
    const card = await createCardOk(e, {
      name: 'Visa',
      creditLimit: 5000000,
      cutoffDay: 25,
      paymentDay: 10,
    });

    const noLimit = await e.editCard(card.id, { creditLimit: null });
    const noCutoff = await e.editCard(card.id, { cutoffDay: null });
    const noPaymentDay = await e.editCard(card.id, { paymentDay: null });
    const created = [
      await create({ creditLimit: null }),
      await create({ cutoffDay: null }),
      await create({ paymentDay: null }),
    ];
    const invalid = [
      await e.editCard(card.id, { name: null }),
      await e.editCard(card.id, { effectiveAnnualRate: null }),
      await e.editCard(card.id, { interestFreeSingleInstallment: null }),
    ];

    expect(noLimit.status).toBe(200);
    expect(noLimit.body).toMatchObject({ creditLimit: null, cutoffDay: 25, paymentDay: 10, availableCredit: null });
    expect(noCutoff.status).toBe(200);
    expect(noCutoff.body).toMatchObject({ creditLimit: null, cutoffDay: null, paymentDay: 10 });
    expect(noPaymentDay.status).toBe(200);
    expect(noPaymentDay.body).toMatchObject({ creditLimit: null, cutoffDay: null, paymentDay: null, nextPayment: null });
    for (const [index, field] of ['creditLimit', 'cutoffDay', 'paymentDay'].entries()) {
      expect(created[index].status).toBe(201);
      expect(created[index].body[field]).toBeNull();
    }
    expect(invalid.map((response) => response.status)).toEqual([400, 400, 400]);
  });

  it('CA-RF48-29 el día de corte y el de pago son independientes, y el de corte no cambia nada', async () => {
    const pairs = [
      [25, 10],
      [10, 25],
      [15, 15],
      [31, 1],
      [1, 31],
    ];
    for (const [cutoffDay, paymentDay] of pairs) {
      const created = await create({ cutoffDay, paymentDay });
      expect(created.status).toBe(201);
      expect(created.body).toMatchObject({ cutoffDay, paymentDay });
    }
    const { visa } = await seedBaseCard(e, { paymentDay: 20 });
    const read = async () => ({
      purchases: (await e.listPurchases(visa)).body,
      projection: (await e.projection(visa, 'month=2026-12')).body,
      card: await cardById(e, visa),
    });

    const before = await read();
    const setCutoff = await e.editCard(visa, { cutoffDay: 25 });
    const after = await read();
    const lateDate = await e.createPurchase(visa, e.basePurchase({ value: 80000, installments: 1, date: '2026-12-28', firstPayment: '2026-12' }));
    const afterNew = await read();

    expect(setCutoff.status).toBe(200);
    expect(after.purchases).toEqual(before.purchases);
    expect(after.projection).toEqual(before.projection);
    expect(after.card.totalDebt).toBe(before.card.totalDebt);
    expect(after.card.nextPayment).toEqual(before.card.nextPayment);
    expect(lateDate.status).toBe(201);
    expect(lateDate.body.firstPayment).toBe('2026-12');
    same(afterNew.card.totalDebt, before.card.totalDebt + 81726.83193074);
  });

  it('CA-RF48-30 las cifras calculadas y los campos del sistema no se aceptan en el cuerpo', async () => {
    const card = await createCardOk(e, { name: 'Visa' });
    const before = snapshot(e.cards);
    const forbidden: Array<[string, unknown]> = [
      ['totalDebt', 100],
      ['availableCredit', 100],
      ['nextPayment', { amount: 1, date: '2026-12-20' }],
      ['userId', '665f1c2e9b1d4a0012ab34ff'],
      ['id', '665f1c2e9b1d4a0012ab34ff'],
      ['createdAt', '2026-01-01T00:00:00.000Z'],
    ];

    for (const [field, value] of forbidden) {
      const created = await create({ [field]: value });
      const edit = await e.editCard(card.id, { [field]: value });

      for (const response of [created, edit]) {
        expect(response.status, field).toBe(400);
        expect(messageMentionsField(response.body, field), JSON.stringify(response.body)).toBe(true);
      }
    }
    expect(snapshot(e.cards)).toEqual(before);
  });

  it('CA-RF48-83 editar el cupo o el día de pago de la tarjeta de otro usuario responde 404 y no cambia el documento', async () => {
    const foreign = await e.seedCard({ name: 'Ajena', creditLimit: 1000, paymentDay: 7 }, OTHER_USER_ID);
    const before = JSON.stringify(saved(foreign));

    const limit = await e.editCard(foreign, { creditLimit: 5000000 });
    const paymentDay = await e.editCard(foreign, { paymentDay: 20 });

    for (const response of [limit, paymentDay]) {
      expect(response.status).toBe(404);
      expect(response.body).toEqual({ statusCode: 404, message: 'Tarjeta no encontrada', error: 'Not Found' });
    }
    expect(JSON.stringify(saved(foreign))).toBe(before);
  });

  it('CA-RF48-31 lo que ya era válido en PATCH sigue igual: un solo dato nuevo cuenta como un campo', async () => {
    const card = await createCardOk(e, { name: 'Visa' });
    await createCardOk(e, { name: 'Otra tarjeta existente' });

    const empty = await e.editCard(card.id, {});
    const unknown = await e.editCard(card.id, { foo: 1 });
    const duplicate = await e.editCard(card.id, { name: 'OTRA TARJETA EXISTENTE' });
    const onlyPaymentDay = await e.editCard(card.id, { paymentDay: 20 });

    expect([empty.status, unknown.status]).toEqual([400, 400]);
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.message).toBe('Ya existe una tarjeta con ese nombre');
    expect(onlyPaymentDay.status).toBe(200);
    expect(onlyPaymentDay.body.paymentDay).toBe(20);
    expect(withoutTimestamps(saved(card.id))).toMatchObject({ name: 'Visa', paymentDay: 20 });
  });
});
