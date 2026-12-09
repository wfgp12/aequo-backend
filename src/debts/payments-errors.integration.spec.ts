import { errorBody, type Method, useErrorsEnvironment } from '../../test/errors/errors-harness.js';

// Paquete 6.2.1 (RF-37): los errores nuevos de los abonos llevan `code` y `action` (contratos/errores.md; D6). Con el
// arnés de errores, que sí monta `ErroresModule`.
const NONEXISTENT = '665f1c2e9b1d4a0012ab0000';
const UPDATE_ACTION = 'Actualiza la lista: puede que ya se haya eliminado';
const payment = (amount: number) => ({ amount, date: '2026-11-15' });

describe('Errores de los abonos: code y action (integración)', () => {
  const e = useErrorsEnvironment();

  interface Row {
    code: string;
    status: number;
    action: string;
    message: string;
    /** Siembra lo necesario y devuelve la petición que provoca el error. */
    prepare(): Promise<[Method, string, unknown?]>;
  }

  const seedPayment = (debtId: string, amount = 100000) =>
    e.seedTransaction({
      amount,
      categoryId: null,
      flowType: 'DEBT_PAYMENT',
      debtId,
    });

  const rows: Row[] = [
    {
      code: 'DEBT_PAYMENT_NOT_FOUND',
      status: 404,
      action: UPDATE_ACTION,
      message: 'Abono no encontrado',
      prepare: async () => {
        const debt = await e.seedDebt();
        await e.seedLoan(debt);
        return ['delete', `/debts/${debt}/payments/${NONEXISTENT}`];
      },
    },
    {
      code: 'DEBT_PAYMENT_EXCEEDS_BALANCE',
      status: 409,
      action: 'Abona como máximo el saldo pendiente',
      message: 'El abono supera el saldo de la deuda',
      prepare: async () => {
        const debt = await e.seedDebt();
        await e.seedLoan(debt);
        return ['post', `/debts/${debt}/payments`, payment(600000)];
      },
    },
    {
      code: 'DEBT_SETTLED',
      status: 409,
      action: 'Esta deuda ya está saldada: no necesita más abonos',
      message: 'La deuda ya está saldada',
      prepare: async () => {
        const debt = await e.seedDebt({ settled: true });
        await e.seedLoan(debt);
        await seedPayment(debt, 500000);
        return ['post', `/debts/${debt}/payments`, payment(100)];
      },
    },
    {
      code: 'DEBT_ALREADY_ACTIVE',
      status: 409,
      action: 'Ya tienes otra deuda activa con esa persona: salda o elimina primero esa deuda',
      message: 'Ya tienes otra deuda activa con esa persona: no se puede reabrir esta',
      prepare: async () => {
        const settled = await e.seedDebt({ settled: true });
        await e.seedLoan(settled);
        const paid = await seedPayment(settled, 500000);
        await e.seedLoan(await e.seedDebt({ creditor: 'juan pérez' }));
        return ['delete', `/debts/${settled}/payments/${paid}`];
      },
    },
    {
      code: 'DEBT_HAS_PAYMENTS',
      status: 409,
      action: 'Elimina primero sus abonos',
      message: 'No puedes eliminar un préstamo de una deuda con abonos',
      prepare: async () => {
        const debt = await e.seedDebt();
        const loan = await e.seedLoan(debt);
        await e.seedLoan(debt, { amount: 200000 });
        await seedPayment(debt);
        return ['delete', `/debts/${debt}/loans/${loan}`];
      },
    },
  ];

  it.each(rows)('CA-RF37-28 $code ($status) trae code, action y mensaje', async (row) => {
    const [method, route, requestBody] = await row.prepare();
    const before = e.snapshot();

    const { status, body } = await e.send(method, route, requestBody);

    expect(status).toBe(row.status);
    expect(body).toStrictEqual(errorBody(row.status, row.message, row.code, row.action));
    expect(e.snapshot()).toEqual(before);
  });
});
