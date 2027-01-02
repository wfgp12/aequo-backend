import mongoose from 'mongoose';
import {
  MESSAGES,
  OTHER_USER_ID,
  usePurchasesEnvironment,
} from '../../test/cards/purchases-harness.js';
import {
  about,
  baseOctober,
  cardSlice,
  paymentMethodsHelpers,
  slice,
} from '../../test/reports/payment-methods-scenario.js';

// Issue #132 (RF-18, RF-13, RF-14): `GET /reports/payment-methods`, distribución del gasto por medio de pago.
// Criterios en `criteria/14-payment-method-report.md`.
describe('GET /reports/payment-methods (integración)', () => {
  const environment = usePurchasesEnvironment();
  const {
    report,
    expense,
    income,
    purchase,
    debtPayment,
    seedBase,
    seedOtherEntries,
    readSpies,
  } = paymentMethodsHelpers(environment);

  const october = async (query = 'month=2026-10') => {
    const { status, body } = await report(query);
    expect(status).toBe(200);
    return body;
  };

  describe('RF-18 distribución del gasto', () => {
    it('CA-RF18-34 total y porcentaje por medio y por tarjeta', async () => {
      const cards = await seedBase();

      expect(await october()).toEqual({
        from: '2026-10-01',
        to: '2026-10-31',
        total: about(2_700_000),
        paymentMethods: baseOctober(cards),
      });
    });

    it('CA-RF18-35 cuentan egresos y abonos, no ingresos, préstamos, avances ni pagos de tarjeta', async () => {
      const visa = await environment.seedCard();
      await seedOtherEntries(visa);
      await expense('2026-10-25', 80_000, 'CASH');

      const body = await october();

      expect(body.total).toEqual(about(280_000));
      expect(body.paymentMethods).toEqual([
        slice('DEBIT', 200_000, (200_000 / 280_000) * 100),
        slice('CASH', 80_000, (80_000 / 280_000) * 100),
      ]);
    });

    it('CA-RF18-36 la compra cuenta por su valor completo en el mes de su fecha, no al pagarla', async () => {
      const visa = await environment.seedCard();
      await purchase(visa, '2026-10-10', 1_254_700);
      await environment.seedPaymentWith(visa, {
        date: new Date('2026-11-05T00:00:00.000Z'),
        amount: 119_802.13,
      });

      expect(await october()).toMatchObject({
        total: about(1_254_700),
        paymentMethods: [
          slice('CREDIT_CARD', 1_254_700, 100, [
            cardSlice(visa, 'Visa', 1_254_700, 100),
          ]),
        ],
      });
      expect(await october('month=2026-11')).toMatchObject({
        total: 0,
        paymentMethods: [],
      });
    });

    it('CA-RF18-37 el total es expenses más debtPayments más las compras del mes', async () => {
      await seedBase();

      const body = await october();
      const period = await environment.period('month=2026-10');
      const categories = await environment.categoriesReport('month=2026-10');

      expect(period.body.expenses).toEqual(about(745_300));
      expect(period.body.debtPayments).toEqual(about(200_000));
      expect(body.total).toEqual(
        about(period.body.expenses + period.body.debtPayments + 1_754_700),
      );
      expect(categories.body.total).toEqual(about(2_500_000));
      expect(body.total).toEqual(
        about(categories.body.total + period.body.debtPayments),
      );
      const sum = (items: { total: number }[]) =>
        items.reduce((total, item) => total + item.total, 0);
      expect(sum(body.paymentMethods)).toEqual(about(body.total));
      const card = body.paymentMethods.find(
        (entry: any) => entry.paymentMethod === 'CREDIT_CARD',
      );
      expect(sum(card.cards)).toEqual(about(card.total));
    });

    it('CA-RF18-38 varias compras de una tarjeta son una sola entrada y los cargos fijos no cuentan', async () => {
      const visa = await environment.seedCard();
      await purchase(visa, '2026-10-05', 40_000);
      await purchase(visa, '2026-10-20', 60_000);
      await environment.seedCharge(visa, undefined, {
        description: 'Cuota de manejo',
        value: 15_000,
      });

      const body = await october();

      expect(body.total).toEqual(about(100_000));
      expect(body.paymentMethods).toEqual([
        slice('CREDIT_CARD', 100_000, 100, [
          cardSlice(visa, 'Visa', 100_000, 100),
        ]),
      ]);
    });

    it('CA-RF18-39 solo aparecen los medios con gasto y cards solo va en la tarjeta', async () => {
      await expense('2026-10-05', 80_000, 'CASH');

      const body = await october();

      expect(body.paymentMethods).toStrictEqual([
        { paymentMethod: 'CASH', total: 80_000, percentage: 100 },
      ]);
    });

    it('CA-RF18-40 en empate el orden de los medios es fijo y el de las tarjetas por nombre', async () => {
      const visa = await environment.seedCard({ name: 'Visa' });
      const nu = await environment.seedCard({ name: 'Nu' });
      await purchase(visa, '2026-10-01', 50_000);
      await purchase(nu, '2026-10-02', 50_000);
      await expense('2026-10-03', 100_000, 'TRANSFER');
      await expense('2026-10-04', 100_000, 'CASH');
      await expense('2026-10-05', 100_000, 'DEBIT');

      const body = await october();

      expect(body.paymentMethods).toEqual([
        slice('CASH', 100_000, 25),
        slice('DEBIT', 100_000, 25),
        slice('TRANSFER', 100_000, 25),
        slice('CREDIT_CARD', 100_000, 25, [
          cardSlice(nu, 'Nu', 50_000, 12.5),
          cardSlice(visa, 'Visa', 50_000, 12.5),
        ]),
      ]);
    });

    it('CA-RF18-41 un periodo sin gasto responde total 0 y sin medios', async () => {
      const empty = {
        from: '2026-10-01',
        to: '2026-10-31',
        total: 0,
        paymentMethods: [],
      };
      expect(await october()).toStrictEqual(empty);

      await expense('2026-09-10', 40_000);
      await income('2026-10-10', 3_000_000);

      expect(await october()).toStrictEqual(empty);
    });

    it('CA-RF18-42 los importes conservan la precisión completa', async () => {
      await expense('2026-10-01', 100.1);
      await expense('2026-10-02', 200.2);

      expect((await october()).paymentMethods[0].total).toBeCloseTo(300.3, 9);
    });

    it('CA-RF18-42 los porcentajes no se redondean y suman 100', async () => {
      await expense('2026-10-01', 100_000, 'CASH');
      await expense('2026-10-02', 100_000, 'DEBIT');
      await expense('2026-10-03', 100_000, 'TRANSFER');

      const { paymentMethods } = await october();

      expect(paymentMethods).toHaveLength(3);
      for (const entry of paymentMethods)
        expect(entry.percentage).toBeCloseTo(100 / 3, 9);
    });

    it('CA-RF18-43 el nombre de la tarjeta es el actual', async () => {
      const visa = await environment.seedCard();
      await purchase(visa, '2026-10-10', 30_000);

      const renamed = await environment.editCard(visa, { name: 'Visa Oro' });

      expect(renamed.status).toBe(200);
      expect((await october()).paymentMethods[0].cards).toEqual([
        cardSlice(visa, 'Visa Oro', 30_000, 100),
      ]);
    });

    it('CA-RF18-44 una tarjeta con compras no se puede borrar y conserva su nombre', async () => {
      const visa = await environment.seedCard();
      await purchase(visa, '2026-10-10', 30_000);

      const removal = await environment.deleteCard(visa);

      expect(removal.status).toBe(409);
      expect(removal.body.message).toBe(MESSAGES.withPurchases);
      expect((await october()).paymentMethods[0].cards).toEqual([
        cardSlice(visa, 'Visa', 30_000, 100),
      ]);
    });

    it('CA-RF18-45 una compra cuya tarjeta no se encuentra va a «Sin tarjeta» sin mostrar datos ajenos', async () => {
      const foreign = await environment.seedCard(
        { name: 'Secreta' },
        OTHER_USER_ID,
      );
      await purchase(
        String(new mongoose.Types.ObjectId()),
        '2026-10-05',
        30_000,
      );
      await purchase(foreign, '2026-10-06', 20_000);
      await expense('2026-10-07', 50_000, 'CASH');

      const body = await october();

      expect(body.total).toEqual(about(100_000));
      expect(
        body.paymentMethods.find(
          (entry: any) => entry.paymentMethod === 'CREDIT_CARD',
        ),
      ).toEqual(
        slice('CREDIT_CARD', 50_000, 50, [
          cardSlice(null, 'Sin tarjeta', 50_000, 50),
        ]),
      );
      expect(JSON.stringify(body)).not.toContain('Secreta');
      expect(JSON.stringify(body)).not.toContain(foreign);
    });

    it('CA-RF18-46 solo cuenta lo del usuario de la sesión', async () => {
      const foreign = await environment.seedCard(
        { name: 'De B' },
        OTHER_USER_ID,
      );
      await expense('2026-10-05', 900_000, 'DEBIT', OTHER_USER_ID);
      await purchase(foreign, '2026-10-06', 800_000, OTHER_USER_ID);
      await debtPayment('2026-10-06', 700_000, 'TRANSFER', OTHER_USER_ID);
      await expense('2026-10-07', 50_000, 'CASH');

      const body = await october();

      expect(body.total).toEqual(about(50_000));
      expect(body.paymentMethods).toEqual([slice('CASH', 50_000, 100)]);
    });

    it('CA-RF18-47 los cambios se reflejan al consultar', async () => {
      const visa = await environment.seedCard();
      const cash = await expense('2026-10-05', 45_000, 'CASH');
      const bought = await purchase(visa, '2026-10-06', 5_000);

      const edit = await environment.editTransaction(cash, {
        paymentMethod: 'DEBIT',
      });
      expect(edit.status).toBe(200);
      expect((await october()).paymentMethods).toEqual([
        slice('DEBIT', 45_000, 90),
        slice('CREDIT_CARD', 5_000, 10, [cardSlice(visa, 'Visa', 5_000, 10)]),
      ]);

      const removal = await environment.deletePurchase(visa, bought);
      expect(removal.status).toBe(204);
      expect((await october()).paymentMethods).toEqual([
        slice('DEBIT', 45_000, 100),
      ]);
    });

    it('CA-RF18-48 la forma de la respuesta es estable', async () => {
      await seedBase();

      const body = await october();

      expect(Object.keys(body).sort()).toEqual([
        'from',
        'paymentMethods',
        'to',
        'total',
      ]);
      expect(typeof body.total).toBe('number');
      expect(
        body.paymentMethods.map((entry: any) => entry.paymentMethod),
      ).toEqual(['CREDIT_CARD', 'DEBIT', 'TRANSFER', 'CASH']);
      expect(body.paymentMethods[0].cards).toHaveLength(2);
      for (const entry of body.paymentMethods) {
        const isCard = entry.paymentMethod === 'CREDIT_CARD';
        expect(Object.keys(entry).sort()).toEqual(
          isCard
            ? ['cards', 'paymentMethod', 'percentage', 'total']
            : ['paymentMethod', 'percentage', 'total'],
        );
        expect(['CASH', 'CREDIT_CARD', 'DEBIT', 'TRANSFER']).toContain(
          entry.paymentMethod,
        );
        expect(typeof entry.total).toBe('number');
        expect(typeof entry.percentage).toBe('number');
        for (const card of entry.cards ?? []) {
          expect(Object.keys(card).sort()).toEqual([
            'cardId',
            'name',
            'percentage',
            'total',
          ]);
          expect(typeof card.total).toBe('number');
          expect(typeof card.percentage).toBe('number');
        }
      }
    });
  });

  describe('RF-13 y RF-14 periodo', () => {
    it('CA-RF13-14 sin parámetros usa el mes actual del usuario', async () => {
      const visa = await environment.seedCard();
      await expense('2026-10-20', 10_000);
      await purchase(visa, '2026-11-05', 20_000);
      environment.todayIs('2026-11-01T01:00:00.000Z');

      const bogota = await report('', { zone: 'America/Bogota' });
      const utc = await report('');

      expect([bogota.status, utc.status]).toEqual([200, 200]);
      expect(bogota.body).toMatchObject({
        from: '2026-10-01',
        to: '2026-10-31',
        total: 10_000,
      });
      expect(utc.body).toMatchObject({
        from: '2026-11-01',
        to: '2026-11-30',
        total: 20_000,
      });
    });

    it.each([
      ['month=2026-09', '2026-09-01', '2026-09-30', 6_000],
      ['from=2026-08-31&to=2026-09-01', '2026-08-31', '2026-09-01', 6_000],
      ['from=2026-09-01&to=2026-09-01', '2026-09-01', '2026-09-01', 3_000],
    ])(
      'CA-RF14-20 %s incluye los extremos del periodo',
      async (query, from, to, total) => {
        const visa = await environment.seedCard();
        for (const date of [
          '2026-08-31',
          '2026-09-01',
          '2026-09-30',
          '2026-10-01',
        ]) {
          await expense(date, 1_000);
          await debtPayment(date, 1_000);
          await purchase(visa, date, 1_000);
        }

        expect(await october(query)).toMatchObject({ from, to, total });
      },
    );

    it.each([
      ['from=2026-10-20&to=2026-10-10', undefined],
      ['month=2026-13', undefined],
      ['from=2026-02-30&to=2026-03-01', undefined],
      ['from=2026-10-01', undefined],
      ['to=2026-10-01', undefined],
      ['month=2026-10&from=2026-10-01', undefined],
      ['cardId=665f1c2e9b1d4a0012ab3a01', undefined],
      ['paymentMethod=CASH', undefined],
      ['month=2026-10', 'Marte/Olympus'],
    ])(
      'CA-RF14-21 %s (zona %s) responde el mismo 400 que el reporte por categoría, sin consultar',
      async (query, zone) => {
        const reference = await environment.categoriesReport(query, { zone });
        const reads = readSpies();

        const { status, body } = await report(query, { zone });

        expect(reference.status).toBe(400);
        expect(status).toBe(400);
        expect(body.message).toEqual(reference.body.message);
        for (const read of reads) expect(read).not.toHaveBeenCalled();
      },
    );

    it.each([null, 'no-es-un-token'])(
      'CA-RF14-22 sin sesión válida (%s) responde 401',
      async (token) => {
        const { status } = await report('month=2026-10', { token });

        expect(status).toBe(401);
      },
    );
  });
});
