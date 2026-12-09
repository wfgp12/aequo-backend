import { randomUUID } from 'node:crypto';
import {
  OTHER_USER_ID,
  near,
  usePurchasesEnvironment,
} from '../../test/cards/purchases-harness.js';
import {
  ITEM_KEYS,
  TOP_LEVEL_KEYS_WITH_DETAILS,
  FORBIDDEN_ITEM_KEYS,
  BASE_DETAILS,
  type DetailItem,
  assertDetails,
  assertDetailsUnordered,
  baseDetailsOf,
  elementOf,
} from '../../test/cards/details-scenario.js';
import { seedScenarioWithRealCashAdvance } from '../../test/cards/payments-scenario.js';
import {
  CHARGES,
  PURCHASES,
  INSTALLMENT,
  BASE_TABLE,
  type TestPurchase,
  monthsOf,
  seedChargeOf,
  seedPurchaseOf,
  seedBaseScenario,
} from '../../test/cards/projection-scenario.js';

const MONTH = 'month=2026-12';
const MONTH_KEYS = [
  'fixedCharges',
  'installments',
  'month',
  'outstandingBalance',
  'total',
];

// Paquete 5.3.6 (RF-31): `details` en el nivel superior de GET /tarjetas/:cardId/proyeccion, el detalle por compra
// de las cuotas vigentes en el mes de referencia. La matriz del cálculo está en detalle-cuotas.spec.ts (función pura).
describe('GET /tarjetas/:cardId/proyeccion: detalle por compra (integración)', () => {
  const e = usePurchasesEnvironment();

  /** «Visa» del usuario con las compras (y cargos) dados, sembrados en orden; devuelve la tarjeta y los ids de las compras. */
  const cardWith = async (
    purchases: TestPurchase[],
    charges: Array<(typeof CHARGES)[keyof typeof CHARGES]> = [],
    name = 'Visa',
  ) => {
    const card = await e.seedCard({ name, effectiveAnnualRate: 0.2921 });
    const ids: string[] = [];
    for (const purchase of purchases)
      ids.push(await seedPurchaseOf(e, card, purchase));
    for (const charge of charges) await seedChargeOf(e, card, charge);
    return { card, ids };
  };

  const detailsOf = async (card: string, query = MONTH) => {
    const { status, body } = await e.projection(card, query);
    expect(status).toBe(200);
    return body.details as DetailItem[];
  };

  const ofPurchase = (details: DetailItem[], id: string) =>
    details.find((element) => element.purchaseId === id) as DetailItem;

  describe('La forma', () => {
    it('CA-RF31-17 la forma de cada elemento del detalle', async () => {
      const { visa, purchases } = await seedBaseScenario(e);

      const details = await detailsOf(visa);

      expect(details).toHaveLength(3);
      const ids = Object.values(purchases);
      for (const element of details) {
        expect(Object.keys(element).sort()).toEqual(ITEM_KEYS);
        for (const field of ['description', 'purchaseId', 'type'])
          expect(typeof (element as unknown as Record<string, unknown>)[field]).toBe('string');
        for (const field of ['installmentNumber', 'totalInstallments', 'installment'])
          expect(typeof (element as unknown as Record<string, unknown>)[field]).toBe('number');
        expect(ids).toContain(element.purchaseId);
        for (const forbidden of FORBIDDEN_ITEM_KEYS)
          expect(element).not.toHaveProperty(forbidden);
      }
    });

    it('CA-RF31-18 el nivel superior pasa a diez claves y las filas de la proyección no cambian', async () => {
      const { visa } = await seedBaseScenario(e);

      const { status, body } = await e.projection(visa, MONTH);

      expect(status).toBe(200);
      expect(Object.keys(body).sort()).toEqual(TOP_LEVEL_KEYS_WITH_DETAILS);
      expect(body.projection).toHaveLength(11);
      for (const row of body.projection) {
        expect(Object.keys(row).sort()).toEqual(MONTH_KEYS);
        expect(row).not.toHaveProperty('details');
      }
    });
  });

  describe('El caso de referencia y la precisión', () => {
    it('CA-RF31-19 la compra de referencia de la hoja del promotor: cuota 1 de 12', async () => {
      const { card, ids } = await cardWith([PURCHASES.A]);

      const { status, body } = await e.projection(card, MONTH);

      expect(status).toBe(200);
      assertDetails(body.details, [elementOf('A', ids[0], 1)], 2);
      expect(body.details[0].installment).toBeCloseTo(119802.13, 2);
      near(body.details[0].installment, body.installments, 9);
    });

    it('CA-RF31-20 la cuota llega con precisión completa, sin redondear', async () => {
      const { card } = await cardWith([PURCHASES.A]);

      const [element] = await detailsOf(card);

      near(element.installment, 119802.1331718775, 6);
      expect(element.installment).not.toBe(119802.13);
      expect(element.installment).not.toBe(119802);
    });
  });

  describe('Qué compras aparecen y con qué cuota', () => {
    it('CA-RF31-21 el escenario base: una cuota por compra o avance, en el mes de referencia', async () => {
      const { visa, purchases } = await seedBaseScenario(e);

      const details = await detailsOf(visa);

      assertDetails(details, baseDetailsOf('2026-12', purchases));
      expect(details.map((element) => element.purchaseId)).toEqual([
        purchases.C,
        purchases.B,
        purchases.A,
      ]);
      expect(details[1].type).toBe('CASH_ADVANCE');
      expect(details[1].description).toBe('Avance en efectivo');
    });

    it('CA-RF31-22 el número de cuota avanza un mes a la vez, cruza el año y llega a la última', async () => {
      const { visa, purchases } = await seedBaseScenario(e);

      for (const month of Object.keys(BASE_DETAILS)) {
        assertDetails(
          await detailsOf(visa, `month=${month}`),
          baseDetailsOf(month, purchases),
        );
      }
    });

    it('CA-RF31-23 antes del primer pago y después del último no hay elementos', async () => {
      const { card } = await cardWith(
        [PURCHASES.A],
        [CHARGES.netflix, CHARGES.insurance],
      );

      const before = await e.projection(card, 'month=2026-11');
      const after = await e.projection(card, 'month=2027-12');

      for (const { status, body } of [before, after]) {
        expect(status).toBe(200);
        expect(body.details).toEqual([]);
        expect(body.installments).toBe(0);
        expect(body.fixedCharges).toBe(55000);
      }
      near(before.body.outstandingBalance, 12 * INSTALLMENT.A, 6);
      expect(after.body.outstandingBalance).toBe(0);
    });

    it('CA-RF31-25 cuenta el mes del primer pago, no la fecha de la compra', async () => {
      const { card, ids } = await cardWith([
        { ...PURCHASES.A, date: '2026-12-31', firstPayment: '2027-01' },
        { ...PURCHASES.A, date: '2026-06-15', firstPayment: '2026-12' },
      ]);

      const december = await detailsOf(card, 'month=2026-12');
      const january = await detailsOf(card, 'month=2027-01');

      assertDetails(december, [elementOf('A', ids[1], 1)]);
      assertDetails(january, [elementOf('A', ids[0], 1), elementOf('A', ids[1], 2)]);
    });

    it('CA-RF31-26 una sola cuota y la bandera interestFreeSingleInstallment son las de cada compra', async () => {
      const debit = await e.seedCard({
        name: 'Débito',
        effectiveAnnualRate: 0.2921,
        interestFreeSingleInstallment: true,
      });
      const visa = await e.seedCard({ name: 'Visa', effectiveAnnualRate: 0.2921 });
      const create = async (card: string, installments: number) => {
        const response = await e.createPurchase(
          card,
          e.basePurchase({ value: 80000, installments }),
        );
        expect(response.status).toBe(201);
        return response.body.id as string;
      };
      const singleInstallment = await create(debit, 1);
      const ofTwoInstallments = await create(debit, 2);
      const ofVisa = await create(visa, 1);

      const inDebit = await detailsOf(debit);
      const inVisa = await detailsOf(visa);
      const change = await e.editCard(debit, { interestFreeSingleInstallment: false });
      const inDebitAfter = await detailsOf(debit);

      expect(ofPurchase(inDebit, singleInstallment)).toMatchObject({
        installmentNumber: 1,
        totalInstallments: 1,
        installment: 80000,
      });
      expect(ofPurchase(inDebit, ofTwoInstallments)).toMatchObject({
        installmentNumber: 1,
        totalInstallments: 2,
      });
      near(ofPurchase(inDebit, ofTwoInstallments).installment, 41299.73349318, 6);
      expect(ofPurchase(inVisa, ofVisa)).toMatchObject({ installmentNumber: 1, totalInstallments: 1 });
      near(ofPurchase(inVisa, ofVisa).installment, 81726.83193074, 6);
      expect(change.status).toBe(200);
      expect(ofPurchase(inDebitAfter, singleInstallment).installment).toBe(80000);
      near(ofPurchase(inDebitAfter, ofTwoInstallments).installment, 41299.73349318, 6);
    });

    it('CA-RF31-28 cada compra muestra su propia tasa: cambiar la de la tarjeta no recalcula las anteriores', async () => {
      const visa = await e.seedCard({ name: 'Visa', effectiveAnnualRate: 0.2921 });
      const a = await e.createPurchase(visa, e.basePurchase());
      const change = await e.editCard(visa, { effectiveAnnualRate: 0.31 });
      const f = await e.createPurchase(visa, e.basePurchase());
      expect(a.status).toBe(201);
      expect(change.status).toBe(200);
      expect(f.status).toBe(201);

      const { status, body } = await e.projection(visa, MONTH);
      const otherRate = await e.editCard(visa, { effectiveAnnualRate: 0.4 });
      const after = await detailsOf(visa);

      expect(status).toBe(200);
      expect(otherRate.status).toBe(200);
      // F (0,31) se creó después: va primero.
      // (Creadas por la API: la descripción es la de `basePurchase`, «Televisor».)
      assertDetails(body.details, [
        { ...elementOf('F', f.body.id, 1), description: 'Televisor' },
        { ...elementOf('A', a.body.id, 1), description: 'Televisor' },
      ]);
      assertDetails(after, body.details);
      near(body.details[0].installment + body.details[1].installment, body.installments, 6);
      near(body.installments, 240464.30348614, 6);
    });

    it('CA-RF31-29 dos compras idénticas son dos elementos', async () => {
      const visa = await e.seedCard({ name: 'Visa', effectiveAnnualRate: 0.2921 });
      const first = await e.createPurchase(visa, e.basePurchase(), { key: randomUUID() });
      const second = await e.createPurchase(visa, e.basePurchase(), { key: randomUUID() });
      expect(first.status).toBe(201);
      expect(second.status).toBe(201);

      const { body } = await e.projection(visa, MONTH);

      expect(body.details).toHaveLength(2);
      expect(body.details[0].purchaseId).not.toBe(body.details[1].purchaseId);
      expect(
        body.details.map((element: DetailItem) => element.purchaseId).sort(),
      ).toEqual([first.body.id, second.body.id].sort());
      expect(body.details[0].installment).toBe(body.details[1].installment);
      near(body.details[0].installment + body.details[1].installment, body.installments, 6);
    });

    it('CA-RF31-30 los cargos fijos no aparecen en el detalle', async () => {
      const { visa } = await seedBaseScenario(e);
      const { card: onlyCharges } = await cardWith(
        [],
        [CHARGES.netflix, CHARGES.insurance],
        'Solo cargos',
      );

      const withPurchases = await e.projection(visa, MONTH);
      const withoutPurchases = await e.projection(onlyCharges, MONTH);

      expect(withPurchases.body.details).toHaveLength(3);
      expect(withPurchases.body.fixedCharges).toBe(55000);
      const descriptions = withPurchases.body.details.map(
        (element: DetailItem) => element.description,
      );
      for (const charge of ['Netflix', 'Seguro', 'Gimnasio'])
        expect(descriptions).not.toContain(charge);
      expect(withoutPurchases.status).toBe(200);
      expect(withoutPurchases.body.details).toEqual([]);
      expect(withoutPurchases.body.fixedCharges).toBe(55000);
    });

    it('CA-RF31-31 una tarjeta sin compras tiene el detalle vacío', async () => {
      const empty = await e.seedCard({ name: 'Vacía' });

      const { status, body } = await e.projection(empty, MONTH);

      expect(status).toBe(200);
      expect(body.details).toEqual([]);
      expect(body.installments).toBe(0);
      expect(body.total).toBe(0);
      expect(body.outstandingBalance).toBe(0);
      expect(body.projection).toEqual([]);
    });

    it('CA-RF31-32 solo cuentan las compras de esa tarjeta y de ese usuario', async () => {
      const visaOfA = await e.seedCard({ name: 'Visa' });
      const idOfA = await seedPurchaseOf(e, visaOfA, PURCHASES.A);
      const debit = await e.seedCard({ name: 'Débito' });
      await seedPurchaseOf(e, debit, PURCHASES.C);
      const visaOfB = await e.seedCard({ name: 'Visa' }, OTHER_USER_ID);
      const idOfB = await seedPurchaseOf(e, visaOfB, PURCHASES.A, OTHER_USER_ID);

      const ofA = await e.projection(visaOfA, MONTH);
      const ofB = await e.projection(visaOfB, MONTH, { token: e.otherToken });

      expect(ofA.status).toBe(200);
      assertDetails(ofA.body.details, [elementOf('A', idOfA, 1)]);
      expect(ofB.status).toBe(200);
      assertDetails(ofB.body.details, [elementOf('A', idOfB, 1)]);
      expect(idOfA).not.toBe(idOfB);
    });
  });

  describe('El orden y el texto', () => {
    it('CA-RF31-33 las más recientes primero, en el mismo orden que el listado de compras', async () => {
      const { visa, purchases } = await seedBaseScenario(e);
      const { card: other, ids } = await cardWith(
        [
          { ...PURCHASES.A, date: '2026-11-10' },
          { ...PURCHASES.B, date: '2026-11-25' },
          { ...PURCHASES.C, date: '2026-10-01' },
        ],
        [],
        'Otra',
      );

      const sameDate = await detailsOf(visa);
      const differentDates = await detailsOf(other);
      const listing = async (card: string) =>
        (await e.listPurchases(card)).body.items.map(
          (purchase: { id: string }) => purchase.id,
        );

      const idsOf = (details: DetailItem[]) =>
        details.map((element) => element.purchaseId);
      expect(idsOf(sameDate)).toEqual([purchases.C, purchases.B, purchases.A]);
      expect(idsOf(differentDates)).toEqual([ids[1], ids[0], ids[2]]);
      expect(idsOf(sameDate)).toEqual(await listing(visa));
      expect(idsOf(differentDates)).toEqual(await listing(other));
      expect(idsOf(await detailsOf(other))).toEqual(idsOf(differentDates));
    });

    it('CA-RF31-35 la descripción y el tipo son los de la compra', async () => {
      const visa = await e.seedCard({ name: 'Visa', effectiveAnnualRate: 0.2921 });
      const tooLong = 'a'.repeat(200);
      const create = async (
        method: 'createPurchase' | 'createCashAdvance',
        payload: Record<string, unknown>,
      ) => {
        const response = await e[method](visa, payload);
        expect(response.status).toBe(201);
        return response.body.id as string;
      };
      const trimmed = await create(
        'createPurchase',
        e.basePurchase({ description: '  Televisor 55  ' }),
      );
      const of200 = await create('createPurchase', e.basePurchase({ description: tooLong }));
      const withoutDescription = await create('createCashAdvance', e.baseCashAdvance());
      const withDescription = await create(
        'createCashAdvance',
        e.baseCashAdvance({ description: 'Para el arriendo' }),
      );

      const details = await detailsOf(visa);

      expect(details).toHaveLength(4);
      expect(ofPurchase(details, trimmed)).toMatchObject({
        description: 'Televisor 55',
        type: 'PURCHASE',
      });
      expect(ofPurchase(details, of200)).toMatchObject({ description: tooLong, type: 'PURCHASE' });
      expect(ofPurchase(details, withoutDescription)).toMatchObject({
        description: 'Avance en efectivo',
        type: 'CASH_ADVANCE',
      });
      expect(ofPurchase(details, withDescription)).toMatchObject({
        description: 'Para el arriendo',
        type: 'CASH_ADVANCE',
      });
    });
  });

  describe('Coherencia con los totales', () => {
    it('CA-RF31-36 la suma de las cuotas del detalle es la del mes, mes a mes', async () => {
      const { visa } = await seedBaseScenario(e);
      const installmentsByMonth = [3, 2, 2, 2, 2, 2, 1, 1, 1, 1, 1, 1];

      for (const [index, month] of monthsOf('2026-12', '2027-11').entries()) {
        const { status, body } = await e.projection(visa, `month=${month}`);

        expect(status).toBe(200);
        expect(body.details).toHaveLength(installmentsByMonth[index]);
        const sum = body.details.reduce(
          (total: number, element: DetailItem) => total + element.installment,
          0,
        );
        near(sum, BASE_TABLE[index].installments, 6);
        near(body.installments, BASE_TABLE[index].installments, 6);
      }
    });

    it('CA-RF31-37 un mes muy pasado o muy futuro es válido y no tiene detalle', async () => {
      const { visa } = await seedBaseScenario(e);

      const past = await e.projection(visa, 'month=2020-01');
      const future = await e.projection(visa, 'month=2099-12');

      expect(past.status).toBe(200);
      expect(past.body.details).toEqual([]);
      expect(past.body.installments).toBe(0);
      expect(past.body.projection).toHaveLength(94);
      expect(future.status).toBe(200);
      expect(future.body.details).toEqual([]);
      expect(future.body.total).toBe(55000);
      expect(future.body.projection).toEqual([]);
    });

    it('CA-RF31-38 el detalle es el del mes consultado', async () => {
      e.todayIs('2026-12-15T12:00:00.000Z');
      const { visa, purchases } = await seedBaseScenario(e);

      const january = await e.projection(visa, 'month=2027-01');
      const withoutMonth = await e.projection(visa);

      assertDetails(january.body.details, baseDetailsOf('2027-01', purchases));
      expect(withoutMonth.body.month).toBe('2026-12');
      assertDetails(withoutMonth.body.details, baseDetailsOf('2026-12', purchases));
    });

    it('CA-RF31-38 sin mes, el detalle es el del mes actual según X-Time-Zone', async () => {
      e.todayIs('2027-01-01T03:00:00.000Z');
      const { visa, purchases } = await seedBaseScenario(e);

      const withoutHeader = await e.projection(visa);
      const inBogota = await e.projection(visa, '', { zone: 'America/Bogota' });

      expect(withoutHeader.body.month).toBe('2027-01');
      assertDetails(withoutHeader.body.details, baseDetailsOf('2027-01', purchases));
      expect(inBogota.body.month).toBe('2026-12');
      assertDetails(inBogota.body.details, baseDetailsOf('2026-12', purchases));
    });

    it('CA-RF31-39 agregar el detalle no cambia ningún otro valor', async () => {
      const { visa } = await seedBaseScenario(e);

      const { status, body } = await e.projection(visa, MONTH);

      expect(status).toBe(200);
      expect(body.month).toBe('2026-12');
      near(body.installments, 291270.05016469, 6);
      expect(body.fixedCharges).toBe(55000);
      near(body.total, 346270.05016469, 6);
      near(body.outstandingBalance, 1766528.890201, 6);
      expect(body.paid).toBe(0);
      near(body.difference, -346270.05016469, 6);
      expect(body.projection).toHaveLength(11);
      body.projection.forEach(
        (row: Record<string, unknown>, index: number) => {
          const expected = BASE_TABLE[index + 1];
          expect(row.month).toBe(expected.month);
          near(row.installments, expected.installments, 6);
          expect(row.fixedCharges).toBe(55000);
          near(row.total, expected.total, 6);
          near(row.outstandingBalance, expected.outstandingBalance, 6);
        },
      );
    });
  });

  describe('Cambios en las compras', () => {
    it('CA-RF31-40 editar una compra o un avance se refleja en la siguiente consulta', async () => {
      const { visa, purchases } = await seedBaseScenario(e);
      assertDetails(await detailsOf(visa), baseDetailsOf('2026-12', purchases));

      const installments = await e.editPurchase(visa, purchases.B, { installments: 3 });
      const description = await e.editPurchase(visa, purchases.A, {
        description: 'Televisor 55 pulgadas',
      });
      const firstPayment = await e.editPurchase(visa, purchases.C, {
        firstPayment: '2027-01',
      });
      const december = await detailsOf(visa, 'month=2026-12');
      const january = await detailsOf(visa, 'month=2027-01');

      expect(installments.status).toBe(200);
      expect(description.status).toBe(200);
      expect(firstPayment.status).toBe(200);
      const b = (installmentNumber: number): DetailItem => ({
        ...elementOf('B', purchases.B, installmentNumber),
        totalInstallments: 3,
        installment: INSTALLMENT.B_A_3,
      });
      const a = (installmentNumber: number): DetailItem => ({
        ...elementOf('A', purchases.A, installmentNumber),
        description: 'Televisor 55 pulgadas',
      });
      assertDetails(december, [b(1), a(1)]);
      assertDetails(january, [elementOf('C', purchases.C, 1), b(2), a(2)]);
    });

    it('CA-RF31-41 eliminar una compra o un avance lo quita del detalle', async () => {
      const { visa, purchases, cashAdvanceId } = await seedScenarioWithRealCashAdvance(e);
      expect(await detailsOf(visa)).toHaveLength(3);

      const deletesC = await e.deletePurchase(visa, purchases.C);
      const deletesCashAdvance = await e.deletePurchase(visa, cashAdvanceId);
      const { status, body } = await e.projection(visa, MONTH);

      expect(deletesC.status).toBe(204);
      expect(deletesCashAdvance.status).toBe(204);
      expect(status).toBe(200);
      assertDetails(body.details, [elementOf('A', purchases.A, 1)]);
      near(body.installments, INSTALLMENT.A, 6);
    });

    it('CA-RF31-42 los pagos y el dinero recibido del avance no cambian el detalle', async () => {
      const { visa, purchases, cashAdvanceId } = await seedScenarioWithRealCashAdvance(e);
      const expectedValue = [
        elementOf('A', purchases.A, 1),
        elementOf('B', cashAdvanceId, 1),
        elementOf('C', purchases.C, 1),
      ];
      const before = await detailsOf(visa);
      assertDetailsUnordered(before, expectedValue);

      const payment = await e.createPayment(visa, e.basePayment());
      await e.seedTransaction();
      const { status, body } = await e.projection(visa, MONTH);

      expect(payment.status).toBe(201);
      expect(status).toBe(200);
      expect(body.details).toEqual(before);
      assertDetailsUnordered(body.details, expectedValue);
      expect(body.paid).toBe(300000);
      near(body.difference, -46270.050165, 6);
    });
  });
});
