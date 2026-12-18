import { EMPTY, expectIndicators, type Figures, useIndicatorsEnvironment } from '../../test/indicators/indicators-harness.js';

// Paquete 7.3.1 (RF-43, ADR-014, D1): qué cuenta como «egresos» del porcentaje comprometido: el dinero que salió de
// verdad (egresos ordinarios + pagos de tarjeta por la fecha del pago + abonos a deudas). Una compra con tarjeta no
// cuenta el día que se hace, ni sus cuotas; el pendiente por pagar del 7.1.3 tampoco. Casos CA-RF43-09 a 13.
describe('Indicadores: qué cuenta como egresos (integración)', () => {
  const e = useIndicatorsEnvironment();

  /** Las cifras de diciembre con el dinero recibido de 1.000.000 del caso base y los egresos indicados sobre 3.000.000. */
  const december = (expenses: number, committedPercentage: number, savedPercentage: number): Figures => ({
    period: '2026-12',
    ownIncome: 3000000,
    deductedContributions: 0,
    netOwnIncome: 3000000,
    borrowedMoney: 1000000,
    expenses,
    savings: 3000000 - expenses,
    committedPercentage,
    savedPercentage,
  });

  it('CA-RF43-09 una compra con tarjeta (1.000.000 en 12 cuotas) no cambia nada el día de la compra ni en los meses de sus cuotas', async () => {
    await e.seedBase();
    const card = await e.seedCard();
    await e.purchase(card, 1000000, '2026-12-10', 12);

    expectIndicators(await e.read('2026-12'), december(1200000, 40, 60));
    // Enero tiene una cuota de la compra, pero una cuota no es un pago: no hay egresos ni ingreso propio.
    expectIndicators(await e.read('2027-01'), { ...EMPTY, period: '2027-01' });
  });

  it('CA-RF43-10 un pago de tarjeta cuenta en el mes de su fecha y la compra nunca se suma además del pago', async () => {
    await e.seedBase();
    const card = await e.seedCard();
    await e.purchase(card, 1000000, '2026-12-10', 12);
    await e.cardPayment(card, 600000, '2026-12-20');
    await e.cardPayment(card, 100000, '2027-01-05');

    // 1.200.000 + 600.000, no 1.200.000 + 1.000.000 + 600.000.
    expectIndicators(await e.read('2026-12'), december(1800000, 60, 40));
    expectIndicators(await e.read('2027-01'), { ...EMPTY, period: '2027-01', expenses: 100000, savings: -100000 });
  });

  it('CA-RF43-11 un abono a una deuda cuenta como egreso y no devuelve el préstamo al ingreso propio ni lo quita del dinero recibido', async () => {
    const { debt } = (await e.seedBase())!;
    await e.debtPayment(debt.id, 300000, '2026-12-15');

    expectIndicators(await e.read('2026-12'), december(1500000, 50, 50));
  });

  it('CA-RF43-12 egresos ordinarios, pagos de tarjeta y abonos a deudas juntos: 2.100.000, 70 % y 30 %', async () => {
    const { debt } = (await e.seedBase())!;
    const card = await e.seedCard();
    await e.purchase(card, 1000000, '2026-12-10', 12);
    await e.cardPayment(card, 600000, '2026-12-20');
    await e.debtPayment(debt.id, 300000, '2026-12-15');

    expectIndicators(await e.read('2026-12'), december(2100000, 70, 30));
  });

  describe('el pendiente por pagar no se suma', () => {
    it('CA-RF43-13 una obligación fija sin pagar y el pago estimado de una tarjeta no cambian los egresos', async () => {
      await e.seedBase();
      const card = await e.seedCard();
      await e.purchase(card, 1200000, '2026-11-10', 12);
      const obligation = await e.send('post', '/fixed-obligations', {
        categoryId: e.food.id,
        period: '2026-12',
        description: 'Servicios',
        budgetedAmount: 500000,
      });
      expect(obligation.status, JSON.stringify(obligation.body)).toBe(201);

      // Lo dado: el mes tiene pendiente por pagar (la obligación y el pago estimado de la tarjeta).
      const pending = (await e.budgetSummary('2026-12')).body.pending;
      expect(pending.obligations).toBeCloseTo(500000, 2);
      expect(pending.cards).toBeGreaterThan(0);

      expectIndicators(await e.read('2026-12'), december(1200000, 40, 60));
    });

    it('CA-RF43-13 pagar la obligación con un egreso suma ese egreso real (1.700.000), no la obligación', async () => {
      await e.seedBase();
      const obligation = await e.send('post', '/fixed-obligations', {
        categoryId: e.food.id,
        period: '2026-12',
        description: 'Servicios',
        budgetedAmount: 500000,
      });

      const paid = await e.send('post', `/fixed-obligations/${obligation.body.id}/payment`, {
        expense: { amount: 500000, date: '2026-12-05', paymentMethod: 'CASH' },
      });
      expect(paid.status, JSON.stringify(paid.body)).toBe(201);

      const body = await e.read('2026-12');
      expectIndicators(body, december(1700000, 56.666667, 43.333333));
      expect(body.committedPercentage).toBeCloseTo(56.67, 2);
      // El pago de la obligación no mueve ni el ingreso propio ni el dinero recibido.
      expect(body.ownIncome).toBe(3000000);
      expect(body.borrowedMoney).toBe(1000000);
    });

    it('CA-RF43-13 pagar otra obligación con una compra de tarjeta no cambia los egresos: la compra no es un egreso del día', async () => {
      await e.seedBase();
      const card = await e.seedCard();
      const purchase = await e.purchase(card, 400000, '2026-12-06', 1);
      const obligation = await e.send('post', '/fixed-obligations', {
        categoryId: e.food.id,
        period: '2026-12',
        description: 'Mercado del mes',
        budgetedAmount: 400000,
      });

      const paid = await e.send('post', `/fixed-obligations/${obligation.body.id}/payment`, { purchaseId: purchase.id });
      expect(paid.status, JSON.stringify(paid.body)).toBe(201);

      expectIndicators(await e.read('2026-12'), december(1200000, 40, 60));
    });
  });
});
