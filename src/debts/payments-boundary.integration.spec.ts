import {
  type Doc,
  day,
  MESSAGES,
  useDebtsEnvironment,
} from '../../test/debts/debts-harness.js';

// Paquete 6.2.4 (RF-37): la frontera de medio peso con montos en centavos. El saldo se calcula en coma flotante y no
// puede decidir mal por el ruido de los decimales: dentro de una millonésima de peso, el saldo se trata como igual a la
// frontera (D1). Lo devuelto no se redondea. Las filas marcadas «ya pasa» son de no regresión; las «falla» son el fallo.
describe('Abonos: la frontera de medio peso con centavos (integración)', () => {
  const e = useDebtsEnvironment();

  beforeEach(() => e.setToday('2026-11-27T12:00:00Z'));

  /** Una deuda de «Juan Pérez» con un préstamo del 2026-11-10 (sin interés salvo que se indique). */
  const debtWith = async (loan: number, data: Doc = {}) => {
    const debtId = await e.seedDebt(data);
    await e.seedLoan(debtId, {
      amount: loan,
      date: day('2026-11-10'),
    });
    return debtId;
  };
  const saved = (debtId: string) =>
    e.debts.docs.find((debt) => String(debt._id) === debtId) as Doc;
  const payment = (amount: number) => e.basePayment({ amount, date: '2026-11-15' });
  /** Registra los abonos previos por la API (todos se aceptan) y devuelve la respuesta del último abono. */
  const payInOrder = async (debtId: string, amounts: number[]) => {
    let response!: Awaited<ReturnType<typeof e.pay>>;
    for (const amount of amounts)
      response = await e.pay(debtId, payment(amount));
    return response;
  };

  describe('CA-RF37-32 un saldo restante de exactamente 0,50 deja la deuda activa', () => {
    const FIXED_CASES = (interestValue: number) => ({
      interestType: 'FIXED_AMOUNT',
      interestValue,
    });

    it.each<[string, number, Doc, number[]]>([
      ['falla hoy: préstamo 0,70, abono 0,20', 0.7, {}, [0.2]],
      [
        'falla hoy: préstamo 22.294,26, abonos 3.505,40 y 18.788,36',
        22294.26,
        {},
        [3505.4, 18788.36],
      ],
      [
        'falla hoy: préstamo 15.290,13 con monto fijo 957,82, abono 16.247,45',
        15290.13,
        FIXED_CASES(957.82),
        [16247.45],
      ],
      ['ya pasa: préstamo 1.700,70, abono 1.700,20', 1700.7, {}, [1700.2]],
      [
        'ya pasa: préstamo 1.000.000,70, abono 1.000.000,20',
        1000000.7,
        {},
        [1000000.2],
      ],
      [
        'ya pasa (límite de D1): préstamo 999.999.999,70, abono 999.999.999,20',
        999999999.7,
        {},
        [999999999.2],
      ],
      [
        'ya pasa (límite de D1): préstamo 999.999.999,70, abonos 500.000.000,10 y 499.999.999,10',
        999999999.7,
        {},
        [500000000.1, 499999999.1],
      ],
    ])(
      'CA-RF37-32 %s: responde 201 con saldo 0,5 y la deuda sigue activa',
      async (_label, loan, interest, payments) => {
        const debtId = await debtWith(loan, interest);

        const { status, body } = await payInOrder(debtId, payments);

        expect(status).toBe(201);
        expect(body.debt.balance).toBeCloseTo(0.5, 6);
        expect(body.debt.settled).toBe(false);
        expect(saved(debtId).settled).toBe(false);
        const listing = await e.list();
        expect(listing.body.items[0].balance).toBeCloseTo(0.5, 6);
        expect(listing.body.totalOwed).toBeCloseTo(0.5, 6);
      },
    );
  });

  // Cambio por propuesta A (2026-12-06): con saldo resultante de exactamente −0,50 el abono se acepta y la deuda queda
  // saldada; solo un saldo menor que −0,50 se rechaza (CA-RF37-38).
  describe('CA-RF37-33 un abono que dejaría el saldo en −0,50 exacto se acepta y salda la deuda', () => {
    it.each<[string, number, Doc, number[]]>([
      ['ya pasa: préstamo 1,51, abono 2,01', 1.51, {}, [2.01]],
      [
        'ya pasa: préstamo 26.982,33 con monto fijo 655,52, abono 27.638,35',
        26982.33,
        { interestType: 'FIXED_AMOUNT', interestValue: 655.52 },
        [27638.35],
      ],
      [
        'ya pasa (límite de D1): préstamo 999.999.999,70, abonos 80.015.430,24 y 31.147.764,80 y luego 888.836.805,16',
        999999999.7,
        {},
        [80015430.24, 31147764.8, 888836805.16],
      ],
      ['falla hoy: préstamo 0,50, abono 1,00', 0.5, {}, [1]],
      ['falla hoy: préstamo 1.000,20, abono 1.000,70', 1000.2, {}, [1000.7]],
      [
        'falla hoy (límite de D1): préstamo 999.999.999,20, abono 999.999.999,70',
        999999999.2,
        {},
        [999999999.7],
      ],
      // Trampas: la coma flotante deja −0,5000000000000001 (o peor); basta redondear a millonésimas para decidir.
      ['falla hoy (ruido): préstamo 0,57, abono 1,07', 0.57, {}, [1.07]],
      ['falla hoy (ruido): préstamo 0,60, abono 1,10', 0.6, {}, [1.1]],
      ['falla hoy (ruido): préstamo 1.023,63, abono 1.024,13', 1023.63, {}, [1024.13]],
    ])(
      'CA-RF37-33 %s: responde 201 con saldo −0,5 y la deuda queda saldada',
      async (_label, loan, interest, payments) => {
        const debtId = await debtWith(loan, interest);
        const previous = payments.slice(0, -1);
        if (previous.length > 0)
          expect((await payInOrder(debtId, previous)).status).toBe(201);

        const { status, body } = await e.pay(
          debtId,
          payment(payments[payments.length - 1]),
        );

        expect(status).toBe(201);
        expect(body.debt.balance).toBeCloseTo(-0.5, 6);
        expect(body.debt.settled).toBe(true);
        expect(saved(debtId).settled).toBe(true);
        const list = await e.listPayments(debtId);
        expect(list.body.items).toHaveLength(payments.length);
      },
    );
  });

  describe('CA-RF37-38 un abono que dejaría el saldo por debajo de −0,50 se rechaza', () => {
    it.each<[string, number, number]>([
      ['préstamo 0,50, abono 1,01 (−0,51)', 0.5, 1.01],
      ['préstamo 1.000,20, abono 1.000,71 (−0,51)', 1000.2, 1000.71],
      ['préstamo 1.023,63, abono 1.024,14 (−0,51)', 1023.63, 1024.14],
      [
        'préstamo 999.999.999,20, abono 999.999.999,71 (−0,51, límite de D1)',
        999999999.2,
        999999999.71,
      ],
      ['préstamo 500.000, abono 500.001 (−1)', 500000, 500001],
    ])(
      'CA-RF37-38 ya pasa: %s responde 409 (el abono supera el saldo) y no guarda nada',
      async (_label, loan, amount) => {
        const debtId = await debtWith(loan);
        const before = e.snapshot();

        const { status, body } = await e.pay(debtId, payment(amount));

        expect(status).toBe(409);
        expect(body).toMatchObject({
          statusCode: 409,
          message: MESSAGES.paymentExceedsBalance,
        });
        expect(e.snapshot()).toEqual(before);
        expect(saved(debtId).settled).toBe(false);
      },
    );

    it('CA-RF37-38 falla hoy: tras saldar con −0,50, un abono de 0,01 responde 409 DEBT_SETTLED y no guarda nada', async () => {
      const debtId = await debtWith(0.5);
      expect((await e.pay(debtId, payment(1))).status).toBe(201);
      const before = e.snapshot();

      const { status, body } = await e.pay(debtId, payment(0.01));

      expect(status).toBe(409);
      expect(body).toMatchObject({
        statusCode: 409,
        message: MESSAGES.debtSettled,
      });
      expect(e.snapshot()).toEqual(before);
    });
  });

  // Ventana de decisión con Math.round sobre millonésimas, con valores que la API sí produce: la tasa admite 10
  // decimales (interés = 1000 × tasa tras un mes cumplido).
  describe('CA-RF37-39 el borde del redondeo a millonésimas, con interés por tasa', () => {
    it.each<[string, number, number, number, 201 | 409, boolean | null]>([
      ['falla hoy', 0.0004999996, 1001, -0.5000004, 201, true],
      ['ya pasa', 0.0004999994, 1001, -0.5000006, 409, null],
      ['falla hoy', 0.0004999996, 1000, 0.4999996, 201, false],
      ['ya pasa', 0.0004999994, 1000, 0.4999994, 201, true],
    ])(
      'CA-RF37-39 %s: tasa %s y abono %s (saldo %s) responde %s',
      async (_today, rate, amount, balance, expectedStatus, settled) => {
        const debtId = await e.seedDebt({
          interestType: 'RATE',
          interestValue: rate,
        });
        await e.seedLoan(debtId, {
          amount: 1000,
          date: day('2026-10-10'),
        });
        const before = e.snapshot();

        const { status, body } = await e.pay(debtId, payment(amount));

        expect(status).toBe(expectedStatus);
        if (expectedStatus === 409) {
          expect(body).toMatchObject({
            statusCode: 409,
            message: MESSAGES.paymentExceedsBalance,
          });
          expect(e.snapshot()).toEqual(before);
          return;
        }
        expect(body.debt.balance).toBeCloseTo(balance, 6);
        expect(body.debt.settled).toBe(settled);
        expect(saved(debtId).settled).toBe(settled);
      },
    );
  });

  describe('CA-RF37-40 GET /debts tras un abono que deja −0,50: saldada y sin sumar al total adeudado', () => {
    it('CA-RF37-40 falla hoy: la deuda sale saldada con saldo −0,5 y el totalOwed es 0', async () => {
      const debtId = await debtWith(0.5);
      expect((await e.pay(debtId, payment(1))).status).toBe(201);

      const listing = await e.list();

      expect(listing.status).toBe(200);
      expect(listing.body.items).toHaveLength(1);
      expect(listing.body.items[0].settled).toBe(true);
      expect(listing.body.items[0].balance).toBeCloseTo(-0.5, 6);
      expect(listing.body.totalOwed).toBe(0);
    });
  });

  describe('CA-RF37-41 eliminar el abono que dejó la deuda en −0,50 la reabre con saldo 0,50', () => {
    it('CA-RF37-41 (a) falla hoy: con el abono registrado por la API, responde 204 y la deuda se reabre con saldo 0,5', async () => {
      const debtId = await debtWith(0.5);
      const paid = await e.pay(debtId, payment(1));
      expect(paid.status).toBe(201);

      const { status } = await e.deletePayment(debtId, paid.body.payment.id);

      expect(status).toBe(204);
      expect(saved(debtId).settled).toBe(false);
      const listing = await e.list();
      expect(listing.body.items[0].settled).toBe(false);
      expect(listing.body.items[0].balance).toBeCloseTo(0.5, 6);
      expect(listing.body.totalOwed).toBeCloseTo(0.5, 6);
    });

    it('CA-RF37-41 (b) ya pasa: con el abono guardado así en la base, responde 204 y la deuda se reabre con saldo 0,5', async () => {
      const debtId = await debtWith(0.5, { settled: true });
      const paymentId = await e.seedPayment(debtId, undefined, {
        amount: 1,
        date: day('2026-11-15'),
      });

      const { status } = await e.deletePayment(debtId, paymentId);

      expect(status).toBe(204);
      expect(saved(debtId).settled).toBe(false);
      const listing = await e.list();
      expect(listing.body.items[0].balance).toBeCloseTo(0.5, 6);
      expect(listing.body.totalOwed).toBeCloseTo(0.5, 6);
    });
  });

  describe('CA-RF37-34 a cada lado de la frontera, con centavos', () => {
    it.each<[number, number, number, number, boolean | null]>([
      [0.69, 0.2, 0.49, 201, true],
      [0.71, 0.2, 0.51, 201, false],
      [0.5, 0.99, -0.49, 201, true],
      [0.5, 1.01, -0.51, 409, null],
    ])(
      'CA-RF37-34 préstamo %s y abono %s (saldo %s): responde %s',
      async (loan, amount, balance, expectedStatus, settled) => {
        const debtId = await debtWith(loan);
        const before = e.snapshot();

        const { status, body } = await e.pay(debtId, payment(amount));

        expect(status).toBe(expectedStatus);
        if (expectedStatus === 409) {
          expect(body).toMatchObject({ message: MESSAGES.paymentExceedsBalance });
          expect(e.snapshot()).toEqual(before);
          return;
        }
        expect(body.debt.balance).toBeCloseTo(balance, 6);
        expect(body.debt.settled).toBe(settled);
        expect(saved(debtId).settled).toBe(settled);
      },
    );
  });

  describe('CA-RF37-35 con saldo exactamente 0,50 la deuda no está «ya saldada»', () => {
    /** Préstamo 0,70 y abono 0,20 guardados en la base con `settled` `false`: saldo 0,50. */
    const withHalfPeso = async () => {
      const debtId = await debtWith(0.7);
      await e.seedPayment(debtId, undefined, {
        amount: 0.2,
        date: day('2026-11-15'),
      });
      return debtId;
    };

    it('CA-RF37-35 un abono de 0,10 a la deuda con saldo 0,50 responde 201 y la salda', async () => {
      const debtId = await withHalfPeso();

      const { status, body } = await e.pay(debtId, payment(0.1));

      expect(status).toBe(201);
      expect(body.debt.balance).toBeCloseTo(0.4, 6);
      expect(body.debt.settled).toBe(true);
      expect(saved(debtId).settled).toBe(true);
    });

    it('CA-RF37-35 un abono de 0,50 a la deuda con saldo 0,50 responde 201 con saldo 0 y la salda', async () => {
      const debtId = await withHalfPeso();

      const { status, body } = await e.pay(debtId, payment(0.5));

      expect(status).toBe(201);
      expect(body.debt.balance).toBeCloseTo(0, 6);
      expect(body.debt.settled).toBe(true);
      expect(saved(debtId).settled).toBe(true);
    });

    it('CA-RF37-35 con saldo 0,49 y la deuda sin marcar saldada, un abono de 0,10 responde 409 DEBT_SETTLED', async () => {
      const debtId = await debtWith(0.69);
      await e.seedPayment(debtId, undefined, {
        amount: 0.2,
        date: day('2026-11-15'),
      });
      const before = e.snapshot();

      const { status, body } = await e.pay(debtId, payment(0.1));

      expect(status).toBe(409);
      expect(body).toMatchObject({
        statusCode: 409,
        message: MESSAGES.debtSettled,
      });
      expect(e.snapshot()).toEqual(before);
    });
  });

  describe('CA-RF37-36 eliminar un abono: se reabre con 0,50 restantes, no con menos', () => {
    /** Préstamo y dos abonos guardados así con `settled` `true`; devuelve la deuda y los dos abonos. */
    const settled = async (
      loan: number,
      first: number,
      second: number,
    ) => {
      const debtId = await debtWith(loan, { settled: true });
      const a = await e.seedPayment(debtId, undefined, {
        amount: first,
        date: day('2026-11-15'),
      });
      const b = await e.seedPayment(debtId, undefined, {
        amount: second,
        date: day('2026-11-16'),
      });
      return { debtId, a, b };
    };

    it('CA-RF37-36 al eliminar el abono de 0,50 de una deuda de 0,70 con abonos de 0,20 y 0,50, responde 204 y se reabre con saldo 0,5', async () => {
      const { debtId, b } = await settled(0.7, 0.2, 0.5);

      const { status } = await e.deletePayment(debtId, b);

      expect(status).toBe(204);
      expect(saved(debtId).settled).toBe(false);
      const listing = await e.list();
      expect(listing.body.items[0].balance).toBeCloseTo(0.5, 6);
    });

    it('CA-RF37-36 al eliminar el abono de 0,20 de esa misma deuda (queda 0,20), responde 204 y sigue saldada', async () => {
      const { debtId, a } = await settled(0.7, 0.2, 0.5);

      const { status } = await e.deletePayment(debtId, a);

      expect(status).toBe(204);
      expect(saved(debtId).settled).toBe(true);
    });

    it('CA-RF37-36 al eliminar el abono de 0,49 de una deuda de 0,69 con abonos de 0,20 y 0,49 (queda 0,49), responde 204 y sigue saldada', async () => {
      const { debtId, b } = await settled(0.69, 0.2, 0.49);

      const { status } = await e.deletePayment(debtId, b);

      expect(status).toBe(204);
      expect(saved(debtId).settled).toBe(true);
    });
  });

  describe('CA-RF37-37 lo devuelto no se redondea', () => {
    it('CA-RF37-37 un saldo con más de 6 decimales se devuelve tal cual, en la respuesta del abono y en GET /debts', async () => {
      // Tasa mensual de 1,23456789 %: un mes cumplido sobre 1000 son 12,3456789 de interés.
      const debtId = await e.seedDebt({
        interestType: 'RATE',
        interestValue: 0.0123456789,
      });
      await e.seedLoan(debtId, {
        amount: 1000,
        date: day('2026-10-10'),
      });

      const { status, body } = await e.pay(
        debtId,
        e.basePayment({ amount: 1000, date: '2026-11-15' }),
      );
      const listing = await e.list();

      expect(status).toBe(201);
      expect(body.debt.settled).toBe(false);
      for (const debt of [body.debt, listing.body.items[0]]) {
        expect(debt.balance).toBeCloseTo(12.3456789, 9);
        expect(debt.interest).toBeCloseTo(12.3456789, 9);
        expect(debt.borrowed).toBe(1000);
        expect(debt.paid).toBe(1000);
      }
    });
  });
});
