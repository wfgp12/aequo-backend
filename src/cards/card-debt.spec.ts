import { CHARGES, PURCHASES, asEntry } from '../../test/cards/projection-scenario.js';
import { V } from '../../test/cards/card-debt-scenario.js';
import { calculateCardDebt, calculateNextPayment, nextPaymentDate } from './card-debt.js';

// Paquetes 105 y 107 (RF-48), D9: la deuda pendiente, el próximo pago y su calendario como funciones puras (sin Nest, ni
// Mongoose, ni base de datos). Criterios CA-RF48-71 a 74 y 82 (`criteria/08-card-debt.md`). Import estático: con `import()`
// dinámico Stryker no puede atribuir la cobertura de cada prueba al archivo.
describe('Cálculo de la deuda pendiente y del próximo pago de una tarjeta (funciones puras)', () => {
  const load = async () => ({ calculateCardDebt, calculateNextPayment, nextPaymentDate });

  type Entry = ReturnType<typeof asEntry>;
  type Payment = { amount: number; date: Date };

  const BASE_PURCHASES: Entry[] = [PURCHASES.A, PURCHASES.B, PURCHASES.C].map(asEntry);
  const BASE_CHARGES = [CHARGES.netflix, CHARGES.insurance, CHARGES.gym].map((charge) => ({ ...charge }));
  const paid = (amount: number, date: string): Payment => ({ amount, date: new Date(`${date}T00:00:00.000Z`) });

  const debt = async (
    parts: Partial<{ today: unknown; purchases: unknown[]; charges: unknown[]; payments: Payment[] }> = {},
  ): Promise<number> => {
    const { calculateCardDebt } = await load();
    return calculateCardDebt({
      today: '2026-12-15',
      purchases: BASE_PURCHASES,
      charges: BASE_CHARGES,
      payments: [],
      ...parts,
    } as never);
  };

  const next = async (
    paymentDay: unknown,
    parts: Partial<{ today: unknown; purchases: unknown[]; charges: unknown[]; payments: Payment[] }> = {},
  ) => {
    const { calculateNextPayment } = await load();
    return calculateNextPayment({
      paymentDay,
      today: '2026-12-15',
      purchases: BASE_PURCHASES,
      charges: BASE_CHARGES,
      payments: [],
      ...parts,
    } as never);
  };

  /** `toBeCloseTo` con 6 decimales, comprobando antes que sea un número finito. */
  const near = (actual: unknown, expectedValue: number) => {
    expect(typeof actual).toBe('number');
    expect(Number.isFinite(actual)).toBe(true);
    expect(actual as number).toBeCloseTo(expectedValue, 6);
  };

  /** Lo que lanzó `action` (sincrónica o no), o `undefined` si no lanzó nada. */
  const errorOf = async (action: () => unknown): Promise<unknown> => {
    try {
      await action();
    } catch (error) {
      return error;
    }
    return undefined;
  };

  const freezeDeep = <T>(value: T): T => {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
      Object.freeze(value);
      for (const inner of Object.values(value)) freezeDeep(inner);
    }
    return value;
  };

  describe('nextPaymentDate', () => {
    const rows: Array<[string, number, string]> = [
      ['2026-12-15', 20, '2026-12-20'],
      ['2026-12-15', 15, '2026-12-15'],
      ['2026-12-15', 5, '2027-01-05'],
      ['2026-12-31', 31, '2026-12-31'],
      ['2026-12-31', 1, '2027-01-01'],
      ['2026-01-31', 31, '2026-01-31'],
      ['2026-01-31', 30, '2026-02-28'],
      ['2026-01-30', 31, '2026-01-31'],
      ['2026-02-10', 31, '2026-02-28'],
      ['2026-02-28', 31, '2026-02-28'],
      ['2026-02-28', 29, '2026-02-28'],
      ['2026-02-28', 28, '2026-02-28'],
      ['2026-03-01', 31, '2026-03-31'],
      ['2026-03-31', 30, '2026-04-30'],
      ['2026-04-10', 31, '2026-04-30'],
      ['2026-04-30', 31, '2026-04-30'],
      ['2026-05-01', 31, '2026-05-31'],
      ['2026-06-30', 1, '2026-07-01'],
      ['2026-11-30', 30, '2026-11-30'],
      ['2027-02-28', 30, '2027-02-28'],
      ['2028-02-10', 30, '2028-02-29'],
      ['2028-02-29', 31, '2028-02-29'],
      ['2028-03-01', 29, '2028-03-29'],
    ];

    it.each(rows)('CA-RF48-71 hoy %s con día de pago %i da %s', async (today, paymentDay, expected) => {
      const { nextPaymentDate } = await load();

      expect(nextPaymentDate(paymentDay, today)).toBe(expected);
    });

    it('CA-RF48-72 para cada día de tres años y cada día de pago coincide con un recorrido día por día, y nunca pasan más de 30 días', async () => {
      const { nextPaymentDate } = await load();
      const DAY = 86_400_000;
      const lastDayOf = (date: Date) => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
      const text = (date: Date) => date.toISOString().slice(0, 10);
      /** El oráculo: de hoy en adelante, el primer día cuyo número es el día de pago o el último de su mes. */
      const oracle = (paymentDay: number, today: Date) => {
        for (let date = new Date(today); ; date = new Date(date.getTime() + DAY)) {
          if (date.getUTCDate() === Math.min(paymentDay, lastDayOf(date))) return date;
        }
      };
      const problems: string[] = [];
      let farthest = 0;

      for (let time = Date.UTC(2026, 0, 1); time <= Date.UTC(2028, 11, 31); time += DAY) {
        const today = new Date(time);
        for (let paymentDay = 1; paymentDay <= 31; paymentDay++) {
          const answer = nextPaymentDate(paymentDay, text(today));
          const expected = oracle(paymentDay, today);
          const gap = (expected.getTime() - today.getTime()) / DAY;
          farthest = Math.max(farthest, gap);
          if (answer !== text(expected)) problems.push(`${text(today)} día ${paymentDay}: ${answer} y debía ser ${text(expected)}`);
        }
      }

      expect(problems.slice(0, 5)).toEqual([]);
      expect(farthest).toBeLessThanOrEqual(30);
    });
  });

  describe('calculateCardDebt', () => {
    it('CA-RF48-73 el escenario base de diciembre, sin pagos', async () => {
      near(await debt(), V.base);
    });

    it.each([
      ['un pago de 300000', [paid(300000, '2026-12-05')], 1812798.94036569],
      ['un pago de 400000', [paid(400000, '2026-12-05')], 1766528.890201],
      ['un pago de 3000000', [paid(3000000, '2026-12-05')], 1766528.890201],
      ['un pago de 40000 (solo cargos)', [paid(40000, '2026-12-05')], V.base],
      ['un pago de 55000 (justo los cargos)', [paid(55000, '2026-12-05')], V.base],
      ['un pago de 55001', [paid(55001, '2026-12-05')], 2057797.94036569],
      ['pagos solo de 2026-11-30 y 2027-01-01', [paid(100000, '2026-11-30'), paid(100000, '2027-01-01')], V.base],
    ])('CA-RF48-73 con %s', async (_case, payments, expected) => {
      near(await debt({ payments }), expected);
    });

    it('CA-RF48-73 el mes de «hoy» manda: en enero la cuota de diciembre ya no está pendiente', async () => {
      near(await debt({ today: '2027-01-15' }), 1766528.890201);
    });

    it('CA-RF48-73 sin compras y sin cargos, con solo un cargo inactivo o con solo un cargo activo, debe exactamente 0', async () => {
      expect(await debt({ purchases: [], charges: [] })).toBe(0);
      expect(await debt({ purchases: [], charges: [CHARGES.gym] })).toBe(0);
      expect(await debt({ purchases: [], charges: [CHARGES.netflix] })).toBe(0);
    });

    it('CA-RF48-73 el orden de los arreglos no importa', async () => {
      near(await debt({ purchases: [...BASE_PURCHASES].reverse(), charges: [...BASE_CHARGES].reverse() }), V.base);
    });

    it.each(['2026-12-31', '2026-12-01'])('CA-RF48-73 el %s sigue siendo diciembre', async (today) => {
      near(await debt({ today }), V.base);
    });

    it('CA-RF48-73 nunca devuelve NaN, un negativo ni -0', async () => {
      const cases = [
        await debt({ purchases: [], charges: [CHARGES.netflix], payments: [paid(999999, '2026-12-05')] }),
        await debt({ payments: [paid(3000000, '2026-12-05')] }),
        await debt({ purchases: [], charges: [] }),
      ];

      for (const value of cases) {
        expect(Number.isNaN(value)).toBe(false);
        expect(Object.is(value, -0)).toBe(false);
        expect(value).toBeGreaterThanOrEqual(0);
      }
    });
  });

  describe('calculateNextPayment', () => {
    it('CA-RF48-74 el pago del mes, sin pagos / con un pago de 300000 / con un pago de 400000', async () => {
      const none = await next(20);
      const some = await next(20, { payments: [paid(300000, '2026-12-05')] });
      const over = await next(20, { payments: [paid(400000, '2026-12-05')] });

      expect(none?.date).toBe('2026-12-20');
      near(none?.amount, V.nextDec);
      expect(some?.date).toBe('2026-12-20');
      near(some?.amount, 46270.05016469);
      expect(over?.date).toBe('2026-12-20');
      expect(over?.amount).toBe(0);
    });

    it('CA-RF48-74 con día 5 y un pago de 100000 fechado el 2027-01-02, el de enero baja', async () => {
      const result = await next(5, { payments: [paid(100000, '2027-01-02')] });

      expect(result?.date).toBe('2027-01-05');
      near(result?.amount, 164543.21823395);
    });

    it('CA-RF48-74 sin día de pago (null o undefined) devuelve null', async () => {
      expect(await next(null)).toBeNull();
      expect(await next(undefined)).toBeNull();
    });

    it.each([
      ['paymentDay 0', 0, '2026-12-15', 'paymentDay'],
      ['paymentDay 32', 32, '2026-12-15', 'paymentDay'],
      ['paymentDay 1.5', 1.5, '2026-12-15', 'paymentDay'],
      ['paymentDay «5»', '5', '2026-12-15', 'paymentDay'],
      ['today «2026-13-01»', 20, '2026-13-01', 'today'],
      ['today «15-12-2026»', 20, '15-12-2026', 'today'],
    ])('CA-RF48-74 con %s lanza un RangeError que nombra el campo', async (_case, paymentDay, today, field) => {
      const error = await errorOf(() => next(paymentDay, { today }));

      expect(error).toBeInstanceOf(RangeError);
      expect((error as Error).message).toContain(field);
    });

    it('CA-RF48-74 no modifica lo que recibe y da el mismo resultado al llamarla dos veces', async () => {
      const { calculateCardDebt, calculateNextPayment, nextPaymentDate } = await load();
      const input = {
        paymentDay: 20,
        today: '2026-12-15',
        purchases: BASE_PURCHASES.map((purchase) => ({ ...purchase })),
        charges: BASE_CHARGES.map((charge) => ({ ...charge })),
        payments: [paid(300000, '2026-12-05')],
      };
      const copy = structuredClone(input);
      freezeDeep(input);

      const firstDebt = calculateCardDebt(input as never);
      const secondDebt = calculateCardDebt(input as never);
      const firstNext = calculateNextPayment(input as never);
      const secondNext = calculateNextPayment(input as never);

      expect(input).toEqual(copy);
      expect(secondDebt).toBe(firstDebt);
      expect(secondNext).toEqual(firstNext);
      expect(nextPaymentDate(20, '2026-12-15')).toBe(nextPaymentDate(20, '2026-12-15'));
    });
  });

  describe('entradas inválidas de calculateCardDebt', () => {
    it.each([
      ['«2026-13-01»', '2026-13-01'],
      ['«15-12-2026»', '15-12-2026'],
      ['una cadena vacía', ''],
      ['undefined', undefined],
    ])('CA-RF48-82 con today %s lanza un RangeError que nombra today', async (_case, today) => {
      const error = await errorOf(() => debt({ today }));

      expect(error).toBeInstanceOf(RangeError);
      expect((error as Error).message).toContain('today');
    });

    it.each(['0099-12-15', '0050-01-15'])(
      'CA-RF48-82 con today %s (año menor a 100, que Date.UTC leería como 19xx) lanza un RangeError que nombra today',
      async (today) => {
        const debtError = await errorOf(() => debt({ today }));
        const nextError = await errorOf(() => next(20, { today }));
        const dateError = await errorOf(() => nextPaymentDate(20, today));

        for (const error of [debtError, nextError, dateError]) {
          expect(error).toBeInstanceOf(RangeError);
          expect((error as Error).message).toContain('today');
        }
      },
    );

    it('CA-RF48-82 con una compra de 0 cuotas lanza un RangeError que nombra installments', async () => {
      const error = await errorOf(() => debt({ purchases: [{ ...BASE_PURCHASES[0], installments: 0 }] }));

      expect(error).toBeInstanceOf(RangeError);
      expect((error as Error).message).toContain('installments');
    });

    it('CA-RF48-82 con un cargo de valor NaN lanza un RangeError que nombra value', async () => {
      const error = await errorOf(() => debt({ charges: [{ value: Number.NaN, active: true }] }));

      expect(error).toBeInstanceOf(RangeError);
      expect((error as Error).message).toContain('value');
    });
  });
});
