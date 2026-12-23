import {
  NOW,
  V,
  cardById,
  debtOf,
  eighty,
  expectNext,
  listCards,
  same,
  seedBaseCard,
  seedFutura,
  seedOnlyCharges,
  seedZeroWith,
  payCard,
} from '../../test/cards/card-debt-scenario.js';
import { day, usePurchasesEnvironment } from '../../test/cards/purchases-harness.js';
import { CHARGES, PURCHASES, seedChargeOf, seedPurchaseOf } from '../../test/cards/projection-scenario.js';

// Paquetes 105 y 107 (RF-48): la deuda pendiente de cada tarjeta (`totalDebt` en `GET /cards`). Criterios CA-RF48-01 a 14
// (`criteria/08-card-debt.md`). Reloj: 2026-12-15 al mediodía UTC (mes de referencia 2026-12).
describe('GET /cards: la deuda pendiente de la tarjeta (totalDebt)', () => {
  const e = usePurchasesEnvironment();

  beforeEach(() => e.todayIs(NOW));

  it('CA-RF48-01 la compra de referencia del promotor: doce cuotas de 119802,13', async () => {
    const visa = await e.seedCard({ name: 'Visa', effectiveAnnualRate: 0.2921 });
    await seedPurchaseOf(e, visa, PURCHASES.A);

    const debt = await debtOf(e, visa);
    const projection = (await e.projection(visa, 'month=2026-12')).body;

    same(debt, V.twelveA);
    expect(debt / 12).toBeCloseTo(119802.13, 2);
    same(debt, projection.outstandingBalance + projection.installments);
  });

  it('CA-RF48-02 escenario base: todas las cuotas y los cargos fijos no son deuda, pero sí lo que se paga el mes', async () => {
    const { visa, charges } = await seedBaseCard(e, { paymentDay: 20 });

    const before = await cardById(e, visa);
    const activate = await e.editCharge(visa, charges.gym, { active: true });
    const after = await cardById(e, visa);

    same(before.totalDebt, V.base);
    expect(before.totalDebt).not.toBeCloseTo(2112798.94, 1);
    expectNext(before, '2026-12-20', V.nextDec);
    expect(activate.status).toBe(200);
    same(after.totalDebt, V.base);
    expectNext(after, '2026-12-20', 406270.05016469);
  });

  it('CA-RF48-03 coincide con la proyección del mes de referencia antes y después de cada pago', async () => {
    const { visa } = await seedBaseCard(e);
    const expectations = [V.base, V.paid300, 1766528.890201];
    const steps = [undefined, () => payCard(e, visa, 300000, '2026-12-05'), () => payCard(e, visa, 346270.05, '2026-12-06')];

    for (const [index, step] of steps.entries()) {
      await step?.();
      const debt = await debtOf(e, visa);
      const projection = (await e.projection(visa, 'month=2026-12')).body;
      const fromProjection =
        projection.outstandingBalance +
        Math.max(0, projection.installments - Math.max(0, projection.paid - projection.fixedCharges));

      same(debt, fromProjection);
      same(debt, expectations[index]);
    }
  });

  it('CA-RF48-04 una tarjeta sin compras ni cargos, o solo con un cargo inactivo, debe 0 (el número 0, no un error)', async () => {
    const empty = await e.seedCard({ name: 'Vacía' });
    const inactive = await e.seedCard({ name: 'Inactiva' });
    await seedChargeOf(e, inactive, CHARGES.gym);

    const response = await listCards(e);

    expect(response.status).toBe(200);
    for (const id of [empty, inactive]) {
      const card = response.body.items.find((item: { id: string }) => item.id === id);
      expect(card.totalDebt).toBe(0);
    }
  });

  it('CA-RF48-05 con una compra y solo cargos inactivos, cuentan solo las cuotas', async () => {
    const visa = await e.seedCard({ name: 'Visa', effectiveAnnualRate: 0.2921 });
    await seedPurchaseOf(e, visa, PURCHASES.A);
    await seedChargeOf(e, visa, CHARGES.gym);

    same(await debtOf(e, visa), V.twelveA);
  });

  it('CA-RF48-06 una tarjeta solo con cargos fijos debe 0, aunque el pago del mes sea 55000 y luego 0', async () => {
    const card = await seedOnlyCharges(e, { paymentDay: 20 });

    const before = await cardById(e, card);
    await payCard(e, card, 55000, '2026-12-10');
    const after = await cardById(e, card);

    expect(before.totalDebt).toBe(0);
    expectNext(before, '2026-12-20', 55000);
    expect(after.totalDebt).toBe(0);
    expectNext(after, '2026-12-20', 0);
  });

  it('CA-RF48-07 una compra cuyo primer pago no ha llegado cuenta completa; luego baja mes a mes', async () => {
    const futura = await seedFutura(e);
    const readAt = async (instant: string) => {
      e.todayIs(instant);
      return debtOf(e, futura);
    };

    same(await readAt('2026-12-15T12:00:00Z'), V.futura);
    same(await readAt('2027-02-15T12:00:00Z'), V.futura);
    same(await readAt('2027-03-15T12:00:00Z'), V.futuraTwo);
    expect(await readAt('2027-05-15T12:00:00Z')).toBe(0);
  });

  it('CA-RF48-08 una compra terminada no debe nada; el mes de su última cuota todavía sí', async () => {
    const card = await e.seedCard({ name: 'Vieja', effectiveAnnualRate: 0.2921 });
    await seedPurchaseOf(e, card, PURCHASES.E);
    const readAt = async (instant: string) => {
      e.todayIs(instant);
      return debtOf(e, card);
    };

    same(await readAt('2026-09-15T12:00:00Z'), V.eBoth);
    same(await readAt('2026-10-15T12:00:00Z'), V.eLast);
    expect(await readAt('2026-11-15T12:00:00Z')).toBe(0);
  });

  it('CA-RF48-09 las cuotas de meses pasados no se cuentan', async () => {
    const card = await e.seedCard({ name: 'Antigua', effectiveAnnualRate: 0.2921 });
    await seedPurchaseOf(e, card, { ...PURCHASES.A, firstPayment: '2026-06' });

    same(await debtOf(e, card), V.sixA);
  });

  it('CA-RF48-10 cada compra conserva su tasa y su bandera', async () => {
    const visa = await e.seedCard({ name: 'Visa', effectiveAnnualRate: 0.2921 });
    await seedPurchaseOf(e, visa, PURCHASES.A);
    const edit = await e.editCard(visa, { effectiveAnnualRate: 0.31 });
    await seedPurchaseOf(e, visa, PURCHASES.F);
    const debito = await e.seedCard({ name: 'Débito', effectiveAnnualRate: 0.2921, interestFreeSingleInstallment: true });
    await seedPurchaseOf(e, debito, eighty(1, true));
    await seedPurchaseOf(e, debito, eighty(2, true));

    const first = await listCards(e);
    const flag = await e.editCard(debito, { interestFreeSingleInstallment: false });
    const second = await listCards(e);
    const debtIn = (response: typeof first, id: string) =>
      response.body.items.find((item: { id: string }) => item.id === id).totalDebt;

    expect(edit.status).toBe(200);
    expect(flag.status).toBe(200);
    same(debtIn(first, visa), V.aAndF);
    same(debtIn(first, debito), V.debito);
    same(debtIn(second, debito), V.debito);
  });

  it('CA-RF48-11 un avance en efectivo es una compra: la deuda son las cuotas con interés, no lo recibido', async () => {
    const card = await e.seedCard({ name: 'Avance', effectiveAnnualRate: 0.2921 });
    const advance = await e.createCashAdvance(card, e.baseCashAdvance());

    const debt = await debtOf(e, card);

    expect(advance.status).toBe(201);
    same(debt, V.sixB);
  });

  it('CA-RF48-12 con tasa cero es el valor dividido entre las cuotas; el pago del mes baja la deuda', async () => {
    const zero = await seedZeroWith(e);

    const before = await debtOf(e, zero);
    await payCard(e, zero, 10000, '2026-12-02');
    const after = await debtOf(e, zero);

    same(before, 120000);
    same(after, 110000);
  });

  it('CA-RF48-13 el mes de referencia es el mes de hoy: la cuota de diciembre ya no está pendiente en enero', async () => {
    const { visa } = await seedBaseCard(e);
    e.todayIs('2027-01-15T12:00:00Z');

    same(await debtOf(e, visa), V.outstanding);
  });

  it('CA-RF48-14 el mes de hoy depende de X-Time-Zone', async () => {
    const { visa } = await seedBaseCard(e);
    e.todayIs('2027-01-01T03:00:00Z');

    const bogota = await cardById(e, visa, { zone: 'America/Bogota' });
    const utc = await cardById(e, visa);

    same(bogota.totalDebt, V.base);
    same(utc.totalDebt, V.outstanding);
  });

  it('CA-RF48-14 un pago del 2026-12-31 cuenta en diciembre aunque se lea desde una zona que ya está en enero', async () => {
    const { visa } = await seedBaseCard(e);
    await e.seedPaymentWith(visa, { amount: 100000, date: day('2026-12-31') });
    e.todayIs('2027-01-01T03:00:00Z');

    const bogota = await cardById(e, visa, { zone: 'America/Bogota' });
    const auckland = await cardById(e, visa, { zone: 'Pacific/Auckland' });
    const utc = await cardById(e, visa);

    // Bogotá todavía está en diciembre: los 100000 pagan los 55000 de cargos y 45000 de cuotas.
    same(bogota.totalDebt, V.base - 45000);
    // Auckland y UTC ya están en enero: el pago de diciembre no cuenta (la fecha del pago es la del calendario).
    same(auckland.totalDebt, V.outstanding);
    same(utc.totalDebt, V.outstanding);
  });
});
