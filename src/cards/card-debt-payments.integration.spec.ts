import mongoose from 'mongoose';
import {
  NOW,
  V,
  debtOf,
  listCards,
  payCard,
  same,
  seedBaseCard,
  seedOnlyCharges,
  seedZeroWith,
} from '../../test/cards/card-debt-scenario.js';
import { OTHER_USER_ID, day, usePurchasesEnvironment } from '../../test/cards/purchases-harness.js';
import { seedChargeOf } from '../../test/cards/projection-scenario.js';

const ObjectId = mongoose.Types.ObjectId;

// Paquetes 105 y 107 (RF-48): cómo los pagos ya hechos bajan la deuda (D2). Criterios CA-RF48-15 a 21 y 78 a 80
// (`criteria/08-card-debt.md`). Reloj: 2026-12-15 al mediodía UTC.
describe('GET /cards: los pagos de tarjeta ya hechos y la deuda (totalDebt)', () => {
  const e = usePurchasesEnvironment();

  beforeEach(() => e.todayIs(NOW));

  it('CA-RF48-15 los pagos del mes se descuentan: primero cubren los cargos fijos y luego las cuotas', async () => {
    const { visa } = await seedBaseCard(e);

    await payCard(e, visa, 300000, '2026-12-05');
    const first = await debtOf(e, visa);
    await payCard(e, visa, 46270.05, '2026-12-20');
    const second = await debtOf(e, visa);

    same(first, V.paid300);
    same(second, V.paid34627005);
  });

  it('CA-RF48-16 pagar el estimado redondeado al centavo deja las cuotas futuras más el sobrante', async () => {
    const { visa } = await seedBaseCard(e);

    await payCard(e, visa, 346270.05, '2026-12-05');
    const debt = await debtOf(e, visa);
    const projection = (await e.projection(visa, 'month=2026-12')).body;

    same(debt, V.paid34627005);
    same(debt, projection.outstandingBalance + 0.00016469);
  });

  it('CA-RF48-17 un pago por encima del total del mes no baja las cuotas futuras', async () => {
    const { visa } = await seedBaseCard(e);

    await payCard(e, visa, 400000, '2026-12-05');

    same(await debtOf(e, visa), V.outstanding);
  });

  it('CA-RF48-18 la deuda nunca baja de lo que falta por venir ni es negativa (ni -0)', async () => {
    const { visa } = await seedBaseCard(e);
    const empty = await e.seedCard({ name: 'Vacía' });
    const onlyCharges = await seedOnlyCharges(e);
    await payCard(e, visa, 3000000, '2026-12-05');
    await payCard(e, empty, 50000, '2026-12-05');
    await payCard(e, onlyCharges, 55000, '2026-12-05');

    const response = await listCards(e);
    const debt = (id: string) => response.body.items.find((item: { id: string }) => item.id === id).totalDebt;

    same(debt(visa), V.outstanding);
    expect(debt(empty)).toBe(0);
    expect(debt(onlyCharges)).toBe(0);
  });

  it('CA-RF48-19 solo cuentan los pagos fechados en el mes de referencia, extremos del mes incluidos', async () => {
    const { visa } = await seedBaseCard(e);

    await payCard(e, visa, 100000, '2026-11-30');
    await payCard(e, visa, 100000, '2027-01-01');
    const outside = await debtOf(e, visa);
    await payCard(e, visa, 100000, '2026-12-01');
    await payCard(e, visa, 100000, '2026-12-31');
    const inside = await debtOf(e, visa);

    same(outside, V.base);
    same(inside, V.paid200);
  });

  it('CA-RF48-19 los pagos cuentan por su fecha de calendario, sin importar la zona del cliente', async () => {
    const outside = (await seedBaseCard(e, { name: 'Fuera' })).visa;
    const inside = (await seedBaseCard(e, { name: 'Dentro' })).visa;
    for (const date of ['2026-11-30', '2027-01-01']) await e.seedPaymentWith(outside, { amount: 100000, date: day(date) });
    for (const date of ['2026-12-01', '2026-12-31']) await e.seedPaymentWith(inside, { amount: 100000, date: day(date) });

    // Bogotá (UTC-5) y Auckland (UTC+13 en diciembre) ven hoy el 15 y el 16 de diciembre: el mismo mes.
    for (const zone of ['America/Bogota', 'Pacific/Auckland']) {
      same(await debtOf(e, outside, { zone }), V.base);
      same(await debtOf(e, inside, { zone }), V.paid200);
    }
  });

  it('CA-RF48-20 solo bajan la deuda los CARD_PAYMENT de esa tarjeta y de ese usuario', async () => {
    const { visa } = await seedBaseCard(e);
    const debit = await e.seedCard({ name: 'Débito' });
    const visaOfB = (await seedBaseCard(e, {}, OTHER_USER_ID)).visa;
    await e.seedPaymentWith(debit, { amount: 700000, date: day('2026-12-08') });
    await e.seedPaymentWith(visa, { type: 'INCOME', amount: 500000, date: day('2026-12-10'), flowType: 'BORROWED_MONEY' });
    await e.seedTransaction({ amount: 20000, date: day('2026-12-11') });
    await e.seedTransaction({ amount: 30000, date: day('2026-12-12'), flowType: 'DEBT_PAYMENT', debtId: new ObjectId() });
    await e.seedPaymentWith(visaOfB, { amount: 90000, date: day('2026-12-09') }, OTHER_USER_ID);
    await e.seedPaymentWith(visa, { amount: 300000, date: day('2026-12-05') });

    same(await debtOf(e, visa), V.paid300);
  });

  it('CA-RF48-21 se calcula al leer y refleja cada cambio, sin caché', async () => {
    const { visa, purchases, charges } = await seedBaseCard(e);
    same(await debtOf(e, visa), V.base);

    const payment = await payCard(e, visa, 300000, '2026-12-05');
    const afterPayment = await debtOf(e, visa);
    const removePayment = await e.deletePayment(visa, payment.id);
    const afterRemoving = await debtOf(e, visa);
    const deactivate = await e.editCharge(visa, charges.netflix, { active: false });
    const afterCharge = await debtOf(e, visa);
    const removePurchase = await e.deletePurchase(visa, purchases.C);
    const afterPurchase = await debtOf(e, visa);
    const editAdvance = await e.editPurchase(visa, purchases.B, { installments: 3 });
    const afterAdvance = await debtOf(e, visa);
    const projection = (await e.projection(visa, 'month=2026-12')).body;

    expect([removePayment.status, deactivate.status, removePurchase.status, editAdvance.status]).toEqual([204, 200, 204, 200]);
    same(afterPayment, V.paid300);
    same(afterRemoving, V.base);
    same(afterCharge, V.base);
    same(afterPurchase, V.withoutC);
    same(afterAdvance, V.withoutCBThree);
    same(afterAdvance, projection.outstandingBalance + projection.installments);
  });

  it('CA-RF48-78 cambiar de mes no cambia la deuda por sí solo', async () => {
    const paid = await seedZeroWith(e, { name: 'Cero pagada' });
    const unpaid = await seedZeroWith(e, { name: 'Cero sin pago' });
    for (const card of [paid, unpaid]) await seedChargeOf(e, card, { description: 'Cargo', value: 5000, active: true });
    await e.seedPaymentWith(paid, { amount: 15000, date: day('2026-12-20') });
    const readBoth = async (instant: string) => {
      e.todayIs(instant);
      return { paid: await debtOf(e, paid), unpaid: await debtOf(e, unpaid) };
    };

    const december = await readBoth('2026-12-31T12:00:00Z');
    const january = await readBoth('2027-01-01T12:00:00Z');

    same(december.paid, 110000);
    same(january.paid, 110000);
    same(december.unpaid, 120000);
    same(january.unpaid, 110000);
  });

  it('CA-RF48-79 un pago cuenta en el mes de su fecha, también el adelantado', async () => {
    const advance = (await seedBaseCard(e, { name: 'Visa adelanto' })).visa;
    const excess = (await seedBaseCard(e, { name: 'Visa exceso' })).visa;
    await e.seedPaymentWith(advance, { amount: 100000, date: day('2027-01-02') });
    await e.seedPaymentWith(excess, { amount: 500000, date: day('2026-12-20') });
    const readBoth = async (instant: string) => {
      e.todayIs(instant);
      return { advance: await debtOf(e, advance), excess: await debtOf(e, excess) };
    };

    const december = await readBoth('2026-12-15T12:00:00Z');
    const january = await readBoth('2027-01-15T12:00:00Z');

    same(december.advance, V.base);
    same(january.advance, 1721528.890201);
    same(december.excess, V.outstanding);
    same(january.excess, V.outstanding);
  });

  it('CA-RF48-80 los pagos cubren primero los cargos fijos', async () => {
    const results: number[] = [];
    for (const value of [40000, 55000, 55001]) {
      const { visa } = await seedBaseCard(e, { name: `Visa ${value}` });
      await e.seedPaymentWith(visa, { amount: value, date: day('2026-12-05') });
      results.push(await debtOf(e, visa));
    }

    same(results[0], V.base);
    same(results[1], V.base);
    same(results[2], 2057797.94036569);
  });
});
