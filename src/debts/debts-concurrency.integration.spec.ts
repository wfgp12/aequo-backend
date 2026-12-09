import { day, type Doc, OTHER_USER_ID, useDebtsEnvironment } from '../../test/debts/debts-harness.js';
import { cross } from '../../test/debts/cross-requests.js';

// Paquete 6.1.2 (RF-34): dos escrituras simultáneas del mismo usuario sobre la misma deuda deben dejar los datos como
// los dejaría alguna ejecución una detrás de otra.
describe('Deudas: escrituras simultáneas sobre la misma deuda (integración)', () => {
  const e = useDebtsEnvironment();

  /** Ningún préstamo apunta a una deuda que no existe y ninguna deuda se queda sin préstamos. */
  const withoutOrphans = () => {
    const debts = e.debts.docs.map((debt) => String(debt._id)).sort();
    const withLoans = [...new Set(e.transactions.docs.map((t) => String(t.debtId)))].sort();
    expect(withLoans).toEqual(debts);
  };

  const debtWithOneLoan = async () => {
    const debtId = await e.seedDebt();
    const loanId = await e.seedLoan(debtId);
    return { debtId, loanId };
  };

  const listedIds = async (): Promise<string[]> => {
    const { body } = await e.list();
    return body.items.flatMap((debt: Doc) => debt.loans.map((loan: Doc) => loan.id));
  };

  const fresh = () => e.baseLoan({ amount: 200000, date: '2026-11-20' });

  it('CA-RF34-28 sumar un préstamo mientras se elimina el único: el nuevo no queda sin deuda', async () => {
    const { debtId, loanId } = await debtWithOneLoan();

    // El registro ya encontró la deuda y va a guardar el préstamo cuando llega el borrado.
    const [record, deleted] = await cross(
      e,
      { collection: e.transactions, operation: 'create' },
      () => e.register(fresh()),
      () => e.deleteLoan(debtId, loanId),
    );

    expect([record.status, deleted.status]).toEqual([201, 204]);
    withoutOrphans();
    expect(await listedIds()).toEqual([record.body.loan.id]);
  });

  it('CA-RF34-28 eliminar el único préstamo mientras se suma otro: el nuevo no queda sin deuda', async () => {
    const { debtId, loanId } = await debtWithOneLoan();

    // El borrado ya quitó el préstamo y va a quitar la deuda cuando llega el registro.
    const [deleted, record] = await cross(
      e,
      { collection: e.debts, operation: 'delete' },
      () => e.deleteLoan(debtId, loanId),
      () => e.register(fresh()),
    );

    expect([deleted.status, record.status]).toEqual([204, 201]);
    withoutOrphans();
    expect(await listedIds()).toEqual([record.body.loan.id]);
  });

  it('CA-RF34-35 habiendo otras deudas, sumar mientras se elimina el único préstamo no usa la deuda borrada', async () => {
    const ofB = await e.seedDebt({}, OTHER_USER_ID);
    await e.seedLoan(ofB, {}, OTHER_USER_ID);
    const { debtId, loanId } = await debtWithOneLoan();

    // El registro encuentra la deuda antes de que se borre y le toca el turno cuando ya no existe.
    const [deleted, record] = await cross(
      e,
      { collection: e.debts, operation: 'delete' },
      () => e.deleteLoan(debtId, loanId),
      () => e.register(fresh()),
    );

    expect([deleted.status, record.status]).toEqual([204, 201]);
    withoutOrphans();
    expect(e.debts.docs.map((debt) => String(debt._id)).sort()).toEqual([ofB, record.body.debt.id].sort());
    expect(await listedIds()).toEqual([record.body.loan.id]);
  });

  it('CA-RF34-28 eliminar a la vez los dos únicos préstamos: no queda una deuda sin préstamos', async () => {
    const { debtId, loanId } = await debtWithOneLoan();
    const other = await e.seedLoan(debtId, { amount: 200000, date: day('2026-11-20') });

    // El primer borrado ya contó dos préstamos y va a quitar el suyo cuando llega el segundo.
    const [first, second] = await cross(
      e,
      { collection: e.transactions, operation: 'delete' },
      () => e.deleteLoan(debtId, loanId),
      () => e.deleteLoan(debtId, other),
    );

    expect([first.status, second.status]).toEqual([204, 204]);
    withoutOrphans();
    expect(e.debts.docs).toHaveLength(0);
    expect(e.transactions.docs).toHaveLength(0);
  });
});
