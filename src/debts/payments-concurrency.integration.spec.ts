import { randomUUID } from 'node:crypto';
import { MESSAGES, useDebtsEnvironment } from '../../test/debts/debts-harness.js';
import { cross } from '../../test/debts/cross-requests.js';

// Paquete 6.2.1 (RF-37): los abonos pasan por la misma fila por deuda que los préstamos, así dos escrituras simultáneas
// sobre una deuda dejan los datos como los dejaría alguna ejecución una detrás de otra.
describe('Abonos: escrituras simultáneas sobre la misma deuda (integración)', () => {
  const e = useDebtsEnvironment();

  const debtWithOneLoan = async () => {
    const debtId = await e.seedDebt();
    const loanId = await e.seedLoan(debtId);
    return { debtId, loanId };
  };
  const savedPayments = () => e.transactions.docs.filter((t) => t.flowType === 'DEBT_PAYMENT');

  /** Ninguna transacción apunta a una deuda que no existe. */
  const withoutOrphans = () => {
    const debts = new Set(e.debts.docs.map((debt) => String(debt._id)));
    for (const transaction of e.transactions.docs) expect(debts.has(String(transaction.debtId))).toBe(true);
  };

  it('CA-RF37-19 dos abonos de 300.000 a una deuda de 500.000: uno entra y el otro se rechaza', async () => {
    const { debtId } = await debtWithOneLoan();

    // El primero ya calculó el saldo y va a guardar su abono cuando llega el segundo.
    const [first, second] = await cross(
      e,
      { collection: e.transactions, operation: 'create' },
      () =>
        e.pay(debtId, e.basePayment({ amount: 300000 }), {
          key: randomUUID(),
        }),
      () =>
        e.pay(debtId, e.basePayment({ amount: 300000, date: '2026-11-16' }), {
          key: randomUUID(),
        }),
    );

    expect([first.status, second.status]).toEqual([201, 409]);
    expect(savedPayments()).toHaveLength(1);
    const { body } = await e.list();
    expect(body.items[0].balance).toBe(200000);
  });

  it('CA-RF37-20 un abono mientras se elimina el único préstamo: el abono entra y el borrado se rechaza', async () => {
    const { debtId, loanId } = await debtWithOneLoan();

    // El abono ya revisó la deuda y va a guardarse cuando llega el borrado.
    const [payment, deleted] = await cross(
      e,
      { collection: e.transactions, operation: 'create' },
      () => e.pay(debtId, e.basePayment()),
      () => e.deleteLoan(debtId, loanId),
    );

    expect([payment.status, deleted.status]).toEqual([201, 409]);
    withoutOrphans();
    expect(e.debts.docs).toHaveLength(1);
    expect(e.transactions.docs).toHaveLength(2);
  });

  it('CA-RF37-20 eliminar el único préstamo mientras se abona: se borra todo y el abono no queda sin deuda', async () => {
    const { debtId, loanId } = await debtWithOneLoan();

    // El borrado ya revisó que no hay abonos y va a quitar el préstamo cuando llega el abono.
    const [deleted, payment] = await cross(
      e,
      { collection: e.transactions, operation: 'delete' },
      () => e.deleteLoan(debtId, loanId),
      () => e.pay(debtId, e.basePayment()),
    );

    expect([deleted.status, payment.status]).toEqual([204, 404]);
    expect(payment.body).toMatchObject({ message: MESSAGES.debtNotFound });
    withoutOrphans();
    expect(e.debts.docs).toHaveLength(0);
    expect(e.transactions.docs).toHaveLength(0);
  });
});
