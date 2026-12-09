import {
  near,
  usePurchasesEnvironment,
} from '../../test/cards/purchases-harness.js';
import {
  TOP_LEVEL_KEYS_WITH_PAYMENTS,
  ESTIMATED,
  seedBaseScenario,
  seedScenarioWithRealCashAdvance,
} from '../../test/cards/payments-scenario.js';

const MONTH_KEYS = [
  'fixedCharges',
  'installments',
  'month',
  'outstandingBalance',
  'total',
];

// Paquete 5.3.2 (RF-32): `GET /cards/:cardId/projection` agrega `paid` y `difference` al mes de referencia (D3).
describe('GET /tarjetas/:cardId/proyeccion: lo pagado y la diferencia (integración)', () => {
  const e = usePurchasesEnvironment();

  it('CA-RF32-29 la proyección muestra lo pagado y la diferencia, y coincide con la del POST', async () => {
    const { visa } = await seedBaseScenario(e);
    const payment = await e.createPayment(visa, e.basePayment());
    expect(payment.status).toBe(201);

    const { status, body } = await e.projection(visa, 'month=2026-12');

    expect(status).toBe(200);
    expect(body.paid).toBe(300000);
    near(body.difference, -46270.050165, 6);
    near(body.paid, payment.body.comparison.paid, 9);
    near(body.difference, payment.body.comparison.difference, 9);
    near(body.total, 346270.050165, 6);
    near(body.total, payment.body.comparison.estimated, 9);
  });

  it('CA-RF32-30 sin pagos, `paid` es 0 y la diferencia es el total completo', async () => {
    const { visa } = await seedBaseScenario(e);

    const december = await e.projection(visa, 'month=2026-12');
    const distant = await e.projection(visa, 'month=2099-12');

    expect(december.status).toBe(200);
    expect(december.body.paid).toBe(0);
    near(december.body.difference, -346270.050165, 6);
    expect(distant.status).toBe(200);
    expect(distant.body.paid).toBe(0);
    near(distant.body.difference, -ESTIMATED.dec2099, 6);
    for (const { body } of [december, distant]) {
      expect(typeof body.paid).toBe('number');
      expect(typeof body.difference).toBe('number');
    }
  });

  it('CA-RF32-31 solo cuentan los pagos del mes consultado', async () => {
    const { visa } = await seedBaseScenario(e);
    const payments: Array<[number, string]> = [
      [40000, '2026-11-30'],
      [100000, '2026-12-01'],
      [200000, '2026-12-31'],
      [50000, '2027-01-01'],
    ];
    for (const [value, date] of payments) {
      expect(
        (await e.createPayment(visa, e.basePayment({ value, date }))).status,
      ).toBe(201);
    }

    const november = await e.projection(visa, 'month=2026-11');
    const december = await e.projection(visa, 'month=2026-12');
    const january = await e.projection(visa, 'month=2027-01');

    expect(november.body.paid).toBe(40000);
    near(november.body.total, ESTIMATED.nov2026, 6);
    near(november.body.difference, -15000, 6);
    expect(december.body.paid).toBe(300000);
    near(december.body.difference, -46270.050165, 6);
    expect(january.body.paid).toBe(50000);
    near(january.body.total, 264543.218234, 6);
    near(january.body.difference, -214543.218234, 6);
  });

  it('CA-RF32-32 el dinero recibido de un avance y los pagos de otra tarjeta no cuentan como pagado', async () => {
    const { visa } = await seedScenarioWithRealCashAdvance(e);
    const debit = await e.seedCard({ name: 'Débito' });
    await e.seedPaymentWith(debit, { amount: 700000 });
    expect(
      e.transactions.docs.some(
        (t) => t.flowType === 'BORROWED_MONEY',
      ),
    ).toBe(true);

    const { status, body } = await e.projection(visa, 'month=2026-12');

    expect(status).toBe(200);
    expect(body.paid).toBe(0);
    near(body.difference, -346270.050165, 6);

    // El avance tiene fecha de noviembre: en diciembre lo descarta el mes, así que su exclusión se comprueba en el suyo.
    const november = await e.projection(visa, 'month=2026-11');

    expect(november.status).toBe(200);
    expect(november.body.paid).toBe(0);
    near(november.body.difference, -ESTIMATED.nov2026, 6);
  });

  it('CA-RF32-33 los pagos no cambian el total estimado, el saldo ni las filas de la proyección', async () => {
    const { visa } = await seedBaseScenario(e);
    const before = await e.projection(visa, 'month=2026-12');
    expect(before.status).toBe(200);

    const payment = await e.createPayment(visa, e.basePayment());
    expect(payment.status).toBe(201);
    const after = await e.projection(visa, 'month=2026-12');

    const {
      paid: _paid,
      difference: _difference,
      ...topLevel
    } = after.body;
    const { paid: _p, difference: _d, ...topLevelBefore } = before.body;
    expect(topLevel).toEqual(topLevelBefore);
    expect(after.body.projection).toEqual(before.body.projection);
    near(after.body.outstandingBalance, 1766528.890201, 6);
    for (const row of after.body.projection) {
      expect(Object.keys(row).sort()).toEqual(MONTH_KEYS);
    }
  });

  it('CA-RF32-34 la forma del nivel superior de la proyección crece con `paid` y `difference` (y con `details`, CA-RF31-18)', async () => {
    const { visa } = await seedBaseScenario(e);

    const { status, body } = await e.projection(visa, 'month=2026-12');

    expect(status).toBe(200);
    expect(Object.keys(body).sort()).toEqual(TOP_LEVEL_KEYS_WITH_PAYMENTS);
    expect(typeof body.paid).toBe('number');
    expect(typeof body.difference).toBe('number');
  });
});
