import mongoose from 'mongoose';
import {
  day,
  type Options,
  type PurchasesEnvironment,
  USER_ID,
} from '../cards/purchases-harness.js';

/**
 * Datos y atajos de las pruebas del gasto por medio de pago (`criteria/14-payment-method-report.md`), sobre el arnés de
 * las compras con tarjeta (aplicación real, esquemas reales, colecciones en memoria). Vive en test/ (no es producción).
 */

const ObjectId = mongoose.Types.ObjectId;

const withQuery = (route: string, query: string) =>
  query ? `${route}?${query}` : route;

/** El día 1 del mes siguiente a la fecha `YYYY-MM-DD`, a medianoche UTC. */
const nextMonth = (date: string) => {
  const [year, month] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month, 1));
};

export function paymentMethodsHelpers(environment: PurchasesEnvironment) {
  /** `GET /reports/payment-methods` con la query opcional (`'month=2026-10'`). */
  const report = (query = '', options?: Options) =>
    environment.send(
      'get',
      withQuery('/reports/payment-methods', query),
      undefined,
      options,
    );

  /** `GET /reports/comparison?type=payment-method` con el resto de la query opcional. */
  const comparison = (query = '', options?: Options) =>
    environment.comparison(
      ['type=payment-method', query].filter(Boolean).join('&'),
      options,
    );

  const expense = (
    date: string,
    amount: number,
    paymentMethod = 'CASH',
    userId = USER_ID,
  ) =>
    environment.seedTransaction(
      { date: day(date), amount, paymentMethod },
      userId,
    );

  const income = (date: string, amount: number, userId = USER_ID) =>
    environment.seedTransaction(
      {
        type: 'INCOME',
        categoryId: environment.salary._id,
        date: day(date),
        amount,
        paymentMethod: 'TRANSFER',
      },
      userId,
    );

  /** El primer pago es el mes siguiente a la compra, como en los criterios: sumar cuotas daría cifras ese mes. */
  const purchase = (
    cardId: string,
    date: string,
    value: number,
    userId = USER_ID,
    changes: Record<string, unknown> = {},
  ) =>
    environment.seedPurchase(
      cardId,
      {
        date: day(date),
        firstPayment: nextMonth(date),
        value,
        ...changes,
      },
      userId,
    );

  /**
   * «Datos base» de octubre de 2026 de los criterios: gasto de 2.700.000 (efectivo 150.000, débito 400.000 con un
   * abono de 200.000, transferencia 395.300, Visa 1.254.700 y Nu 500.000) y, sin contar como gasto, un ingreso, un
   * préstamo, un avance y un pago de tarjeta.
   */
  const seedBase = async () => {
    const visa = await environment.seedCard({ name: 'Visa' });
    const nu = await environment.seedCard({ name: 'Nu' });
    await expense('2026-10-02', 100_000, 'CASH');
    await expense('2026-10-03', 50_000, 'CASH');
    await expense('2026-10-05', 200_000, 'DEBIT');
    await expense('2026-10-08', 395_300, 'TRANSFER');
    await purchase(visa, '2026-10-10', 1_254_700);
    await purchase(nu, '2026-10-12', 500_000, USER_ID, { installments: 1 });
    await seedOtherEntries(visa);
    return { visa, nu };
  };

  /** Las filas 15 a 22 de los datos base: ingreso, préstamo, avance y pago de tarjeta (no cuentan) y el abono (sí). */
  const seedOtherEntries = async (cardId: string) => {
    await income('2026-10-15', 3_000_000);
    await environment.seedTransaction({
      type: 'INCOME',
      categoryId: null,
      date: day('2026-10-16'),
      amount: 1_000_000,
      flowType: 'BORROWED_MONEY',
      debtId: new ObjectId(),
    });
    const advance = await environment.createCashAdvance(
      cardId,
      environment.baseCashAdvance({
        date: '2026-10-17',
        firstPayment: '2026-11',
      }),
    );
    expect(advance.status).toBe(201);
    await environment.seedPaymentWith(cardId, {
      date: day('2026-10-20'),
      amount: 119_802.13,
    });
    await debtPayment('2026-10-22', 200_000, 'DEBIT');
  };

  const debtPayment = (
    date: string,
    amount: number,
    paymentMethod = 'CASH',
    userId = USER_ID,
  ) =>
    environment.seedTransaction(
      {
        categoryId: null,
        date: day(date),
        amount,
        paymentMethod,
        flowType: 'DEBT_PAYMENT',
        debtId: new ObjectId(),
      },
      userId,
    );

  /** Datos de la comparación: los base más julio (efectivo 100.000) y septiembre (débito 300.000 y Visa 100.000). */
  const seedComparison = async () => {
    const cards = await seedBase();
    await expense('2026-07-10', 100_000, 'CASH');
    await expense('2026-09-05', 300_000, 'DEBIT');
    await purchase(cards.visa, '2026-09-12', 100_000);
    return cards;
  };

  /** Espías sobre todas las lecturas que puede usar un reporte: para comprobar que una petición inválida no consulta. */
  const readSpies = () => {
    const { transactions, purchases, cards, categories } = environment;
    return [
      vi.spyOn(transactions, 'find'),
      vi.spyOn(transactions, 'aggregate'),
      vi.spyOn(purchases, 'find'),
      vi.spyOn(purchases, 'aggregate'),
      vi.spyOn(cards, 'find'),
      vi.spyOn(categories, 'find'),
    ];
  };

  return {
    report,
    comparison,
    expense,
    income,
    purchase,
    debtPayment,
    seedBase,
    seedOtherEntries,
    seedComparison,
    readSpies,
  };
}

/** Número igual salvo por el orden de las sumas en coma flotante (la precisión es completa). */
export const about = (value: number) => expect.closeTo(value, 4);

/** Un medio de pago de la respuesta; `cards` solo se da en `CREDIT_CARD`. */
export const slice = (
  paymentMethod: string,
  total: number,
  percentage: number,
  cards?: unknown[],
) => ({
  paymentMethod,
  total: about(total),
  percentage: about(percentage),
  ...(cards ? { cards } : {}),
});

export const cardSlice = (
  cardId: string | null,
  name: string,
  total: number,
  percentage: number,
) => ({
  cardId,
  name,
  total: about(total),
  percentage: about(percentage),
});

/** Los cuatro medios de octubre en los datos base, en el orden de CA-RF18-34. */
export const baseOctober = ({ visa, nu }: { visa: string; nu: string }) => {
  const percentage = (total: number) => (total / 2_700_000) * 100;
  const card = (cardId: string, name: string, total: number) =>
    cardSlice(cardId, name, total, percentage(total));
  const method = (paymentMethod: string, total: number, cards?: unknown[]) =>
    slice(paymentMethod, total, percentage(total), cards);

  return [
    method('CREDIT_CARD', 1_754_700, [
      card(visa, 'Visa', 1_254_700),
      card(nu, 'Nu', 500_000),
    ]),
    method('DEBIT', 400_000),
    method('TRANSFER', 395_300),
    method('CASH', 150_000),
  ];
};
