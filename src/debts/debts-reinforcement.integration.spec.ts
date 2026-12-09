import { randomUUID } from 'node:crypto';
import {
  type Doc,
  MESSAGES,
  error409,
  useDebtsEnvironment,
} from '../../test/debts/debts-harness.js';
import {
  stopAt,
  waitUntil,
  launch,
} from '../../test/debts/cross-requests.js';

// Paquete 6.2.3 (refuerzo, Stryker de `deudas.service.ts`): el tipo de interés al sumar, la fila de escrituras con
// tres peticiones y el desempate de las deudas en el listado.
describe('Deudas: refuerzo del 6.2.3 (integración)', () => {
  const e = useDebtsEnvironment();

  const debtOf = (id: string) =>
    e.debts.docs.find((debt) => String(debt._id) === id) as Doc;

  /** Una deuda activa de A con «Juan Pérez», el interés dado y un préstamo; devuelve su id. */
  const debtWithLoan = async (interest: Doc) => {
    const debtId = await e.seedDebt(interest);
    await e.seedLoan(debtId);
    return debtId;
  };

  describe('RF-36: interés al sumar un préstamo', () => {
    const cases: Array<[string, Doc, Doc]> = [
      [
        'FIXED_AMOUNT 0,02 en una de RATE 0,02',
        { interestType: 'RATE', interestValue: 0.02 },
        { interestType: 'FIXED_AMOUNT', interestValue: 0.02 },
      ],
      [
        'RATE 1 en una de FIXED_AMOUNT 1',
        { interestType: 'FIXED_AMOUNT', interestValue: 1 },
        { interestType: 'RATE', interestValue: 1 },
      ],
    ];

    it.each(cases)(
      'CA-RF36-21 al sumar con el mismo valor y otro tipo (%s) responde 409 y no guarda nada',
      async (_label, saved, sent) => {
        const debtId = await debtWithLoan(saved);
        const before = e.snapshot();

        const { status, body } = await e.register(e.baseLoan(sent));

        expect(status).toBe(409);
        expect(body).toEqual(error409(MESSAGES.interestMismatch));
        expect(e.snapshot()).toEqual(before);
        expect(debtOf(debtId)).toMatchObject(saved);
      },
    );

    it.each(cases)(
      'CA-RF36-21 el mismo cuerpo (%s) a una persona sin deuda responde 201',
      async (_label, saved, sent) => {
        await debtWithLoan(saved);

        const { status, body } = await e.register(
          e.baseLoan({ creditor: 'Otra persona', ...sent }),
        );

        expect(status).toBe(201);
        expect(body.debtCreated).toBe(true);
        expect(body.debt).toMatchObject(sent);
      },
    );

    it('CA-RF36-22 solo interestType NO_INTEREST sobre una deuda sin intereses se suma a ella', async () => {
      const noInterest = { interestType: 'NO_INTEREST', interestValue: 0 };
      const debtId = await debtWithLoan(noInterest);

      const { status, body } = await e.register(
        e.baseLoan({ interestType: 'NO_INTEREST' }),
      );

      expect(status).toBe(201);
      expect(body.debtCreated).toBe(false);
      expect(body.debt).toMatchObject({ id: debtId, ...noInterest });
      expect(e.debts.docs).toHaveLength(1);
      expect(debtOf(debtId)).toMatchObject(noInterest);
      expect(
        e.transactions.docs.filter((t) => String(t.debtId) === debtId),
      ).toHaveLength(2);
    });
  });

  describe('RF-37: escrituras seguidas sobre la misma deuda', () => {
    it('CA-RF37-42 tres abonos seguidos se atienden de uno en uno: el tercero espera al segundo y se rechaza', async () => {
      const debtId = await debtWithLoan({});
      const pay = (amount: number) => () =>
        e.pay(debtId, e.basePayment({ amount }), { key: randomUUID() });
      // Se detienen la creación del primer abono y la siguiente (la del segundo, que ya leyó el saldo).
      const { stops, operations, releaseAll } = stopAt(
        e,
        { collection: e.transactions, operation: 'create' },
        [1, 2],
      );
      const [ofFirst, ofSecond] = stops;

      try {
        const first = await launch(e, pay(100000));
        await Promise.race([ofFirst.reached, first.response]);
        expect(
          ofFirst.happened,
          'el primer abono no se detuvo en su guardado',
        ).toBe(true);

        // El segundo llega mientras se atiende el primero y queda en la fila de la deuda.
        const second = await launch(e, pay(300000));
        await waitUntil(operations, () => second.finished);
        expect(second.finished).toBe(false);
        ofFirst.release();

        const firstResponse = await first.response;
        expect(firstResponse.status).toBe(201);
        expect(firstResponse.body.debt.balance).toBe(400000);

        // El primero ya respondió y el segundo está detenido en su guardado: entonces llega el tercero.
        await Promise.race([ofSecond.reached, second.response]);
        expect(
          ofSecond.happened && !second.finished,
          'el segundo abono no se detuvo en su guardado',
        ).toBe(true);
        const third = await launch(e, pay(300000));
        await waitUntil(operations, () => third.finished);
        expect(third.finished).toBe(false);
        ofSecond.release();

        const [secondResponse, thirdResponse] = await Promise.all([
          second.response,
          third.response,
        ]);
        expect(secondResponse.status).toBe(201);
        expect(secondResponse.body.debt.balance).toBe(100000);
        expect(thirdResponse.status).toBe(409);
        expect(thirdResponse.body).toEqual(
          error409(MESSAGES.paymentExceedsBalance),
        );
      } finally {
        releaseAll();
      }

      const payments = e.transactions.docs.filter(
        (t) => t.flowType === 'DEBT_PAYMENT',
      );
      expect(payments.map((t) => t.amount).sort()).toEqual([100000, 300000]);
      expect(debtOf(debtId).settled).toBe(false);
      const { body } = await e.list();
      expect(body.items[0]).toMatchObject({
        id: debtId,
        paid: 400000,
        balance: 100000,
        settled: false,
      });
    });
  });

  describe('RF-34: orden de las deudas', () => {
    it('CA-RF34-40 a igual acreedor y hora de registro, sale primero la deuda de id mayor', async () => {
      const active = await e.seedDebt({ creditor: 'Ana' });
      const settled = await e.seedDebt({ creditor: 'Ana', settled: true });
      const same = new Date('2026-11-01T10:00:00.000Z');
      debtOf(active).createdAt = same;
      debtOf(settled).createdAt = same;

      const { status, body } = await e.list();

      expect(status).toBe(200);
      expect(body.items.map((debt: Doc) => debt.id)).toEqual([
        settled,
        active,
      ]);
    });
  });
});
