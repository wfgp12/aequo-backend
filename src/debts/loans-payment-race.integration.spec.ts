import { randomUUID } from 'node:crypto';
import {
  type Doc,
  day,
  MESSAGES,
  useDebtsEnvironment,
} from '../../test/debts/debts-harness.js';
import { cross, crossMany } from '../../test/debts/cross-requests.js';

// Paquete 6.2.4 (RF-35): un préstamo al mismo acreedor que llega mientras un abono salda la deuda. El resultado debe ser
// el de alguna ejecución una detrás de otra y nunca una deuda `settled` con saldo positivo (D2); el préstamo se compara
// con la deuda tal como está en su turno (D3). Se cruzan las peticiones con `cross` (patrón de CA-RF37-19 y 20).
describe('Préstamos y abonos a la vez sobre la misma deuda (integración)', () => {
  const e = useDebtsEnvironment();

  beforeEach(() => e.setToday('2026-11-27T12:00:00Z'));

  /** Deuda de «Juan Pérez» con un préstamo de 500.000 del 2026-11-10 y sin abonos. */
  const baseDebt = async (data: Doc = {}) => {
    const debtId = await e.seedDebt(data);
    await e.seedLoan(debtId, {
      amount: 500000,
      date: day('2026-11-10'),
    });
    return debtId;
  };
  const newLoan = (changes: Record<string, unknown> = {}) =>
    e.baseLoan({ amount: 200000, date: '2026-11-20', ...changes });
  const settlingPayment = () =>
    e.basePayment({ amount: 500000, date: '2026-11-25' });
  const key = () => ({ key: randomUUID() });
  const saved = (debtId: string) =>
    e.debts.docs.find((debt) => String(debt._id) === debtId) as Doc;

  /**
   * El abono (el primero) se detiene justo antes de marcar la deuda `settled` y, mientras tanto, llegan los préstamos:
   * ya leyeron la deuda como activa y esperan su turno en la fila. Devuelve la respuesta del abono y las de los préstamos.
   */
  const paymentSettlesFirst = (
    debtId: string,
    loans: (() => ReturnType<typeof e.register>)[],
  ) =>
    crossMany(
      e,
      { collection: e.debts, operation: 'update' },
      () => e.pay(debtId, settlingPayment(), key()),
      loans,
    );

  /** Ninguna deuda queda `settled` con saldo positivo y ninguna transacción apunta a una deuda que no existe. */
  const consistentState = async () => {
    const { body } = await e.list();
    for (const debt of body.items)
      if (debt.settled) expect(debt.balance).toBeLessThan(0.5);
    const ids = new Set(e.debts.docs.map((debt) => String(debt._id)));
    for (const t of e.transactions.docs)
      expect(ids.has(String(t.debtId))).toBe(true);
    return body;
  };

  describe('CA-RF35-07 el abono salda primero y el préstamo ya había leído la deuda activa', () => {
    it('CA-RF35-07 el préstamo abre una deuda nueva y la saldada queda como historial', async () => {
      const debtId = await baseDebt();

      const [payment, loan] = await paymentSettlesFirst(debtId, [
        () => e.register(newLoan(), key()),
      ]);

      expect(payment.status).toBe(201);
      expect(payment.body.debt.balance).toBeCloseTo(0, 6);
      expect(payment.body.debt.settled).toBe(true);
      expect(loan.status).toBe(201);
      expect(loan.body.debtCreated).toBe(true);
      expect(loan.body.debt.id).not.toBe(debtId);
      expect(loan.body.debt.settled).toBe(false);

      const body = await consistentState();
      expect(body.items).toHaveLength(2);
      const old = body.items.find((debt: Doc) => debt.id === debtId);
      const fresh = body.items.find(
        (debt: Doc) => debt.id === loan.body.debt.id,
      );
      expect(old).toMatchObject({
        settled: true,
        borrowed: 500000,
        paid: 500000,
      });
      expect(old.balance).toBeCloseTo(0, 6);
      expect(fresh).toMatchObject({
        settled: false,
        borrowed: 200000,
        balance: 200000,
      });
      expect(fresh.loans.map((p: Doc) => p.id)).toEqual([
        loan.body.loan.id,
      ]);
      expect(old.loans).toHaveLength(1);
      expect(body.totalOwed).toBe(200000);
    });

    it('CA-RF35-07 tras la carrera, eliminar el abono de la saldada responde 409 DEBT_ALREADY_ACTIVE y nada cambia', async () => {
      const debtId = await baseDebt();
      const [payment] = await paymentSettlesFirst(debtId, [
        () => e.register(newLoan(), key()),
      ]);
      const before = e.snapshot();

      const { status, body } = await e.deletePayment(
        debtId,
        payment.body.payment.id,
      );

      expect(status).toBe(409);
      expect(body).toMatchObject({ message: MESSAGES.debtAlreadyActive });
      expect(e.snapshot()).toEqual(before);
      expect(saved(debtId).settled).toBe(true);
    });

    it('CA-RF35-07 si falla guardar el préstamo que abre la deuda nueva, responde 500, no queda la deuda nueva y la saldada no cambia', async () => {
      const debtId = await baseDebt();

      const [payment, loan] = await paymentSettlesFirst(debtId, [
        () => {
          // El abono ya guardó su transacción: solo falla la del préstamo.
          e.transactions.failWrites = true;
          return e.register(newLoan(), key());
        },
      ]);
      e.transactions.failWrites = false;

      expect(payment.status).toBe(201);
      expect(loan.status).toBe(500);
      expect(e.debts.docs).toHaveLength(1);
      expect(saved(debtId).settled).toBe(true);
      expect(
        e.transactions.docs.filter((t) => String(t.debtId) === debtId),
      ).toHaveLength(2);
      expect(e.transactions.docs).toHaveLength(2);
    });
  });

  describe('CA-RF35-08 el préstamo entra primero y el abono se decide con él', () => {
    /** El préstamo (el primero) se detiene justo antes de guardar su transacción; el abono espera su turno. */
    const firstLoan = (debtId: string, amount: number) =>
      cross(
        e,
        { collection: e.transactions, operation: 'create' },
        () => e.register(newLoan(), key()),
        () =>
          e.pay(
            debtId,
            e.basePayment({ amount, date: '2026-11-25' }),
            key(),
          ),
      );

    it('CA-RF35-08 con un abono de 500000: el préstamo se suma y el abono deja saldo 200000, deuda activa', async () => {
      const debtId = await baseDebt();

      const [loan, payment] = await firstLoan(debtId, 500000);

      expect(loan.status).toBe(201);
      expect(loan.body.debtCreated).toBe(false);
      expect(loan.body.debt.id).toBe(debtId);
      expect(payment.status).toBe(201);
      expect(payment.body.debt.balance).toBe(200000);
      expect(payment.body.debt.settled).toBe(false);
      const body = await consistentState();
      expect(body.items).toHaveLength(1);
      expect(body.items[0]).toMatchObject({
        settled: false,
        borrowed: 700000,
        paid: 500000,
        balance: 200000,
      });
    });

    it('CA-RF35-08 con un abono de 700000 (que sin el préstamo pasaría del saldo): la deuda queda saldada y eliminar el abono la reabre', async () => {
      const debtId = await baseDebt();

      const [loan, payment] = await firstLoan(debtId, 700000);

      expect(loan.status).toBe(201);
      expect(loan.body.debtCreated).toBe(false);
      expect(payment.status).toBe(201);
      expect(payment.body.debt.balance).toBeCloseTo(0, 6);
      expect(payment.body.debt.settled).toBe(true);
      const body = await consistentState();
      expect(body.items).toHaveLength(1);
      expect(body.items[0]).toMatchObject({
        settled: true,
        borrowed: 700000,
        paid: 700000,
      });

      const deleted = await e.deletePayment(debtId, payment.body.payment.id);

      expect(deleted.status).toBe(204);
      expect(saved(debtId).settled).toBe(false);
      expect((await e.list()).body.items[0].balance).toBe(700000);
    });
  });

  describe('CA-RF35-09 con otro interés, el préstamo se compara con la deuda tal como está en su turno', () => {
    const withRate = { interestType: 'RATE', interestValue: 0.02 };
    const noInterest = () => newLoan({ interestType: 'NO_INTEREST' });

    it('CA-RF35-09 si el abono la salda primero, el préstamo abre una deuda nueva sin interés y la saldada no cambia', async () => {
      const debtId = await baseDebt(withRate);

      const [payment, loan] = await paymentSettlesFirst(debtId, [
        () => e.register(noInterest(), key()),
      ]);

      expect(payment.status).toBe(201);
      expect(payment.body.debt.settled).toBe(true);
      expect(loan.status).toBe(201);
      expect(loan.body.debtCreated).toBe(true);
      expect(loan.body.debt).toMatchObject({
        interestType: 'NO_INTEREST',
        interestValue: 0,
        settled: false,
      });
      expect(loan.body.debt.id).not.toBe(debtId);
      expect(saved(debtId)).toMatchObject({
        interestType: 'RATE',
        interestValue: 0.02,
        settled: true,
      });
      const body = await consistentState();
      const fresh = body.items.find(
        (debt: Doc) => debt.id === loan.body.debt.id,
      );
      expect(fresh.balance).toBe(200000);
    });

    it('CA-RF35-09 el mismo préstamo enviado solo, sobre la deuda en su estado inicial, responde 409 DEBT_INTEREST_MISMATCH', async () => {
      await baseDebt(withRate);
      const before = e.snapshot();

      const { status, body } = await e.register(noInterest());

      expect(status).toBe(409);
      expect(body).toMatchObject({ message: MESSAGES.interestMismatch });
      expect(e.snapshot()).toEqual(before);
    });
  });

  describe('CA-RF35-10 dos préstamos a la vez mientras un abono salda la deuda', () => {
    it('CA-RF35-10 ambos responden 201: uno abre la deuda nueva y el otro se suma a ella, sin 409', async () => {
      const debtId = await baseDebt();

      const [payment, first, second] = await paymentSettlesFirst(debtId, [
        () => e.register(newLoan({ date: '2026-11-20' }), key()),
        () => e.register(newLoan({ date: '2026-11-21' }), key()),
      ]);

      expect(payment.status).toBe(201);
      expect(payment.body.debt.settled).toBe(true);
      expect([first.status, second.status]).toEqual([201, 201]);
      expect(
        [first.body.debtCreated, second.body.debtCreated].sort(),
      ).toEqual([false, true]);
      expect(first.body.debt.id).toBe(second.body.debt.id);
      expect(first.body.debt.id).not.toBe(debtId);

      const body = await consistentState();
      expect(body.items).toHaveLength(2);
      const old = body.items.find((debt: Doc) => debt.id === debtId);
      const active = body.items.find(
        (debt: Doc) => debt.id === first.body.debt.id,
      );
      expect(old).toMatchObject({
        settled: true,
        borrowed: 500000,
        paid: 500000,
      });
      expect(old.balance).toBeCloseTo(0, 6);
      expect(active).toMatchObject({
        settled: false,
        borrowed: 400000,
        balance: 400000,
      });
      expect(active.loans).toHaveLength(2);
      expect(body.totalOwed).toBe(400000);
    });
  });
});
