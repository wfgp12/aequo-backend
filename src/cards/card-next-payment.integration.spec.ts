import {
  NOW,
  V,
  cardById,
  expectNext,
  listCards,
  payCard,
  same,
  seedBaseCard,
  seedFutura,
  seedOnlyCharges,
  seedZeroWith,
} from '../../test/cards/card-debt-scenario.js';
import { day, usePurchasesEnvironment } from '../../test/cards/purchases-harness.js';

// Paquetes 105 y 107 (RF-48): el cupo disponible (`availableCredit`) y el próximo pago (`nextPayment`) en `GET /cards`.
// Criterios CA-RF48-32 a 47 (`criteria/08-card-debt.md`). Reloj: 2026-12-15 al mediodía UTC.
describe('GET /cards: cupo disponible (availableCredit)', () => {
  const e = usePurchasesEnvironment();

  beforeEach(() => e.todayIs(NOW));

  it('CA-RF48-32 el cupo menos la deuda', async () => {
    const { visa } = await seedBaseCard(e, { creditLimit: 3000000 });

    const card = await cardById(e, visa);

    expect(card.creditLimit).toBe(3000000);
    same(card.availableCredit, 942201.05963431);
  });

  it('CA-RF48-33 puede ser negativo y no se recorta', async () => {
    const { visa } = await seedBaseCard(e, { creditLimit: 2000000 });

    same((await cardById(e, visa)).availableCredit, -57798.94036569);
  });

  it('CA-RF48-34 un cupo de cero es un cupo; sin cupo es null', async () => {
    const { visa } = await seedBaseCard(e, { creditLimit: 0 });
    const empty = await e.seedCard({ name: 'Vacía', creditLimit: 0 });
    const zero = await seedZeroWith(e);

    const response = await listCards(e);
    const byId = (id: string) => response.body.items.find((item: { id: string }) => item.id === id);

    same(byId(visa).availableCredit, -2057798.94036569);
    expect(byId(empty).availableCredit).toBe(0);
    expect(byId(zero).availableCredit).toBeNull();
    same(byId(zero).totalDebt, 120000);
  });

  it('CA-RF48-35 sigue a los pagos y a las ediciones del cupo', async () => {
    const { visa } = await seedBaseCard(e, { creditLimit: 3000000 });
    const withoutDebt = await e.seedCard({ name: 'Sin deuda', creditLimit: 750000 });

    await payCard(e, visa, 300000, '2026-12-05');
    const afterPayment = await cardById(e, visa);
    await e.editCard(visa, { creditLimit: 4000000 });
    const afterRaise = await cardById(e, visa);
    await e.editCard(visa, { creditLimit: null });
    const afterRemoving = await cardById(e, visa);
    const idle = await cardById(e, withoutDebt);

    same(afterPayment.availableCredit, 1187201.05963431);
    same(afterRaise.availableCredit, 2187201.05963431);
    expect(afterRemoving.availableCredit).toBeNull();
    expect(idle.availableCredit).toBe(750000);
  });
});

describe('GET /cards: próximo pago (nextPayment)', () => {
  const e = usePurchasesEnvironment();

  beforeEach(() => e.todayIs(NOW));

  it('CA-RF48-36 el pago del mes: fecha y monto (los cargos fijos entran en lo que se paga, no en la deuda)', async () => {
    const { visa } = await seedBaseCard(e, { paymentDay: 20 });

    const card = await cardById(e, visa);

    expectNext(card, '2026-12-20', V.nextDec);
    same(card.totalDebt, V.base);
  });

  it('CA-RF48-37 si hoy es el día de pago, la fecha es hoy', async () => {
    const { visa } = await seedBaseCard(e, { paymentDay: 15 });

    expectNext(await cardById(e, visa), '2026-12-15', V.nextDec);
  });

  it('CA-RF48-38 si el día ya pasó, es el mes siguiente (también cruzando el año)', async () => {
    const { visa } = await seedBaseCard(e, { paymentDay: 5 });

    expectNext(await cardById(e, visa), '2027-01-05', V.nextJan);
  });

  it('CA-RF48-39 el día se ajusta al último día de los meses cortos', async () => {
    const day31 = await seedOnlyCharges(e, { paymentDay: 31 });
    const day30 = await seedOnlyCharges(e, { name: 'Solo cargos 30', paymentDay: 30 });
    const rows: Array<[string, string]> = [
      ['2026-02-10', '2026-02-28'],
      ['2026-02-28', '2026-02-28'],
      ['2026-03-01', '2026-03-31'],
      ['2026-04-10', '2026-04-30'],
      ['2026-04-30', '2026-04-30'],
      ['2026-05-01', '2026-05-31'],
      ['2026-12-31', '2026-12-31'],
    ];

    for (const [today, date] of rows) {
      e.todayIs(`${today}T12:00:00Z`);
      expectNext(await cardById(e, day31), date, 55000);
    }
    e.todayIs('2028-02-10T12:00:00Z');
    expectNext(await cardById(e, day30), '2028-02-29', 55000);
  });

  it('CA-RF48-40 la fecha es la de hoy en la zona del cliente', async () => {
    const { visa } = await seedBaseCard(e, { paymentDay: 30 });
    e.todayIs('2026-12-01T03:00:00Z');

    expectNext(await cardById(e, visa, { zone: 'America/Bogota' }), '2026-11-30', 55000);
    expectNext(await cardById(e, visa), '2026-12-30', V.nextDec);
  });

  it('CA-RF48-40 un pago del 2026-11-30 baja el monto de noviembre (zona de Bogotá) y no el de diciembre (UTC)', async () => {
    const { visa } = await seedBaseCard(e, { paymentDay: 30 });
    await e.seedPaymentWith(visa, { amount: 20000, date: day('2026-11-30') });
    e.todayIs('2026-12-01T03:00:00Z');

    expectNext(await cardById(e, visa, { zone: 'America/Bogota' }), '2026-11-30', 35000);
    expectNext(await cardById(e, visa, { zone: 'Pacific/Auckland' }), '2026-12-30', V.nextDec);
    expectNext(await cardById(e, visa), '2026-12-30', V.nextDec);
  });

  it('CA-RF48-41 los pagos de ese mes se restan, con mínimo 0', async () => {
    const { visa } = await seedBaseCard(e, { paymentDay: 20 });

    await payCard(e, visa, 300000, '2026-12-05');
    const first = await cardById(e, visa);
    await payCard(e, visa, 46270.05, '2026-12-18');
    const second = await cardById(e, visa);
    await payCard(e, visa, 10, '2026-12-19');
    const third = await cardById(e, visa);

    expectNext(first, '2026-12-20', 46270.05016469);
    expectNext(second, '2026-12-20', 0.00016469);
    expectNext(third, '2026-12-20', 0);
    expect(third.nextPayment.amount).toBe(0);
  });

  it('CA-RF48-42 solo bajan el monto los pagos del mes de la fecha, también los fechados a futuro', async () => {
    const { visa } = await seedBaseCard(e, { paymentDay: 5 });

    await payCard(e, visa, 300000, '2026-12-05');
    const december = await cardById(e, visa);
    await payCard(e, visa, 100000, '2027-01-02');
    const january = await cardById(e, visa);

    expectNext(december, '2027-01-05', V.nextJan);
    expectNext(january, '2027-01-05', 164543.21823395);
  });

  it('CA-RF48-43 el monto es lo vigente ese mes, ni más', async () => {
    const { visa } = await seedBaseCard(e, { paymentDay: 5 });
    const futura10 = await seedFutura(e, { name: 'Futura 10', paymentDay: 10 });
    const futura5 = await seedFutura(e, { name: 'Futura 5', paymentDay: 5 });

    e.todayIs('2027-05-20T12:00:00Z');
    expectNext(await cardById(e, visa), '2027-06-05', V.nextJun27);
    e.todayIs('2027-01-15T12:00:00Z');
    expectNext(await cardById(e, futura10), '2027-02-10', 83478.2471679);
    e.todayIs(NOW);
    expectNext(await cardById(e, futura5), '2027-01-05', 0);
  });

  it('CA-RF48-44 sin día de pago no hay próximo pago', async () => {
    const withLimit = await seedBaseCard(e, { creditLimit: 3000000 });
    const withCutoff = await seedBaseCard(e, { name: 'Solo corte', cutoffDay: 25 });

    const limit = await cardById(e, withLimit.visa);
    const cutoff = await cardById(e, withCutoff.visa);

    expect(limit.nextPayment).toBeNull();
    expect(cutoff.nextPayment).toBeNull();
    same(limit.availableCredit, 942201.05963431);
    same(limit.totalDebt, V.base);
    same(cutoff.totalDebt, V.base);
  });

  it('CA-RF48-45 con día de pago y nada que pagar, el monto es 0 pero hay fecha', async () => {
    const empty = await e.seedCard({ name: 'Vacía', paymentDay: 10 });

    const card = await cardById(e, empty);

    expectNext(card, '2027-01-10', 0);
    expect(card.nextPayment.amount).toBe(0);
  });

  it('CA-RF48-46 coincide con la proyección y los pagos del mes de la fecha', async () => {
    const { visa } = await seedBaseCard(e, { paymentDay: 20 });
    const check = async () => {
      const card = await cardById(e, visa);
      expect(card.nextPayment, 'nextPayment no está en la respuesta').toBeTruthy();
      const month = card.nextPayment.date.slice(0, 7);
      const projection = (await e.projection(visa, `month=${month}`)).body;

      same(card.nextPayment.amount, Math.max(0, projection.total - projection.paid));
      same(card.nextPayment.amount, Math.max(0, -projection.difference));
    };

    await check();
    await payCard(e, visa, 300000, '2026-12-05');
    await check();
    await payCard(e, visa, 100000, '2026-12-05');
    await check();
    e.todayIs('2026-12-25T12:00:00Z');
    await check();
  });

  it('CA-RF48-47 nextPayment tiene exactamente amount (número) y date (texto YYYY-MM-DD)', async () => {
    const { visa } = await seedBaseCard(e, { paymentDay: 20 });

    const { nextPayment } = await cardById(e, visa);

    expect(nextPayment).toBeTruthy();
    expect(Object.keys(nextPayment).sort()).toEqual(['amount', 'date']);
    expect(typeof nextPayment.amount).toBe('number');
    expect(nextPayment.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
