import {
  type DetailItem,
  FUNCTION_IDS as ID,
  assertDetails,
  assertDetailsUnordered,
  baseDetailsOf,
  elementOf,
  detailEntry,
} from '../../test/cards/details-scenario.js';
import {
  PURCHASES,
  INSTALLMENT,
  BASE_TABLE,
  monthsOf,
} from '../../test/cards/projection-scenario.js';
import { calculateInstallmentDetails } from './installment-details.js';

// Paquete 5.3.6 (RF-31): el detalle por compra de las cuotas vigentes en un mes.
// Es una función pura: no hay Nest, ni base, ni red. Los valores vienen de criterios/05-tarjetas.md.
describe('Detalle por compra de las cuotas vigentes de un mes', () => {
  const { A, B, C, D, E, F, G } = PURCHASES;

  /** Las compras A, B y C del escenario base, creadas en ese orden (A primero). */
  const base = () => [
    detailEntry(A, ID.A, 0),
    detailEntry(B, ID.B, 1),
    detailEntry(C, ID.C, 2),
  ];
  const BASE_IDS = { A: ID.A, B: ID.B, C: ID.C };

  const details = (month: unknown, purchases: unknown[]) =>
    calculateInstallmentDetails({ month, purchases } as never) as DetailItem[];

  /** Lo que lanzó `action`, o `undefined` si no lanzó nada. */
  const errorOf = (action: () => unknown): unknown => {
    try {
      action();
    } catch (error) {
      return error;
    }
    return undefined;
  };

  describe('La compra de referencia y la precisión', () => {
    it('CA-RF31-19 la compra de referencia de la hoja del promotor: cuota 1 de 12', () => {
      const result = details('2026-12', [detailEntry(A, ID.A, 0)]);

      expect(result).toHaveLength(1);
      expect(result[0].type).toBe('PURCHASE');
      expect(result[0].installmentNumber).toBe(1);
      expect(result[0].totalInstallments).toBe(12);
      expect(result[0].installment).toBeCloseTo(119802.13, 2);
      assertDetails(result, [elementOf('A', ID.A, 1)], 2);
    });

    it('CA-RF31-20 la cuota llega con precisión completa, sin redondear', () => {
      const [element] = details('2026-12', [detailEntry(A, ID.A, 0)]);

      expect(element.installment).toBeCloseTo(119802.1331718775, 6);
      expect(element.installment).not.toBe(119802.13);
      expect(element.installment).not.toBe(119802);
    });
  });

  describe('Qué compras aparecen y con qué cuota', () => {
    it('CA-RF31-21 el escenario base: una cuota por compra o avance, en el mes de referencia', () => {
      const result = details('2026-12', base());

      assertDetails(result, baseDetailsOf('2026-12', BASE_IDS));
      expect(result.map((e) => e.purchaseId)).toEqual([ID.C, ID.B, ID.A]);
      expect(new Set(result.map((e) => e.purchaseId)).size).toBe(3);
      expect(result[1].type).toBe('CASH_ADVANCE');
      expect(result[1].description).toBe('Avance en efectivo');
    });

    it('CA-RF31-22 el número de cuota avanza un mes a la vez, cruza el año y llega a la última', () => {
      for (const month of monthsOf('2026-12', '2027-11')) {
        assertDetails(details(month, base()), baseDetailsOf(month, BASE_IDS));
      }
      // La cuota de cada compra es la misma en todos sus meses y `totalInstallments` no cambia.
      const inMay = details('2027-05', base());
      expect(inMay.map((e) => [e.purchaseId, e.installmentNumber, e.totalInstallments])).toEqual([
        [ID.B, 6, 6],
        [ID.A, 6, 12],
      ]);
      expect(details('2027-11', base())).toEqual([
        expect.objectContaining({ purchaseId: ID.A, installmentNumber: 12, totalInstallments: 12 }),
      ]);
    });

    it('CA-RF31-23 antes del primer pago y después del último no hay elementos', () => {
      const onlyA = [detailEntry(A, ID.A, 0)];

      expect(details('2026-11', onlyA)).toEqual([]);
      expect(details('2027-12', onlyA)).toEqual([]);
    });

    it('CA-RF31-24 una compra futura no aparece todavía y una terminada ya no', () => {
      const purchases = [
        detailEntry(D, ID.D, 0),
        detailEntry(E, ID.E, 1),
        detailEntry(A, ID.A, 2),
      ];
      const expectedValue: Record<string, DetailItem[]> = {
        '2026-09': [elementOf('E', ID.E, 1)],
        '2026-10': [elementOf('E', ID.E, 2)],
        '2026-11': [],
        '2026-12': [elementOf('A', ID.A, 1)],
        '2027-02': [elementOf('D', ID.D, 1), elementOf('A', ID.A, 3)],
        '2027-04': [elementOf('D', ID.D, 3), elementOf('A', ID.A, 5)],
      };

      for (const [month, elements] of Object.entries(expectedValue)) {
        assertDetailsUnordered(details(month, purchases), elements);
      }
    });

    it('CA-RF31-25 cuenta el mes del primer pago, no la fecha de la compra', () => {
      const h1 = { ...A, date: '2026-12-31', firstPayment: '2027-01' };
      const h2 = { ...A, date: '2026-06-15' };
      const purchases = [detailEntry(h1, ID.A, 0), detailEntry(h2, ID.B, 1)];

      assertDetails(details('2026-12', purchases), [elementOf('A', ID.B, 1)]);
      // En enero: la de fecha más reciente (H1) primero.
      assertDetails(details('2027-01', purchases), [
        elementOf('A', ID.A, 1),
        elementOf('A', ID.B, 2),
      ]);
    });

    it('CA-RF31-26 una sola cuota y la bandera interestFreeSingleInstallment son las de cada compra', () => {
      const withFlag = { ...C, value: 80000, interestFreeSingleInstallment: true };
      const oneInstallment = details('2026-12', [detailEntry(withFlag, ID.A, 0)]);
      const twoInstallments = details('2026-12', [
        detailEntry({ ...withFlag, installments: 2 }, ID.B, 0),
      ]);
      const withoutFlag = details('2026-12', [
        detailEntry({ ...C, value: 80000 }, ID.C, 0),
      ]);

      expect(oneInstallment).toHaveLength(1);
      expect(oneInstallment[0].installmentNumber).toBe(1);
      expect(oneInstallment[0].totalInstallments).toBe(1);
      expect(oneInstallment[0].installment).toBe(80000);
      expect(twoInstallments[0].installmentNumber).toBe(1);
      expect(twoInstallments[0].totalInstallments).toBe(2);
      expect(twoInstallments[0].installment).toBeCloseTo(41299.73349318, 6);
      expect(withoutFlag[0].totalInstallments).toBe(1);
      expect(withoutFlag[0].installment).toBeCloseTo(81726.83193074, 6);
    });

    it('CA-RF31-27 con tasa cero, la cuota es el valor entre las cuotas', () => {
      const purchases = [detailEntry(G, ID.G, 0)];

      const inDecember = details('2026-12', purchases);
      const inNovember = details('2027-11', purchases);

      expect(inDecember).toEqual([
        {
          purchaseId: ID.G,
          description: 'Compra',
          type: 'PURCHASE',
          installmentNumber: 1,
          totalInstallments: 12,
          installment: 10000,
        },
      ]);
      expect(inNovember).toHaveLength(1);
      expect(inNovember[0].installmentNumber).toBe(12);
      expect(inNovember[0].installment).toBe(10000);
    });

    it('CA-RF31-28 cada compra muestra su propia tasa', () => {
      const purchases = [detailEntry(A, ID.A, 0), detailEntry(F, ID.F, 1)];

      const result = details('2026-12', purchases);

      // F (0,31) se creó después: va primero.
      assertDetails(result, [elementOf('F', ID.F, 1), elementOf('A', ID.A, 1)]);
      expect(result[0].installment).toBeCloseTo(INSTALLMENT.F, 6);
      expect(result[1].installment).toBeCloseTo(INSTALLMENT.A, 6);
      expect(result[0].installment + result[1].installment).toBeCloseTo(240464.30348614, 6);
    });

    it('CA-RF31-29 dos compras idénticas son dos elementos', () => {
      const result = details('2026-12', [
        detailEntry(A, ID.A, 0),
        detailEntry(A, ID.B, 1),
      ]);

      expect(result).toHaveLength(2);
      expect(result[0].purchaseId).not.toBe(result[1].purchaseId);
      expect(result[0].installment).toBe(result[1].installment);
      expect(result[0].installment + result[1].installment).toBeCloseTo(2 * INSTALLMENT.A, 6);
    });

    it('CA-RF31-30 solo hay elementos de compras y avances: sin ellas no hay nada', () => {
      // Los cargos fijos no entran en la función (no recibe cargos); aquí se comprueba que el resultado se arma solo de
      // las compras recibidas, una por cada una vigente.
      const result = details('2026-12', base());

      expect(result.map((e) => e.description).sort()).toEqual([
        'Avance en efectivo',
        'Compra',
        'Compra',
      ]);
      expect(result).toHaveLength(3);
      expect(details('2026-12', [])).toEqual([]);
    });

    it('CA-RF31-31 sin compras, el detalle es una lista vacía', () => {
      expect(details('2026-12', [])).toEqual([]);
    });
  });

  describe('El orden', () => {
    const permutations = <T>(list: T[]): T[][] =>
      list.length <= 1
        ? [list]
        : list.flatMap((element, index) =>
            permutations([
              ...list.slice(0, index),
              ...list.slice(index + 1),
            ]).map((rest) => [element, ...rest]),
          );

    it('CA-RF31-33 las más recientes primero (fecha de la compra y, a igual fecha, la creada después)', () => {
      const sameDate = base();
      const differentDates = [
        detailEntry({ ...A, date: '2026-11-10' }, ID.A, 0),
        detailEntry({ ...B, date: '2026-11-25' }, ID.B, 1),
        detailEntry({ ...C, date: '2026-10-01' }, ID.C, 2),
      ];

      for (const entry of permutations(sameDate)) {
        expect(details('2026-12', entry).map((e) => e.purchaseId)).toEqual([
          ID.C,
          ID.B,
          ID.A,
        ]);
      }
      for (const entry of permutations(differentDates)) {
        expect(details('2026-12', entry).map((e) => e.purchaseId)).toEqual([
          ID.B,
          ID.A,
          ID.C,
        ]);
      }
    });

    it('CA-RF31-34 con la misma fecha y la misma creación, el id mayor primero', () => {
      const sameInstant = (id: string) => ({
        ...detailEntry(A, id, 0),
        createdAt: new Date('2026-11-01T10:00:00.000Z'),
      });
      const smaller = sameInstant('665f1c2a9b1e4a0012a3b4d1');
      const greater = sameInstant('665f1c2a9b1e4a0012a3b4d2');

      for (const entry of [
        [smaller, greater],
        [greater, smaller],
      ]) {
        expect(details('2026-12', entry)[0].purchaseId).toBe(
          '665f1c2a9b1e4a0012a3b4d2',
        );
      }
    });
  });

  describe('Coherencia con los totales', () => {
    it('CA-RF31-36 la suma de las cuotas del detalle es la del mes, mes a mes', () => {
      const installmentsByMonth = [3, 2, 2, 2, 2, 2, 1, 1, 1, 1, 1, 1];

      monthsOf('2026-12', '2027-11').forEach((month, index) => {
        const result = details(month, base());

        expect(result).toHaveLength(installmentsByMonth[index]);
        const sum = result.reduce((total, e) => total + e.installment, 0);
        expect(sum).toBeCloseTo(BASE_TABLE[index].installments, 6);
      });
    });
  });

  describe('Entradas inválidas', () => {
    it('CA-RF31-44 rechaza entradas inválidas con RangeError y no modifica lo que recibe', () => {
      const valid = [detailEntry(A, ID.A, 0)];
      const invalidList: Array<[string, unknown]> = [
        ['installments', { ...valid[0], installments: 0 }],
        ['value', { ...valid[0], value: -1 }],
        ['firstPayment', { ...valid[0], firstPayment: new Date('no-es-una-fecha') }],
      ];

      for (const [field, purchase] of invalidList) {
        const error = errorOf(() => details('2026-12', [purchase]));
        expect(error).toBeInstanceOf(RangeError);
        expect((error as Error).message).toContain(field);
      }
      for (const month of ['2026-13', '2026-1', 202612]) {
        const error = errorOf(() => details(month, valid));
        expect(error).toBeInstanceOf(RangeError);
        expect((error as Error).message).toContain('month');
      }

      // Con una entrada válida y congelada (en un orden que obligaría a reordenar), nada queda modificado.
      const entry = base().reverse();
      const copy = structuredClone(entry);
      const freezeDeep = (value: unknown) => {
        Object.freeze(value);
        if (value instanceof Date) return;
        for (const inside of Object.values(value as object)) {
          if (typeof inside === 'object' && inside !== null) freezeDeep(inside);
        }
      };
      freezeDeep(entry);

      const result = details('2026-12', entry);

      expect(result).toHaveLength(3);
      result.forEach((e) => expect(Number.isFinite(e.installment)).toBe(true));
      expect(entry).toEqual(copy);
    });
  });
});
