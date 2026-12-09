import { day, type Doc, MESSAGES, useDebtsEnvironment } from '../../test/debts/debts-harness.js';

// Refuerzo del 6.2.1 (Stryker de `deudas.service.ts`): fronteras exactas, el OR de «ya saldada», que las escrituras de
// `settled` solo toquen la deuda del abono y el orden de los empates.
describe('Abonos: refuerzo de fronteras, estado de la deuda y orden (integración)', () => {
  const e = useDebtsEnvironment();

  /** Una deuda sin interés con un préstamo de $500.000: saldo 500.000. */
  const debtWith = async (data: Doc = {}) => {
    const debtId = await e.seedDebt(data);
    await e.seedLoan(debtId);
    return debtId;
  };
  const saved = (debtId: string) => e.debts.docs.find((debt) => String(debt._id) === debtId) as Doc;

  describe('CA-RF37-29 fronteras exactas de la tolerancia de medio peso', () => {
    it('un abono que deja exactamente 0,5 responde 201 y la deuda sigue activa', async () => {
      const debtId = await debtWith();

      const { status, body } = await e.pay(debtId, e.basePayment({ amount: 499999.5 }));

      expect(status).toBe(201);
      expect(body.debt.balance).toBe(0.5);
      expect(body.debt.settled).toBe(false);
      expect(saved(debtId).settled).toBe(false);
    });

    // Cambio por propuesta A (2026-12-06): antes esperaba 409 DEBT_PAYMENT_EXCEEDS_BALANCE; −0,5 exacto ahora se acepta y salda.
    it('un abono que dejaría exactamente −0,5 responde 201 con saldo −0,5 y salda la deuda', async () => {
      const debtId = await debtWith();

      const { status, body } = await e.pay(debtId, e.basePayment({ amount: 500000.5 }));

      expect(status).toBe(201);
      expect(body.debt.balance).toBe(-0.5);
      expect(body.debt.settled).toBe(true);
      expect(saved(debtId).settled).toBe(true);
    });
  });

  describe('CA-RF37-30 «ya saldada» por el estado guardado o por el saldo', () => {
    it('una deuda marcada saldada con saldo pendiente de 500.000 no recibe abonos', async () => {
      const debtId = await debtWith({ settled: true });
      const before = e.snapshot();

      const { status, body } = await e.pay(debtId, e.basePayment({ amount: 100 }));

      expect(status).toBe(409);
      expect(body).toMatchObject({ statusCode: 409, message: MESSAGES.debtSettled });
      expect(e.snapshot()).toEqual(before);
    });

    it('una deuda no marcada saldada pero con saldo 0 no recibe abonos', async () => {
      const debtId = await debtWith();
      await e.seedPayment(debtId, undefined, { amount: 500000 });
      const before = e.snapshot();

      const { status, body } = await e.pay(debtId, e.basePayment({ amount: 100 }));

      expect(status).toBe(409);
      expect(body).toMatchObject({ statusCode: 409, message: MESSAGES.debtSettled });
      expect(e.snapshot()).toEqual(before);
    });
  });

  describe('CA-RF37-31 las escrituras de saldada solo tocan la deuda del abono', () => {
    /** «Primera» y «Segunda», ambas saldadas por un abono de 500000; devuelve el abono de la segunda. */
    const twoSettled = async () => {
      const first = await debtWith({ creditor: 'Primera', settled: true });
      await e.seedPayment(first, undefined, { amount: 500000 });
      const second = await debtWith({ creditor: 'Segunda', settled: true });
      const payment = await e.seedPayment(second, undefined, { amount: 500000 });
      return { first, second, payment };
    };

    it('un abono que salda la segunda deuda no marca la primera', async () => {
      const first = await debtWith({ creditor: 'Primera' });
      const second = await debtWith({ creditor: 'Segunda' });

      const { status } = await e.pay(second, e.basePayment({ amount: 500000 }));

      expect(status).toBe(201);
      expect(saved(second).settled).toBe(true);
      expect(saved(first).settled).toBe(false);
    });

    it('eliminar el abono que saldó la segunda deuda la reabre y no toca la primera', async () => {
      const { first, second, payment } = await twoSettled();

      const { status } = await e.deletePayment(second, payment);

      expect(status).toBe(204);
      expect(saved(second).settled).toBe(false);
      expect(saved(first).settled).toBe(true);
    });

    it('si falla el borrado del abono tras reabrir, la segunda deuda vuelve a saldada, el abono sigue y responde 500', async () => {
      const { first, second, payment } = await twoSettled();
      const before = e.snapshot();
      e.transactions.failWrites = true;

      const { status } = await e.deletePayment(second, payment);

      expect(status).toBe(500);
      expect(e.snapshot()).toEqual(before);
      expect(saved(second).settled).toBe(true);
      expect(saved(first).settled).toBe(true);
    });

    it('si falla el borrado de un abono que no reabría nada, responde 500 y la deuda no cambia', async () => {
      await debtWith({ creditor: 'Primera', settled: true });
      const second = await debtWith({ creditor: 'Segunda' });
      const payment = await e.seedPayment(second);
      const before = e.snapshot();
      e.transactions.failWrites = true;

      const { status } = await e.deletePayment(second, payment);

      expect(status).toBe(500);
      expect(e.snapshot()).toEqual(before);
      expect(saved(second).settled).toBe(false);
    });
  });

  describe('CA-RF38-12 orden de los empates en los listados', () => {
    const setCreation = (id: string, iso: string) => {
      (e.transactions.docs.find((t) => String(t._id) === id) as Doc).createdAt = new Date(iso);
    };

    /**
     * Tres movimientos de la misma fecha: `recent` se registró primero pero tiene la hora de registro más reciente;
     * `one` y `other` tienen exactamente la misma hora y `other` se guardó después (id mayor).
     */
    const ties = async (seed: () => Promise<string>) => {
      const recent = await seed();
      const one = await seed();
      const other = await seed();
      setCreation(recent, '2026-11-20T10:00:10.000Z');
      setCreation(one, '2026-11-20T10:00:00.000Z');
      setCreation(other, '2026-11-20T10:00:00.000Z');
      return [recent, other, one];
    };

    it('los abonos salen por hora de registro más reciente y, a igual hora, el de id mayor primero', async () => {
      const debtId = await debtWith();
      const expected = await ties(() =>
        e.seedPayment(debtId, undefined, { amount: 1000, date: day('2026-11-20'), description: 'Cuota' }),
      );

      const { status, body } = await e.listPayments(debtId);

      expect(status).toBe(200);
      expect(body.items.map((payment: Doc) => payment.id)).toEqual(expected);
    });

    it('los préstamos salen por hora de registro más reciente y, a igual hora, el de id mayor primero', async () => {
      const debtId = await e.seedDebt();
      const expected = await ties(() => e.seedLoan(debtId, { amount: 1000, date: day('2026-11-20') }));

      const { status, body } = await e.list();

      expect(status).toBe(200);
      expect(body.items[0].loans.map((loan: Doc) => loan.id)).toEqual(expected);
    });
  });
});
