import {
  OTHER_USER_ID,
  near,
  usePurchasesEnvironment,
} from '../../test/cards/purchases-harness.js';
import {
  CHARGES,
  PURCHASES,
  INSTALLMENT,
  BASE_INSTALLMENTS_SUM,
  BASE_TABLE,
  monthsOf,
  seedChargeOf,
  seedPurchaseOf,
  seedBaseScenario,
} from '../../test/cards/projection-scenario.js';

const MONTH = 'month=2026-12';

// Paquete 5.3.1 (RF-30, RF-31): lo que el servicio carga de la base (compras, avances y cargos de la tarjeta del usuario)
// y devuelve la API. La matriz completa del cálculo está en proyeccion-tarjeta.spec.ts (la función pura).
describe('GET /tarjetas/:cardId/proyeccion: cálculo con datos de la base (integración)', () => {
  const e = usePurchasesEnvironment();

  /** Una tarjeta «Visa» del usuario con las compras (y cargos) dados, sembrados directo en la base. */
  const cardWith = async (
    purchases: Array<(typeof PURCHASES)[keyof typeof PURCHASES]>,
    charges: Array<(typeof CHARGES)[keyof typeof CHARGES]> = [],
    name = 'Visa',
  ) => {
    const card = await e.seedCard({ name, effectiveAnnualRate: 0.2921 });
    for (const purchase of purchases) await seedPurchaseOf(e, card, purchase);
    for (const charge of charges) await seedChargeOf(e, card, charge);
    return card;
  };

  describe('RF-30: el total del mes', () => {
    it('CA-RF30-01 el total del mes de la compra de referencia de la hoja del promotor', async () => {
      const visa = await cardWith([PURCHASES.A]);

      const { status, body } = await e.projection(visa, MONTH);

      expect(status).toBe(200);
      expect(body.month).toBe('2026-12');
      near(body.installments, 119802.13, 2);
      expect(body.fixedCharges).toBe(0);
      near(body.total, 119802.13, 2);
    });

    it('CA-RF30-02 los montos llegan con precisión completa, sin redondear', async () => {
      const visa = await cardWith([PURCHASES.A]);

      const { body } = await e.projection(visa, MONTH);

      near(body.installments, 119802.1331718775, 6);
      near(body.total, 119802.1331718775, 6);
      for (const amount of [body.installments, body.total]) {
        expect(amount).not.toBe(119802.13);
        expect(amount).not.toBe(119802);
      }
    });

    it('CA-RF30-03 las cuotas de varias compras y avances se suman, con los cargos activos', async () => {
      const { visa } = await seedBaseScenario(e);

      const { status, body } = await e.projection(visa, MONTH);

      expect(status).toBe(200);
      near(body.installments, 291270.05016469);
      expect(body.fixedCharges).toBe(55000);
      near(body.total, 346270.05016469);
    });

    it('CA-RF30-04 cada compra usa su propia tasa: cambiar la de la tarjeta no recalcula las anteriores', async () => {
      const visa = await e.seedCard({ name: 'Visa', effectiveAnnualRate: 0.2921 });
      const a = await e.createPurchase(visa, e.basePurchase());
      const change = await e.editCard(visa, { effectiveAnnualRate: 0.31 });
      const f = await e.createPurchase(visa, e.basePurchase());
      expect(a.status).toBe(201);
      expect(change.status).toBe(200);
      expect(f.status).toBe(201);
      expect(f.body.appliedEffectiveAnnualRate).toBe(0.31);

      const { status, body } = await e.projection(visa, MONTH);

      expect(status).toBe(200);
      // A con 0,2921 (119802.13317188) más F con 0,31 (120662.17031426).
      near(body.installments, 240464.30348614);
    });

    it('CA-RF30-05 la bandera de una sola cuota sin interés es la de cada compra', async () => {
      const debit = await e.seedCard({
        name: 'Débito',
        effectiveAnnualRate: 0.2921,
        interestFreeSingleInstallment: true,
      });
      const visa = await e.seedCard({ name: 'Visa', effectiveAnnualRate: 0.2921 });
      const purchase = (installments: number) => e.basePurchase({ value: 80000, installments });
      for (const [card, installments] of [
        [debit, 1],
        [debit, 2],
        [visa, 1],
      ] as const) {
        expect((await e.createPurchase(card, purchase(installments))).status).toBe(201);
      }

      const fromDebit = await e.projection(debit, MONTH);
      const ofVisa = await e.projection(visa, MONTH);
      const change = await e.editCard(debit, {
        interestFreeSingleInstallment: false,
      });
      const fromDebitAfter = await e.projection(debit, MONTH);

      // 80000 de la cuota única, sin interés, más 41299.733493 de la de 2 cuotas: la bandera solo exime la cuota única.
      near(fromDebit.body.installments, 121299.733493);
      near(ofVisa.body.installments, 81726.831931);
      expect(change.status).toBe(200);
      near(fromDebitAfter.body.installments, 121299.733493);
    });

    it('CA-RF30-07 los cargos fijos activos suman, los inactivos no, y activar uno se refleja', async () => {
      const visa = await cardWith([PURCHASES.A], [CHARGES.netflix, CHARGES.insurance]);
      const gym = await seedChargeOf(e, visa, CHARGES.gym);

      const before = await e.projection(visa, MONTH);
      const activate = await e.editCharge(visa, gym, { active: true });
      const after = await e.projection(visa, MONTH);

      expect(before.body.fixedCharges).toBe(55000);
      near(before.body.total, 174802.13317188);
      expect(activate.status).toBe(200);
      expect(after.body.fixedCharges).toBe(115000);
    });

    it('CA-RF30-08 una tarjeta solo con cargos fijos', async () => {
      const visa = await cardWith([], [CHARGES.netflix, CHARGES.insurance]);

      const { status, body } = await e.projection(visa, MONTH);

      expect(status).toBe(200);
      expect(body.installments).toBe(0);
      expect(body.fixedCharges).toBe(55000);
      expect(body.total).toBe(55000);
      expect(body.outstandingBalance).toBe(0);
      expect(body.projection).toEqual([]);
    });

    it('CA-RF30-09 una tarjeta sin compras ni cargos activos: el total es cero y no es un error', async () => {
      const empty = await e.seedCard({ name: 'Vacía' });
      const onlyInactive = await cardWith([], [CHARGES.gym], 'Inactivos');

      for (const card of [empty, onlyInactive]) {
        const { status, body } = await e.projection(card, MONTH);

        expect(status).toBe(200);
        expect(body.installments).toBe(0);
        expect(body.fixedCharges).toBe(0);
        expect(body.total).toBe(0);
        expect(body.outstandingBalance).toBe(0);
        expect(body.projection).toEqual([]);
      }
    });

    it('CA-RF30-13 la vigencia la decide el mes del primer pago, no la fecha de la compra', async () => {
      const visa = await cardWith([
        { ...PURCHASES.A, date: '2026-12-31', firstPayment: '2027-01' },
        { ...PURCHASES.A, date: '2026-06-15', firstPayment: '2026-12' },
      ]);

      const december = await e.projection(visa, MONTH);
      const january = await e.projection(visa, 'month=2027-01');

      // Diciembre: solo la hecha en junio; enero: las dos.
      near(december.body.installments, 119802.133172);
      near(january.body.installments, 2 * 119802.133172);
    });

    it('CA-RF30-15 solo cuentan las compras y los cargos de esa tarjeta y de ese usuario', async () => {
      const visaOfA = await cardWith(
        [PURCHASES.A],
        [CHARGES.netflix, CHARGES.insurance],
      );
      const debit = await e.seedCard({ name: 'Débito' });
      await seedPurchaseOf(e, debit, PURCHASES.C);
      await seedChargeOf(e, debit, {
        description: 'Cuota de manejo',
        value: 20000,
        active: true,
      });
      const visaOfB = await e.seedCard(
        { name: 'Visa' },
        OTHER_USER_ID,
      );
      await seedPurchaseOf(e, visaOfB, PURCHASES.A, OTHER_USER_ID);
      await seedChargeOf(
        e,
        visaOfB,
        { description: 'Seguro', value: 9000, active: true },
        OTHER_USER_ID,
      );

      const ofA = await e.projection(visaOfA, MONTH);
      const ofB = await e.projection(visaOfB, MONTH, { token: e.otherToken });

      expect(ofA.status).toBe(200);
      near(ofA.body.installments, 119802.133172);
      expect(ofA.body.fixedCharges).toBe(55000);
      expect(ofB.status).toBe(200);
      near(ofB.body.installments, 119802.133172);
      expect(ofB.body.fixedCharges).toBe(9000);
    });

    it('CA-RF30-16 los pagos y el dinero recibido de la tarjeta no cambian el total estimado', async () => {
      const visa = await cardWith([PURCHASES.A]);
      const cashAdvance = await e.createCashAdvance(visa, e.baseCashAdvance());
      expect(cashAdvance.status).toBe(201);
      expect(
        e.transactions.docs.some(
          (t) => t.flowType === 'BORROWED_MONEY',
        ),
      ).toBe(true);
      const withoutPayment = await e.projection(visa, MONTH);

      await e.seedPayment(visa);
      const withPayment = await e.projection(visa, MONTH);

      expect(withoutPayment.status).toBe(200);
      near(withoutPayment.body.installments, INSTALLMENT.A + INSTALLMENT.B);
      expect(withPayment.status).toBe(200);
      expect(withPayment.body.installments).toBe(withoutPayment.body.installments);
      expect(withPayment.body.total).toBe(withoutPayment.body.total);
      expect(withPayment.body.outstandingBalance).toBe(withoutPayment.body.outstandingBalance);
    });

    it('CA-RF30-17 un cambio en las compras, avances o cargos se refleja en la siguiente consulta', async () => {
      const { visa, purchases, charges } = await seedBaseScenario(e);
      const before = await e.projection(visa, MONTH);
      near(before.body.total, 346270.05016469);

      const deactivate = await e.editCharge(visa, charges.netflix, {
        active: false,
      });
      const remove = await e.deletePurchase(visa, purchases.C);
      const edit = await e.editPurchase(visa, purchases.B, { installments: 3 });
      const after = await e.projection(visa, MONTH);

      expect(deactivate.status).toBe(200);
      expect(remove.status).toBe(204);
      expect(edit.status).toBe(200);
      expect(after.body.fixedCharges).toBe(15000);
      // A (119802.133172) más B a 3 cuotas con 0,2921 (173913.014933).
      near(after.body.installments, 293715.148105);
    });
  });

  describe('RF-31: la proyección y el saldo pendiente', () => {
    it('CA-RF31-01 la proyección de la compra de referencia', async () => {
      const visa = await cardWith([PURCHASES.A]);

      const { status, body } = await e.projection(visa, MONTH);

      expect(status).toBe(200);
      expect(body.projection.map((row: { month: string }) => row.month)).toEqual(
        monthsOf('2027-01', '2027-11'),
      );
      for (const row of body.projection) {
        near(row.installments, 119802.13, 2);
        expect(row.fixedCharges).toBe(0);
        expect(row.total).toBe(row.installments);
      }
    });

    it('CA-RF31-02 las cuotas de la proyección bajan cuando termina cada compra', async () => {
      const { visa } = await seedBaseScenario(e);

      const { body } = await e.projection(visa, MONTH);

      expect(body.projection).toHaveLength(11);
      BASE_TABLE.slice(1).forEach((expectedValue, index) => {
        const row = body.projection[index];
        expect(row.month).toBe(expectedValue.month);
        near(row.installments, expectedValue.installments);
        expect(row.fixedCharges).toBe(55000);
        near(row.total, expectedValue.total);
      });
    });

    it('CA-RF31-08 el saldo después del pago del mes es la suma de las cuotas de los meses siguientes', async () => {
      const { visa } = await seedBaseScenario(e);

      const { body } = await e.projection(visa, MONTH);

      near(body.outstandingBalance, 1766528.890201);
      const sum = body.projection.reduce(
        (cumulative: number, row: { installments: number }) => cumulative + row.installments,
        0,
      );
      near(body.outstandingBalance, sum);
      near(body.outstandingBalance, BASE_INSTALLMENTS_SUM - BASE_TABLE[0].installments);
    });

    it('CA-RF31-09 el saldo de cada mes de la proyección baja hasta cero', async () => {
      const { visa } = await seedBaseScenario(e);

      const { body } = await e.projection(visa, MONTH);

      BASE_TABLE.slice(1).forEach((expectedValue, index) => {
        near(body.projection[index].outstandingBalance, expectedValue.outstandingBalance);
      });
      let previous = body.outstandingBalance;
      for (const row of body.projection) {
        near(row.outstandingBalance, previous - row.installments);
        previous = row.outstandingBalance;
      }
      near(previous, 0);
    });

    it('CA-RF31-14 los meses son contiguos y los montos son coherentes', async () => {
      const { visa } = await seedBaseScenario(e);
      const onlyD = await cardWith(
        [PURCHASES.D],
        [CHARGES.netflix, CHARGES.insurance],
        'SoloD',
      );

      for (const card of [visa, onlyD]) {
        const { status, body } = await e.projection(card, MONTH);

        expect(status).toBe(200);
        const months = body.projection.map((row: { month: string }) => row.month);
        expect(months).toEqual(monthsOf('2027-01', months.at(-1)));
        for (const row of [body, ...body.projection]) {
          near(row.total, row.installments + row.fixedCharges);
          for (const amount of [
            row.installments,
            row.fixedCharges,
            row.total,
            row.outstandingBalance,
          ]) {
            expect(Number.isFinite(amount)).toBe(true);
            expect(amount).toBeGreaterThanOrEqual(0);
          }
        }
      }
    });

    it('CA-RF31-15 el mes siguiente de la proyección coincide con consultar ese mes', async () => {
      const { visa } = await seedBaseScenario(e);

      const december = await e.projection(visa, MONTH);
      const january = await e.projection(visa, 'month=2027-01');

      expect(december.status).toBe(200);
      expect(january.status).toBe(200);
      const [firstOne, ...rest] = december.body.projection;
      const { projection } = january.body;
      // Los montos se comparan con 6 decimales: dos formas de sumar los mismos números pueden diferir en el último bit.
      const areEqual = (actual: any, expectedValue: any) => {
        expect(actual.month).toBe(expectedValue.month);
        for (const field of ['installments', 'fixedCharges', 'total', 'outstandingBalance'])
          near(actual[field], expectedValue[field], 6);
      };
      expect(firstOne.month).toBe('2027-01');
      areEqual(january.body, firstOne);
      expect(projection).toHaveLength(rest.length);
      rest.forEach((row: unknown, index: number) => {
        areEqual(projection[index], row);
      });
    });
  });

});
