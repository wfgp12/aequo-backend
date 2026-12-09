import { randomUUID } from 'node:crypto';
import {
  MESSAGES,
  OTHER_USER_ID,
  error404,
  messageStartsWithField,
  messageMentionsField,
  usePurchasesEnvironment,
} from '../../test/cards/purchases-harness.js';
import {
  PAYMENT_KEYS,
  FORBIDDEN_PAYMENT_KEYS,
  stateOf,
  fullState,
  savedPayments,
  seedScenarioWithRealCashAdvance,
} from '../../test/cards/payments-scenario.js';

const ERROR_401 = {
  statusCode: 401,
  message: 'Sesión inválida o vencida',
  error: 'Unauthorized',
};
const NONEXISTENT = '665f1c2e9b1d4a0012ab34ee';

// Paquete 5.3.2 (RF-32): listar y eliminar los pagos de una tarjeta (D4).
describe('GET y DELETE /tarjetas/:cardId/pagos: listar y eliminar pagos (integración)', () => {
  const e = usePurchasesEnvironment();

  describe('Listar (GET /tarjetas/:cardId/pagos)', () => {
    it('CA-RF32-35 la lista de pagos: forma y orden (fecha descendente y, a igual fecha, el creado después primero)', async () => {
      const visa = await e.seedCard();
      const records: Array<[number, string, string]> = [
        [1000, '2026-11-30', '2026-12-15T12:00:00.000Z'],
        [2000, '2026-12-05', '2026-12-15T12:00:05.000Z'],
        [3000, '2026-12-05', '2026-12-15T12:00:10.000Z'],
      ];
      for (const [value, date, now] of records) {
        e.todayIs(now);
        expect(
          (await e.createPayment(visa, e.basePayment({ value, date }))).status,
        ).toBe(201);
      }

      const { status, body } = await e.listPayments(visa);

      expect(status).toBe(200);
      expect(Object.keys(body)).toEqual(['items']);
      expect(body.items.map((payment: { value: number }) => payment.value)).toEqual([
        3000, 2000, 1000,
      ]);
      for (const payment of body.items) {
        expect(Object.keys(payment).sort()).toEqual(PAYMENT_KEYS);
        expect(payment.cardId).toBe(visa);
        for (const forbidden of FORBIDDEN_PAYMENT_KEYS)
          expect(payment).not.toHaveProperty(forbidden);
      }
    });

    it('CA-RF32-36 solo los pagos de esa tarjeta', async () => {
      const visa = await e.seedCard();
      const debit = await e.seedCard({ name: 'Débito' });
      const visaOfB = await e.seedCard(
        { name: 'Visa' },
        OTHER_USER_ID,
      );
      const ownOne = await e.createPayment(visa, e.basePayment());
      expect(ownOne.status).toBe(201);
      await e.seedPaymentWith(debit);
      await e.seedPaymentWith(visaOfB, {}, OTHER_USER_ID);
      await e.seedTransaction({
        type: 'INCOME',
        amount: 500000,
        categoryId: null,
        paymentMethod: 'CASH',
        flowType: 'BORROWED_MONEY',
        cardId: visa,
      });
      await e.seedTransaction();
      await e.seedTransaction({
        categoryId: null,
        flowType: 'DEBT_PAYMENT',
        debtId: '665f1c2e9b1d4a0012ab3499',
      });

      const { status, body } = await e.listPayments(visa);

      expect(status).toBe(200);
      expect(body.items.map((payment: { id: string }) => payment.id)).toEqual([
        ownOne.body.id,
      ]);
    });

    it('CA-RF32-37 el filtro por mes deja solo los pagos de ese mes', async () => {
      const visa = await e.seedCard();
      for (const date of ['2026-11-30', '2026-12-05', '2027-01-01']) {
        expect((await e.createPayment(visa, e.basePayment({ date }))).status).toBe(
          201,
        );
      }

      const { status, body } = await e.listPayments(visa, 'month=2026-12');

      expect(status).toBe(200);
      expect(body.items.map((payment: { date: string }) => payment.date)).toEqual([
        '2026-12-05',
      ]);
    });

    it.each(['month=2026-13', 'month=2026-1', 'month=', 'month=2026-12&month=2027-01'])(
      'CA-RF32-37 la consulta «%s» responde 400 con un texto que empieza por mes',
      async (query) => {
        const visa = await e.seedCard();

        const { status, body } = await e.listPayments(visa, query);

        expect(status).toBe(400);
        expect(Array.isArray(body.message)).toBe(true);
        expect(messageStartsWithField(body, 'month')).toBe(true);
      },
    );

    it('CA-RF32-37 un parámetro no declarado responde 400', async () => {
      const visa = await e.seedCard();

      const { status, body } = await e.listPayments(visa, 'month=2026-12&foo=1');

      expect(status).toBe(400);
      expect(messageMentionsField(body, 'foo')).toBe(true);
    });

    it('CA-RF32-38 sin pagos: lista vacía', async () => {
      const visa = await e.seedCard();

      const { status, body } = await e.listPayments(visa);

      expect(status).toBe(200);
      expect(body).toEqual({ items: [] });
    });

    it('CA-RF32-39 la lista exige sesión y una tarjeta propia', async () => {
      const visa = await e.seedCard();
      const ofB = await e.seedCard({ name: 'Visa' }, OTHER_USER_ID);
      await e.seedPaymentWith(ofB, {}, OTHER_USER_ID);

      const foreign = await e.listPayments(ofB);
      const doesNotExist = await e.listPayments(NONEXISTENT);
      const malformed = await e.listPayments('no-es-un-id');
      const foreignWithInvalidMonth = await e.listPayments(ofB, 'month=2026-13');
      const withoutSession = await e.listPayments(visa, '', { token: null });

      for (const response of [foreign, doesNotExist]) {
        expect(response.status).toBe(404);
        expect(response.body).toEqual(error404(MESSAGES.cardNotFound));
      }
      expect(malformed.status).toBe(400);
      expect(messageStartsWithField(malformed.body, 'cardId')).toBe(true);
      expect(foreignWithInvalidMonth.status).toBe(400);
      expect(messageStartsWithField(foreignWithInvalidMonth.body, 'month')).toBe(true);
      expect(withoutSession.status).toBe(401);
      expect(withoutSession.body).toEqual(ERROR_401);
    });

    it('CA-RF32-40 listar no guarda nada ni usa la idempotencia', async () => {
      const visa = await e.seedCard();
      const createdOne = await e.createPayment(visa, e.basePayment(), {
        key: randomUUID(),
      });
      expect(createdOne.status).toBe(201);
      const before = fullState(e);
      const keysBefore = e.idempotencyKeys.docs.length;
      vi.stubEnv('IDEMPOTENCY_REQUIRED', 'true');

      const responses = [
        await e.listPayments(visa),
        await e.listPayments(visa, '', { key: randomUUID() }),
        await e.listPayments(visa, 'month=2026-12'),
      ];

      for (const response of responses) {
        expect(response.status).toBe(200);
        expect(response.headers['idempotent-replayed']).toBeUndefined();
        expect(response.body.items).toHaveLength(1);
      }
      expect(responses[1].body).toEqual(responses[0].body);
      expect(e.idempotencyKeys.docs).toHaveLength(keysBefore);
      expect(fullState(e)).toBe(before);
    });
  });

  describe('Eliminar (DELETE /tarjetas/:cardId/pagos/:id)', () => {
    it('CA-RF32-41 eliminar un pago elimina su transacción y solo la suya', async () => {
      const { visa } = await seedScenarioWithRealCashAdvance(e);
      const firstOne = await e.createPayment(visa, e.basePayment(), {
        key: randomUUID(),
      });
      const secondOne = await e.createPayment(visa, e.basePayment(), {
        key: randomUUID(),
      });
      expect(firstOne.status).toBe(201);
      expect(secondOne.status).toBe(201);
      const regular = await e.seedTransaction();
      const capture = (docs: Array<Record<string, any>>) => JSON.stringify(docs);
      const ofCashAdvance = () =>
        e.transactions.docs.filter(
          (t) => t.flowType === 'BORROWED_MONEY',
        );
      const theRegular = () =>
        e.transactions.docs.filter((t) => String(t._id) === regular);
      const beforeCashAdvance = capture(ofCashAdvance());
      const beforeRegular = capture(theRegular());
      expect((await e.projection(visa, 'month=2026-12')).body.paid).toBe(
        600000,
      );

      const deletedOne = await e.deletePayment(visa, firstOne.body.id);

      expect(deletedOne.status).toBe(204);
      expect(deletedOne.text).toBe('');
      expect(savedPayments(e).map((doc) => String(doc._id))).toEqual([
        secondOne.body.id,
      ]);
      expect(capture(ofCashAdvance())).toBe(beforeCashAdvance);
      expect(capture(theRegular())).toBe(beforeRegular);
      expect((await e.projection(visa, 'month=2026-12')).body.paid).toBe(
        300000,
      );

      const repeatedOne = await e.deletePayment(visa, firstOne.body.id);

      expect(repeatedOne.status).toBe(404);
      expect(repeatedOne.body).toEqual(error404(MESSAGES.paymentNotFound));
    });

    it('CA-RF32-42 solo se elimina un pago propio de esa tarjeta: 404 en los demás casos', async () => {
      const { visa } = await seedScenarioWithRealCashAdvance(e);
      const debit = await e.seedCard({ name: 'Débito' });
      const visaOfB = await e.seedCard(
        { name: 'Visa' },
        OTHER_USER_ID,
      );
      await e.seedPaymentWith(visa);
      const debitPayment = await e.seedPaymentWith(debit);
      const paymentOfB = await e.seedPaymentWith(visaOfB, {}, OTHER_USER_ID);
      const regular = await e.seedTransaction();
      const cashAdvanceTransaction = String(
        e.transactions.docs.find(
          (t) => t.flowType === 'BORROWED_MONEY',
        )?._id,
      );
      const before = stateOf(e.transactions);

      for (const id of [
        NONEXISTENT,
        paymentOfB,
        debitPayment,
        cashAdvanceTransaction,
        regular,
      ]) {
        const response = await e.deletePayment(visa, id);

        expect(response.status).toBe(404);
        expect(response.body).toEqual(error404(MESSAGES.paymentNotFound));
      }
      expect(stateOf(e.transactions)).toBe(before);
    });

    it('CA-RF32-43 tarjeta ajena, ids mal formados y sesión al eliminar', async () => {
      const visa = await e.seedCard();
      const visaOfB = await e.seedCard(
        { name: 'Visa' },
        OTHER_USER_ID,
      );
      const paymentOfB = await e.seedPaymentWith(visaOfB, {}, OTHER_USER_ID);
      const ownPayment = await e.seedPaymentWith(visa);

      const foreign = await e.deletePayment(visaOfB, paymentOfB);
      const nonexistentCard = await e.deletePayment(NONEXISTENT, paymentOfB);
      const malformedCard = await e.deletePayment('no-es-un-id', ownPayment);
      const malformedPayment = await e.deletePayment(visa, 'no-es-un-id');
      const withoutSession = await e.deletePayment(visa, ownPayment, { token: null });

      for (const response of [foreign, nonexistentCard]) {
        expect(response.status).toBe(404);
        expect(response.body).toEqual(error404(MESSAGES.cardNotFound));
      }
      expect(malformedCard.status).toBe(400);
      expect(messageStartsWithField(malformedCard.body, 'cardId')).toBe(true);
      expect(malformedPayment.status).toBe(400);
      expect(messageStartsWithField(malformedPayment.body, 'id')).toBe(true);
      expect(withoutSession.status).toBe(401);
      expect(withoutSession.body).toEqual(ERROR_401);
      expect(
        savedPayments(e)
          .map((doc) => String(doc._id))
          .sort(),
      ).toEqual([paymentOfB, ownPayment].sort());
    });
  });
});
